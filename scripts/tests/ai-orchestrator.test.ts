// Request lifecycle, cancellation, budgets and side-effect boundaries for the AI orchestrator.
//   npx tsx scripts/tests/ai-orchestrator.test.ts

import assert from 'node:assert/strict';
import {
  AiConfirmationGrant,
  AiDataCategory,
  AiFeatureDefinition,
  AiProviderAdapter,
  AiProviderId,
  AiRequestId,
  AiToolDefinition,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
  RuntimeSchema,
  ValidationResult,
} from '../../src/services/ai/contracts/types';
import { AiOrchestrator, AiRuntimePolicy } from '../../src/services/ai/runtime/orchestrator';
import { AiFeatureRegistry } from '../../src/services/ai/registry/featureRegistry';
import { makeAiServiceError } from '../../src/services/ai/runtime/errors';
import { makeRuntimeSchema, issue } from '../../src/services/ai/contracts/validation';

interface Input {
  prompt: string;
}
interface Output {
  answer: string;
}

const inputSchema: RuntimeSchema<Input> = makeRuntimeSchema('test-input', 1, (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof (raw as any).prompt !== 'string') {
    return { ok: false, issues: [issue('prompt', 'type', 'Expected prompt')] };
  }
  return { ok: true, value: { prompt: (raw as any).prompt } };
});
const outputSchema: RuntimeSchema<Output> = makeRuntimeSchema(
  'test-output',
  1,
  (raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof (raw as any).answer !== 'string') {
      return { ok: false, issues: [issue('answer', 'type', 'Expected answer')] };
    }
    return { ok: true, value: { answer: (raw as any).answer } };
  },
  { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'], additionalProperties: false }
);
const stringSchema = makeRuntimeSchema<string>(
  'test-string',
  1,
  (raw): ValidationResult<string> =>
    typeof raw === 'string'
      ? { ok: true, value: raw }
      : { ok: false, issues: [issue('', 'type', 'Expected string')] },
  { type: 'string' }
);

function testFeature(
  run: AiFeatureDefinition<Input, Output>['run'],
  options: { id?: string; budget?: Partial<AiFeatureDefinition['budget']>; tools?: string[]; destinations?: any[] } = {}
): AiFeatureDefinition<Input, Output> {
  const destinations = options.destinations ?? [
    { id: 'ai-inference', kind: 'inference_provider', label: 'AI provider', categories: ['prompt'] },
  ];
  const remoteCategories = [...new Set(destinations.flatMap((d) => d.categories))] as AiDataCategory[];
  return {
    id: options.id ?? 'test-feature',
    version: 1,
    inputSchema,
    outputSchema,
    generationSchemas: [outputSchema as RuntimeSchema<unknown>],
    allowedToolIds: options.tools ?? [],
    allowedMemoryNamespaces: [],
    contextPolicy: {
      allowedLocalCategories: [],
      allowedMemoryNamespaces: [],
      remoteCategories,
    },
    dataManifest: { localCategories: [], destinations },
    budget: {
      deadlineMs: 2_000,
      maxProviderCalls: 2,
      maxToolCalls: 4,
      maxCallsPerTool: 2,
      maxToolConcurrency: 2,
      maxInputBytes: 8_000,
      maxOutputBytes: 8_000,
      maxToolResultBytes: 4_000,
      ...options.budget,
    },
    run,
  };
}

class FakeProvider implements AiProviderAdapter {
  readonly id: AiProviderId = 'fake-provider';
  generateCount = 0;
  lastModelId?: string;
  onGenerate: (request: NormalizedGenerationRequest, signal: AbortSignal) => Promise<NormalizedGenerationResponse> =
    async () => ({ status: 'completed', output: { answer: 'ok' } });
  capabilities: AiProviderAdapter['capabilities'] = async () => ({
    structuredOutput: true,
    proposedToolCalls: true,
    abortSignal: true,
    maxInputBytes: 16_000,
    maxOutputBytes: 16_000,
    modalities: ['text'],
  });
  async generate(request: NormalizedGenerationRequest, options: { signal: AbortSignal; modelId?: string }) {
    this.generateCount++;
    this.lastModelId = options.modelId;
    return this.onGenerate(request, options.signal);
  }
  async testConnection() {
    return { ok: true, checkedAt: Date.now() };
  }
}

