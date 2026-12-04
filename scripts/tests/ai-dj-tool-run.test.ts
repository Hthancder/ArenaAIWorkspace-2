import assert from 'node:assert/strict';
import type {
  AiProviderAdapter,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
} from '../../src/services/ai/contracts/types';
import { AiOrchestrator, type AiRuntimePolicy } from '../../src/services/ai/runtime/orchestrator';
import { AiFeatureRegistry } from '../../src/services/ai/registry/featureRegistry';
import {
  AI_DJ_SEARCH_FEATURE_ID,
  aiDjSearchFeature,
  aiDjToolRegistry,
  createAiDjCatalogSearchSessionId,
  registerAiDjCatalogSearchSession,
} from '../../src/services/ai-dj/searchTool';

type ToolCallFactory = (request: NormalizedGenerationRequest) => NormalizedGenerationResponse;

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['the registered AI DJ tool reaches only the bound, user-confirmed catalogue search', async () => {
      const sessionId = createAiDjCatalogSearchSessionId();
      let searchCount = 0;
      const catalogResult = {
        candidates: [{ track: { id: 'actual-catalogue-track' }, matches: [] }],
        sources: [{ sourceId: 'itunes', status: 'success', resultCount: 1, latencyMs: 5 }],
        cancelled: false,
        timedOut: false,
      } as any;
      const session = registerAiDjCatalogSearchSession(
        { sessionId, queries: ['confirmed query'], sources: ['itunes'] },
        async (signal) => {
          assert.equal(signal.aborted, false);
          searchCount++;
          return catalogResult;
        }
      );
      const provider: AiProviderAdapter = {
        id: 'mock-provider',
        capabilities: async () => ({ structuredOutput: true, proposedToolCalls: true, abortSignal: true, maxInputBytes: 32_000, maxOutputBytes: 8_000, modalities: ['text'] }),
        generate: async (request) => {
          assert.equal(request.toolChoice, 'required');
          assert.deepEqual(request.tools?.map((tool) => tool.id), ['search-ai-dj-catalog']);
          return {
            status: 'tool_calls',
            calls: [{ callId: 'tool-call-1', toolId: 'search-ai-dj-catalog', args: {
              sessionId, queries: ['confirmed query'], sources: ['itunes'],
            } }],
          };
        },
        testConnection: async () => ({ ok: true, checkedAt: Date.now() }),
      };
      const policy: AiRuntimePolicy = {
        resolveConfiguration: async () => ({ masterEnabled: true, featureEnabled: true, providerId: provider.id, modelId: 'model-1' }),
        authorizeFeature: async () => undefined,
        authorizeTransfer: async (input) => {
          assert.equal(input.featureId, AI_DJ_SEARCH_FEATURE_ID);
          assert.ok(['ai-inference', 'ai-dj-catalogue'].includes(input.destinationId));
        },
      };
      const features = new AiFeatureRegistry();
      features.register(aiDjSearchFeature);
      features.seal();
      const orchestrator = new AiOrchestrator({
        features,
        providers: { get: (id) => id === provider.id ? provider : undefined, supportsModel: () => true },
        tools: { get: (id) => aiDjToolRegistry.get(id) },
        policy,
        createRequestId: () => 'ai-dj-tool-run-1',
      });
      try {
        const result = await orchestrator.run({
          featureId: AI_DJ_SEARCH_FEATURE_ID,
          input: { sessionId, queries: ['confirmed query'], sources: ['itunes'] },
          deadlineMs: 1_000,
        });
        assert.deepEqual(result.value, { completed: true });
        assert.equal(searchCount, 1);
        assert.equal(session.getResult(), catalogResult);
      } finally {
        session.dispose();
      }
    }],
    ['the AI DJ tool does not search if the model changes a confirmed term', async () => {
      const sessionId = createAiDjCatalogSearchSessionId();
      let searchCount = 0;
      const session = registerAiDjCatalogSearchSession(
        { sessionId, queries: ['confirmed query'], sources: ['itunes'] },
        async () => { searchCount++; return { candidates: [], sources: [], cancelled: false, timedOut: false }; }
      );
      const provider = makeProvider(() => ({
        status: 'tool_calls',
        calls: [{ callId: 'tool-call-bad', toolId: 'search-ai-dj-catalog', args: {
          sessionId, queries: ['changed query'], sources: ['itunes'],
        } }],
      }));
      const features = new AiFeatureRegistry();
      features.register(aiDjSearchFeature);
      features.seal();
      const orchestrator = new AiOrchestrator({
        features,
        providers: { get: (id) => id === provider.id ? provider : undefined, supportsModel: () => true },
        tools: { get: (id) => aiDjToolRegistry.get(id) },
        policy: permissivePolicy(provider.id),
        createRequestId: () => 'ai-dj-tool-run-2',
      });
      try {
        await assert.rejects(
          orchestrator.run({ featureId: AI_DJ_SEARCH_FEATURE_ID, input: { sessionId, queries: ['confirmed query'], sources: ['itunes'] } }),
          (error: any) => error.code === 'policy_rejected'
        );
        assert.equal(searchCount, 0);
      } finally {
        session.dispose();
      }
    }],
  ];

  let failed = 0;
  for (const [name, run] of tests) {
    try { await run(); console.log(`✓ ${name}`); }
    catch (error) { failed++; console.error(`✗ ${name}`, error); }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exitCode = 1;
}

function makeProvider(onGenerate: ToolCallFactory): AiProviderAdapter {
  return {
    id: 'mock-provider',
    capabilities: async () => ({ structuredOutput: true, proposedToolCalls: true, abortSignal: true, maxInputBytes: 32_000, maxOutputBytes: 8_000, modalities: ['text'] }),
    generate: async (request) => onGenerate(request),
    testConnection: async () => ({ ok: true, checkedAt: Date.now() }),
  };
}

function permissivePolicy(providerId: string): AiRuntimePolicy {
  return {
    resolveConfiguration: async () => ({ masterEnabled: true, featureEnabled: true, providerId, modelId: 'model-1' }),
    authorizeFeature: async () => undefined,
    authorizeTransfer: async () => undefined,
  };
}

void main();