function makePolicy(overrides: Partial<AiRuntimePolicy> = {}): AiRuntimePolicy & { transfers: any[] } {
  const transfers: any[] = [];
  return {
    transfers,
    async resolveConfiguration() {
      return { masterEnabled: true, featureEnabled: true, providerId: 'fake-provider' };
    },
    async authorizeFeature() {},
    async authorizeTransfer(input) {
      transfers.push(input);
    },
    ...overrides,
  };
}

function makeOrchestrator(
  feature: AiFeatureDefinition<Input, Output>,
  provider = new FakeProvider(),
  policy = makePolicy(),
  tools: Map<string, AiToolDefinition> = new Map(),
  options: {
    maxConcurrentRequests?: number;
    requestId?: () => AiRequestId;
    confirmations?: import('../../src/services/ai/contracts/types').AiConfirmationAuthority;
  } = {}
) {
  const features = new AiFeatureRegistry();
  features.register(feature);
  features.seal();
  const orchestrator = new AiOrchestrator({
    features,
    providers: {
      get: (id) => (id === provider.id ? provider : undefined),
      supportsModel: (id, modelId) => id === provider.id && modelId === 'fake-model',
    },
    tools: { get: (id) => tools.get(id) },
    policy,
    confirmations: options.confirmations,
    maxConcurrentRequests: options.maxConcurrentRequests,
    createRequestId: options.requestId ?? (() => `request-${Math.random().toString(36).slice(2)}`),
  });
  return { orchestrator, provider, policy };
}

function generationRequest(
  overrides: Partial<import('../../src/services/ai/contracts/types').AiGenerationRequest> = {}
): import('../../src/services/ai/contracts/types').AiGenerationRequest {
  return {
    schemaId: 'test-output',
    schemaVersion: 1,
    messages: [{ role: 'user', content: 'hello' }],
    dataCategories: ['prompt'],
    maxOutputBytes: 1_000,
    ...overrides,
  };
}

const tests: Array<[string, () => void | Promise<void>]> = [
  [
    'happy path validates input/output, authorizes each outbound transfer and emits stages',
    async () => {
      const { orchestrator, provider, policy } = makeOrchestrator(
        testFeature(async (input, runtime) => {
          const response = await runtime.generate(generationRequest());
          assert.equal(response.status, 'completed');
          if (response.status !== 'completed') throw new Error('expected completed');
          return { answer: (response.output as Output).answer + `:${input.prompt}` };
        }),
        undefined,
        undefined,
        undefined,
        { requestId: () => 'happy-request' }
      );
      provider.onGenerate = async (request) => {
        assert.equal(JSON.stringify(request.responseSchema), JSON.stringify(outputSchema.jsonSchema));
        assert.equal(request.schemaId, outputSchema.id);
        return { status: 'completed', output: { answer: 'ok' } };
      };
      const stages: string[] = [];
      const result = await orchestrator.run({
        featureId: 'test-feature',
        input: { prompt: 'mix' },
        onEvent: (event) => stages.push(event.stage),
      });
      assert.deepEqual(result, { requestId: 'happy-request', value: { answer: 'ok:mix' } });
      assert.equal(provider.generateCount, 1);
      assert.deepEqual(policy.transfers.map((entry) => entry.categories), [['prompt']]);
      assert.deepEqual(stages, [
        'preflight',
        'validating_input',
        'authorizing',
        'feature',
        'provider_call',
        'validating_output',
        'completed',
      ]);
      assert.equal(orchestrator.activeCount, 0);
    },
  ],
  [
    'input is detached and bounded before schema parsing; accessors are never invoked',
    async () => {
      let getterInvoked = false;
      let featureRuns = 0;
      const input = Object.defineProperty({}, 'prompt', {
        enumerable: true,
        get() { getterInvoked = true; return 'hello'; },
      });
      const { orchestrator, provider } = makeOrchestrator(testFeature(async () => {
        featureRuns++;
        return { answer: 'unexpected' };
      }));
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: input as Input }),
        (error: any) => error.code === 'policy_rejected'
      );
      assert.equal(getterInvoked, false);
      assert.equal(featureRuns, 0);
      assert.equal(provider.generateCount, 0);
    },
  ],
  [
    'feature output must remain bounded plain JSON after its registered schema parser',
    async () => {
      const base = testFeature(async () => ({ answer: 'ignored' }));
      const transformedSchema: RuntimeSchema<Output> = {
        ...outputSchema,
        parse: () => ({ ok: true, value: { answer: 'unsafe', extra: new Date() } as any }),
      };
      const { orchestrator } = makeOrchestrator({ ...base, outputSchema: transformedSchema });
      await assert.rejects(
        orchestrator.run<Input, Output>({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'invalid_response'
      );
    },
  ],
  [
    'master/feature disablement blocks before feature or provider execution',
    async () => {
      let featureRuns = 0;
      const policy = makePolicy({
        async resolveConfiguration() {
          return { masterEnabled: false, featureEnabled: true, providerId: 'fake-provider' };
        },
      });
      const { orchestrator, provider } = makeOrchestrator(
        testFeature(async () => {
          featureRuns++;
          return { answer: 'unexpected' };
        }),
        undefined,
        policy
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'disabled'
      );
      assert.equal(featureRuns, 0);
      assert.equal(provider.generateCount, 0);
      assert.equal(policy.transfers.length, 0);
    },
  ],
  [
    'consent is checked immediately before provider transfer',
    async () => {
      const policy = makePolicy({
        async authorizeTransfer() {
          throw makeAiServiceError('consent_required');
        },
      });
      const { orchestrator, provider } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          await runtime.generate(generationRequest());
          return { answer: 'not reached' };
        }),
        undefined,
        policy
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'consent_required'
      );
      assert.equal(provider.generateCount, 0);
    },
  ],
  [
    'model output schemas must be registered by the active feature',
    async () => {
      const { orchestrator, provider } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          await runtime.generate(generationRequest({ schemaId: 'unregistered-schema' }));
          return { answer: 'unexpected' };
        })
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'policy_rejected'
      );
      assert.equal(provider.generateCount, 0);
    },
  ],
  [
    'invalid model output is rejected and never returned as feature output',
    async () => {
      const provider = new FakeProvider();
      provider.onGenerate = async () => ({ status: 'completed', output: { answer: 7 } });
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }),
        provider
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'invalid_output'
      );
    },
  ],
  [
    'selected model is runtime-owned, registry-checked, and forwarded only as adapter metadata',
    async () => {
      const provider = new FakeProvider();
      const policy = makePolicy({
        async resolveConfiguration() {
          return { masterEnabled: true, featureEnabled: true, providerId: 'fake-provider', modelId: 'fake-model' };
        },
      });
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? response.output as Output : { answer: '' };
        }),
        provider,
        policy
      );
      const result = await orchestrator.run<Input, Output>({ featureId: 'test-feature', input: { prompt: 'hello' } });
      assert.equal(result.value.answer, 'ok');
      assert.equal(provider.lastModelId, 'fake-model');

      const unknownPolicy = makePolicy({
        async resolveConfiguration() {
          return { masterEnabled: true, featureEnabled: true, providerId: 'fake-provider', modelId: 'unlisted-model' };
        },
      });
      const denied = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          await runtime.generate(generationRequest());
          return { answer: 'unreachable' };
        }),
        provider,
        unknownPolicy
      );
      await assert.rejects(
        denied.orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'unsupported'
      );
      assert.equal(provider.generateCount, 1);
    },
  ],
  [
    'malformed provider capabilities are rejected before authorization or generation',
    async () => {
      const provider = new FakeProvider();
      provider.capabilities = async () => ({
        structuredOutput: true,
        proposedToolCalls: true,
        abortSignal: true,
        maxInputBytes: 16_000,
        maxOutputBytes: 16_000,
        modalities: ['text', 'text'] as const,
      });
      const { orchestrator, policy } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          await runtime.generate(generationRequest());
          return { answer: 'unreachable' };
        }),
        provider
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'unsupported'
      );
      assert.equal(provider.generateCount, 0);
      assert.equal(policy.transfers.length, 0);
    },
  ],
  [
    'provider tool declarations are rebuilt from the registered tool, never feature-supplied schema',
    async () => {
      const tool: AiToolDefinition<string, string> = {
        id: 'safe-read', version: 1, description: 'App-owned safe reader', permission: 'read_local',
        argsSchema: stringSchema, resultSchema: stringSchema,
        dataAccess: { localCategories: [], transfers: [] }, timeoutMs: 500, maxCallsPerRequest: 1,
        async execute() { return 'ok'; },
      };
      const provider = new FakeProvider();
      provider.onGenerate = async (request) => {
        assert.equal(request.tools?.[0]?.description, 'App-owned safe reader');
        assert.equal(JSON.stringify(request.tools?.[0]?.inputSchema), JSON.stringify(stringSchema.jsonSchema));
        return { status: 'completed', output: { answer: 'schema-locked' } };
      };
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest({ tools: ['safe-read'] }));
          return response.status === 'completed' ? response.output as Output : { answer: '' };
        }, { tools: ['safe-read'] }),
        provider,
        undefined,
        new Map([[tool.id, tool]])
      );
      const result = await orchestrator.run<Input, Output>({ featureId: 'test-feature', input: { prompt: 'hello' } });
      assert.equal(result.value.answer, 'schema-locked');
    },
  ],
  [
    'transient provider failures retry once inside the request and call budget',
    async () => {
      const provider = new FakeProvider();
      provider.onGenerate = async () => {
        if (provider.generateCount === 1) throw makeAiServiceError('provider_error');
        return { status: 'completed', output: { answer: 'recovered' } };
      };
      const { orchestrator, policy } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }),
        provider
      );
      const result = await orchestrator.run<Input, Output>({ featureId: 'test-feature', input: { prompt: 'hello' } });
      assert.equal(result.value.answer, 'recovered');
      assert.equal(provider.generateCount, 2);
      assert.equal(policy.transfers.length, 2);
    },
  ],
  [
    'safe HTTP status survives provider and orchestrator error normalization',
    async () => {
      const provider = new FakeProvider();
      provider.onGenerate = async () => { throw makeAiServiceError('provider_request_rejected', undefined, undefined, 400); };
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }),
        provider
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'provider_request_rejected' && error.providerStatus === 400
      );
      assert.equal(provider.generateCount, 1);
    },
  ],
  [
    'provider-call budget is enforced centrally even if feature asks again',
    async () => {
      const provider = new FakeProvider();
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          await runtime.generate(generationRequest());
          await runtime.generate(generationRequest());
          return { answer: 'unexpected' };
        }, { budget: { maxProviderCalls: 1 } }),
        provider
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'policy_rejected'
      );
      assert.equal(provider.generateCount, 1);
    },
  ],
  [
    'aggregate provider input and output byte ceilings apply across turns',
    async () => {
      const provider = new FakeProvider();
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          await runtime.generate(generationRequest({ messages: [{ role: 'user', content: 'x'.repeat(300) }] }));
          await runtime.generate(generationRequest({ messages: [{ role: 'user', content: 'y'.repeat(300) }] }));
          return { answer: 'unexpected' };
        }, { budget: { maxInputBytes: 600 } }),
        provider
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'policy_rejected'
      );
      assert.equal(provider.generateCount, 1);
    },
  ],
  [
    'provider tool proposals are checked against the current tool allowlist and dispatched by the feature',
    async () => {
      let executions = 0;
      const tool: AiToolDefinition<string, string> = {
        id: 'safe-read', version: 1, description: 'Read a fixed local value', permission: 'read_local',
        argsSchema: stringSchema, resultSchema: stringSchema,
        dataAccess: { localCategories: [], transfers: [] }, timeoutMs: 500, maxCallsPerRequest: 1,
        async execute(args) { executions++; return `ok:${args}`; },
      };
      const provider = new FakeProvider();
      provider.onGenerate = async () => ({ status: 'tool_calls', calls: [{ callId: 'call-1', toolId: 'safe-read', args: 'catalogue-query' }] });
      const feature = testFeature(async (_input, runtime) => {
        const proposed = await runtime.generate(generationRequest({ tools: ['safe-read'], toolChoice: 'required' }));
        if (proposed.status !== 'tool_calls' || proposed.calls.length !== 1) throw new Error('expected one tool call');
        return { answer: await runtime.executeTool(proposed.calls[0].toolId, proposed.calls[0].args) as string };
      }, { tools: ['safe-read'], budget: { maxToolCalls: 1, maxCallsPerTool: 1 } });
      const { orchestrator } = makeOrchestrator(feature, provider, undefined, new Map([[tool.id, tool]]));
      const result = await orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } });
      assert.deepEqual(result.value, { answer: 'ok:catalogue-query' });
      assert.equal(provider.generateCount, 1);
      assert.equal(executions, 1);
    },
  ],
  [
    'tool timeline distinguishes rejected, started, failed and verified completion without rendering raw error text',
    async () => {
      const steps:any[]=[];
      const tool:AiToolDefinition<string,string>={id:'safe-read',version:1,description:'Read from an approved source',permission:'read_local',
        argsSchema:stringSchema,resultSchema:stringSchema,dataAccess:{localCategories:[],transfers:[]},timeoutMs:500,maxCallsPerRequest:3,
        async execute(q){if(q==='missing')throw Error('PRIVATE SOURCE VALUE');return 'verified';}};
      const feature=testFeature(async(_input,runtime)=>{
        runtime.reportBlockedTool?.('safe-read');runtime.reportBlockedTool?.('private-unknown');
        await assert.rejects(runtime.executeTool('safe-read','missing'));
        const answer=await runtime.executeTool('safe-read','present') as string;
        return {answer};
      },{tools:['safe-read'],budget:{maxCallsPerTool:3}});
      const {orchestrator}=makeOrchestrator(feature,undefined,undefined,new Map([[tool.id,tool]]));
      const r=await orchestrator.run({featureId:'test-feature',input:{prompt:'hello'},onStreamEvent:e=>steps.push(e)});
      assert.deepEqual(r.value,{answer:'verified'});assert.deepEqual(steps.map(e=>e.type),['tool_failed','tool_started','tool_failed','tool_started','tool_completed']);
      assert.deepEqual(steps[0],{type:'tool_failed',toolId:'safe-read',code:'policy_rejected'});
      assert.deepEqual(steps[2],{type:'tool_failed',toolId:'safe-read',code:'tool_error'});
      assert.ok(!JSON.stringify(steps).includes('PRIVATE SOURCE VALUE')&&!JSON.stringify(steps).includes('private-unknown'));
    }
  ],
  [
    'unlisted tools and invalid tool arguments cannot execute',
    async () => {
      let executions = 0;
      const tool: AiToolDefinition<string, string> = {
        id: 'safe-read',
        version: 1,
        description: 'Read a fixed local value',
        permission: 'read_local',
        argsSchema: stringSchema,
        resultSchema: stringSchema,
        dataAccess: { localCategories: [], transfers: [] },
        timeoutMs: 500,
        maxCallsPerRequest: 2,
        async execute() {
          executions++;
          return 'ok';
        },
      };
      const tools = new Map<string, AiToolDefinition>([[tool.id, tool]]);
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          await runtime.executeTool('not-allowed', 'x');
          return { answer: 'unexpected' };
        }),
        undefined,
        undefined,
        tools
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'policy_rejected'
      );
      assert.equal(executions, 0);
    },
  ],
  [
    'tool data recipients and categories must be declared and consented before execution',
    async () => {
      let executions = 0;
      const tool: AiToolDefinition<string, string> = {
        id: 'catalog-search',
        version: 1,
        description: 'Search approved catalogue',
        permission: 'network_read',
        argsSchema: stringSchema,
        resultSchema: stringSchema,
        dataAccess: {
          localCategories: [],
          transfers: [{ destinationId: 'music-catalogue', categories: ['catalogue_query'] }],
        },
        timeoutMs: 500,
        maxCallsPerRequest: 1,
        async execute() {
          executions++;
          return 'found';
        },
      };
      const policy = makePolicy();
      policy.authorizeTransfer = async (input) => {
        policy.transfers.push(input);
        if (input.destinationId === 'music-catalogue') throw makeAiServiceError('consent_required');
      };
      const feature = testFeature(
        async (_input, runtime) => ({ answer: (await runtime.executeTool('catalog-search', 'query')) as string }),
        {
          tools: ['catalog-search'],
          destinations: [
            { id: 'ai-inference', kind: 'inference_provider', label: 'AI provider', categories: ['prompt'] },
            { id: 'music-catalogue', kind: 'catalogue', label: 'Music source', categories: ['catalogue_query'] },
          ],
        }
      );
      const { orchestrator } = makeOrchestrator(feature, undefined, policy, new Map([[tool.id, tool]]));
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'consent_required'
      );
      assert.equal(executions, 0);
      assert.equal(policy.transfers[0].providerId, undefined);
    },
  ],
  [
    'confirmed-write tool requires a matching, single-use confirmation grant',
    async () => {
      let executions = 0;
      const tool: AiToolDefinition<string, string> = {
        id: 'save-item',
        version: 1,
        description: 'Save user-approved item',
        permission: 'confirmed_write',
        argsSchema: stringSchema,
        resultSchema: stringSchema,
        dataAccess: { localCategories: [], transfers: [] },
        timeoutMs: 500,
        maxCallsPerRequest: 2,
        async execute() {
          executions++;
          return 'saved';
        },
      };
      const grant: AiConfirmationGrant = {
        grantId: 'grant-1',
        requestId: 'write-request',
        actionId: 'save-this-item',
        toolId: 'save-item',
      };
      const consumed = new Set<string>();
      const confirmations = {
        async consume(candidate: AiConfirmationGrant, action: { requestId: string; featureId: string; toolId: string; args: unknown }) {
          if (
            candidate.grantId !== 'grant-1' ||
            action.requestId !== 'write-request' ||
            action.featureId !== 'test-feature' ||
            action.toolId !== 'save-item' ||
            action.args !== 'item' ||
            consumed.has(candidate.grantId)
          ) return false;
          consumed.add(candidate.grantId);
          return true;
        },
      };
      const feature = testFeature(async (_input, runtime) => {
        await runtime.executeTool('save-item', 'item', grant);
        await runtime.executeTool('save-item', 'item', grant);
        return { answer: 'unexpected' };
      }, { tools: ['save-item'] });
      const { orchestrator } = makeOrchestrator(
        feature,
        undefined,
        undefined,
        new Map([[tool.id, tool]]),
        { requestId: () => 'write-request', confirmations }
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'policy_rejected'
      );
      assert.equal(executions, 1);
    },
  ],
  [
    'deadline aborts the adapter, returns timeout, and releases the active slot',
    async () => {
      const provider = new FakeProvider();
      let sawAbort = false;
      provider.onGenerate = async (_request, signal) =>
        new Promise<NormalizedGenerationResponse>((_resolve, _reject) => {
          signal.addEventListener('abort', () => {
            sawAbort = true;
          });
        });
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }, { budget: { deadlineMs: 35 } }),
        provider
      );
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' } }),
        (error: any) => error.code === 'timeout'
      );
      assert.equal(sawAbort, true);
      assert.equal(orchestrator.activeCount, 0);
    },
  ],
  [
    'request-specific timeout is enforced and cannot exceed the registered feature budget',
    async () => {
      const provider = new FakeProvider();
      provider.onGenerate = async () => new Promise<NormalizedGenerationResponse>(() => undefined);
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }, { budget: { deadlineMs: 1_000 } }),
        provider
      );
      const startedAt = Date.now();
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' }, deadlineMs: 25 }),
        (error: any) => error.code === 'timeout'
      );
      assert.ok(Date.now() - startedAt < 500);
      assert.equal(orchestrator.activeCount, 0);
      await assert.rejects(
        orchestrator.run({ featureId: 'test-feature', input: { prompt: 'hello' }, deadlineMs: 1_001 }),
        (error: any) => error.code === 'policy_rejected'
      );
    },
  ],
  [
    'inactivity moves on real progress only; the registered wall-clock ceiling still wins',
    async () => {
      const provider = new FakeProvider();
      let updates = 0;
      let late: (()=>void) | undefined;
      let mode = 'progress';
      provider.generate = async (_req, options: Parameters<AiProviderAdapter['generate']>[1]) => {
        const send = options.onStreamEvent!;
        late = () => send({type:'text_delta',delta:'late'});
        for (let i=0; i<6 && !options.signal.aborted; ++i) {
          await new Promise(resolve=>setTimeout(resolve,55));
          if (mode==='silent') send({type:'text_delta',delta:'  '});
          else if (i<2) send({type:'tool_call_delta',index:0,argumentsDelta:'{}'});
          else if (i<4) send({type:'public_summary_delta',delta:'progress'});
          else send({type:'text_delta',delta:'text'});
        }
        return { status:'completed',output:{answer:'ok'} } as const;
      };
      const {orchestrator}=makeOrchestrator(testFeature(async (_input,runtime)=>{
        await runtime.generate(generationRequest());
        return {answer:'done'};
      }),provider);
      const opts={featureId:'test-feature',input:{prompt:'hello'}, idleTimeoutMs:165, onStreamEvent:()=>{++updates;}};
      const result=await orchestrator.run(opts);
      assert.deepEqual(result.value,{answer:'done'});
      late?.();
      assert.equal(updates,6);
      await assert.rejects(orchestrator.run({...opts,deadlineMs:245}),(e:any)=>e.code==='timeout');
      mode='silent';
      await assert.rejects(orchestrator.run(opts),(e:any)=>e.code==='timeout');
      for (const idleTimeoutMs of [0,0.1,2_001,Number.NaN]) {
        await assert.rejects(orchestrator.run({...opts,idleTimeoutMs}),(e:any)=>e.code==='policy_rejected');
      }
      assert.equal(orchestrator.activeCount,0);
    },
  ],
  [
    'explicit cancellation suppresses late completion and marks the request cancelled',
    async () => {
      const provider = new FakeProvider();
      let signalRef: AbortSignal | undefined;
      let started!: () => void;
      const waiting = new Promise<void>((resolve) => (started = resolve));
      provider.onGenerate = async (_request, signal) => {
        signalRef = signal;
        started();
        return new Promise<NormalizedGenerationResponse>(() => undefined);
      };
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }),
        provider,
        undefined,
        undefined,
        { requestId: () => 'cancel-me' }
      );
      const stages: string[] = [];
      const pending = orchestrator.run({
        featureId: 'test-feature',
        input: { prompt: 'hello' },
        onEvent: (event) => stages.push(event.stage),
      });
      await waiting;
      assert.equal(orchestrator.cancel('cancel-me'), true);
      await assert.rejects(pending, (error: any) => error.code === 'cancelled');
      assert.equal(signalRef?.aborted, true);
      assert.equal(stages.at(-1), 'cancelled');
      assert.equal(orchestrator.activeCount, 0);
    },
  ],
  [
    'replacement cancels a stale request and only the newest result completes',
    async () => {
      const provider = new FakeProvider();
      let firstResolve!: (value: NormalizedGenerationResponse) => void;
      let firstStarted!: () => void;
      const started = new Promise<void>((resolve) => (firstStarted = resolve));
      provider.onGenerate = async () => {
        if (provider.generateCount === 1) {
          firstStarted();
          return new Promise<NormalizedGenerationResponse>((resolve) => (firstResolve = resolve));
        }
        return { status: 'completed', output: { answer: 'new' } };
      };
      let id = 0;
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }),
        provider,
        undefined,
        undefined,
        { maxConcurrentRequests: 1, requestId: () => `replace-${++id}` }
      );
      const oldRun = orchestrator.run({ featureId: 'test-feature', input: { prompt: 'old' } });
      await started;
      const newRun = orchestrator.run({
        featureId: 'test-feature',
        input: { prompt: 'new' },
        replaceExisting: true,
      });
      await assert.rejects(oldRun, (error: any) => error.code === 'cancelled');
      assert.deepEqual(await newRun, { requestId: 'replace-2', value: { answer: 'new' } });
      firstResolve({ status: 'completed', output: { answer: 'stale' } });
      assert.equal(orchestrator.activeCount, 0);
    },
  ],
  [
    'global in-flight request cap rejects excess work without queuing it',
    async () => {
      const provider = new FakeProvider();
      let started!: () => void;
      const waiting = new Promise<void>((resolve) => (started = resolve));
      provider.onGenerate = async () => {
        started();
        return new Promise<NormalizedGenerationResponse>(() => undefined);
      };
      let id = 0;
      const { orchestrator } = makeOrchestrator(
        testFeature(async (_input, runtime) => {
          const response = await runtime.generate(generationRequest());
          return response.status === 'completed' ? (response.output as Output) : { answer: '' };
        }, { id: 'shared-feature' }),
        provider,
        undefined,
        undefined,
        { maxConcurrentRequests: 1, requestId: () => `cap-${++id}` }
      );
      const first = orchestrator.run({ featureId: 'shared-feature', input: { prompt: 'one' } });
      await waiting;
      await assert.rejects(
        orchestrator.run({ featureId: 'shared-feature', input: { prompt: 'two' } }),
        (error: any) => error.code === 'rate_limited'
      );
      orchestrator.cancel('cap-1');
      await assert.rejects(first, (error: any) => error.code === 'cancelled');
    },
  ],
];

(async () => {
  let failures = 0;
  for (const [name, run] of tests) {
    try {
      await run();
      console.log('✓', name);
    } catch (error) {
      failures++;
      console.error('✗', name, '\n  ', error);
    }
  }
  console.log(`\n${tests.length - failures}/${tests.length} passed`);
  process.exit(failures ? 1 : 0);
})();
