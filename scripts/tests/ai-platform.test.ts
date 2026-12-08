// Provider-free context minimization, provider registry and capability normalization.
//   npx tsx scripts/tests/ai-platform.test.ts

import assert from 'node:assert/strict';
import {
  AiProviderAdapter,
  AiProviderCapabilities,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
} from '../../src/services/ai/contracts/types';
import { normalizeProviderCapabilities } from '../../src/services/ai/contracts/validation';
import { buildAiContext } from '../../src/services/ai/context/contextBuilder';
import { AiProviderRegistry } from '../../src/services/ai/registry/providerRegistry';
import { AiToolRegistry } from '../../src/services/ai/registry/toolRegistry';
import { makeRuntimeSchema, issue } from '../../src/services/ai/contracts/validation';

const toolStringSchema = makeRuntimeSchema<string>('tool-string', 1, (value) =>
  typeof value === 'string'
    ? { ok: true as const, value }
    : { ok: false as const, issues: [issue('', 'type', 'Expected string')] },
  { type: 'string' }
);

class FakeAdapter implements AiProviderAdapter {
  readonly id: string;
  constructor(id = 'fake-provider') { this.id = id; }
  async capabilities(): Promise<AiProviderCapabilities> {
    return { structuredOutput: true, proposedToolCalls: true, abortSignal: true, maxInputBytes: 8192, maxOutputBytes: 4096, modalities: ['text'] };
  }
  async generate(_request: NormalizedGenerationRequest): Promise<NormalizedGenerationResponse> {
    return { status: 'completed', output: { answer: 'test' } };
  }
  async testConnection() { return { ok: true, checkedAt: 100 }; }
}

const tests: Array<[string, () => void | Promise<void>]> = [
  ['context builder filters by local policy, remote policy and current consent; removes secret-shaped keys', () => {
    const result = buildAiContext([
      { key: 'prompt', category: 'prompt', value: { text: 'ambient jazz', apiKey: 'secret-value', nested: { authorization: 'Bearer token', mood: 'calm' } } },
      { key: 'taste', category: 'local_preference', value: { genre: 'jazz' } },
      { key: 'history', category: 'listening_history', value: ['track-1', 'track-2'] },
      { key: 'api_key', category: 'prompt', value: 'top-level-secret' },
    ], {
      allowedLocalCategories: ['prompt', 'local_preference', 'listening_history'],
      remoteCategories: ['prompt'],
      consentedRemoteCategories: ['prompt'],
      maxBytes: 4_000,
    });
    assert.deepEqual(result.remoteCategories, ['prompt']);
    assert.equal(result.redactedFieldCount, 3);
    assert.equal(result.local.taste !== undefined, true);
    assert.equal(result.local.history !== undefined, true);
    assert.equal(JSON.stringify(result.local).includes('secret-value'), false);
    assert.equal(JSON.stringify(result.remoteMessage).includes('Bearer token'), false);
    assert.equal(JSON.stringify(result.remoteMessage).includes('apiKey'), false);
    assert.equal(JSON.stringify(result.remoteMessage).includes('top-level-secret'), false);
    assert.equal(JSON.stringify(result.remoteMessage).includes('listening_history'), false);
  }],
  ['context builder rejects accessor-based envelopes without invoking their getters', () => {
    let invoked = false;
    const field = Object.defineProperties({}, {
      key: { enumerable: true, get() { invoked = true; return 'prompt'; } },
      category: { enumerable: true, value: 'prompt' },
      value: { enumerable: true, value: 'private' },
    });
    assert.throws(() => buildAiContext([field as any], {
      allowedLocalCategories: ['prompt'], remoteCategories: [], consentedRemoteCategories: [], maxBytes: 100,
    }), (error: any) => error.code === 'policy_rejected');
    assert.equal(invoked, false);
  }],
  ['context builder emits no remote payload without category consent and rejects duplicate or oversized data', () => {
    const fields = [{ key: 'taste', category: 'local_preference' as const, value: 'jazz' }];
    const noConsent = buildAiContext(fields, {
      allowedLocalCategories: ['local_preference'], remoteCategories: ['local_preference'],
      consentedRemoteCategories: [], maxBytes: 100,
    });
    assert.equal(noConsent.remoteMessage, undefined);
    assert.deepEqual(noConsent.remoteCategories, []);
    assert.throws(() => buildAiContext([...fields, ...fields], {
      allowedLocalCategories: ['local_preference'], remoteCategories: [], consentedRemoteCategories: [], maxBytes: 100,
    }), (error: any) => error.code === 'policy_rejected');
    assert.throws(() => buildAiContext([{ key: 'large', category: 'prompt', value: 'x'.repeat(100) }], {
      allowedLocalCategories: [], remoteCategories: ['prompt'], consentedRemoteCategories: ['prompt'], maxBytes: 20,
    }), (error: any) => error.code === 'policy_rejected');
  }],
  ['provider capabilities are normalized and reject unsupported or malformed adapter claims', () => {
    const valid = normalizeProviderCapabilities({
      structuredOutput: true, proposedToolCalls: false, abortSignal: true,
      maxInputBytes: 1000, maxOutputBytes: 500, modalities: ['text', 'audio'],
    });
    assert.equal(valid?.maxInputBytes, 1000);
    assert.equal(Object.isFrozen(valid), true);
    assert.equal(normalizeProviderCapabilities({
      structuredOutput: true, proposedToolCalls: true, abortSignal: true,
      maxInputBytes: 1000, maxOutputBytes: 500, modalities: ['text', 'text'],
    }), undefined);
    assert.equal(normalizeProviderCapabilities({
      structuredOutput: true, proposedToolCalls: true, abortSignal: true,
      maxInputBytes: Number.MAX_SAFE_INTEGER, maxOutputBytes: 500, modalities: ['text'],
    }), undefined);
    assert.equal(normalizeProviderCapabilities({
      structuredOutput: true, proposedToolCalls: true, abortSignal: true,
      maxInputBytes: 1000, maxOutputBytes: 500, modalities: ['audio'],
    }), undefined);
    let getterInvoked = false;
    const capabilities = Object.defineProperties({}, {
      structuredOutput: { enumerable: true, get() { getterInvoked = true; return true; } },
      proposedToolCalls: { enumerable: true, value: true },
      abortSignal: { enumerable: true, value: true },
      maxInputBytes: { enumerable: true, value: 1000 },
      maxOutputBytes: { enumerable: true, value: 1000 },
      modalities: { enumerable: true, value: ['text'] },
    });
    assert.equal(normalizeProviderCapabilities(capabilities), undefined);
    assert.equal(getterInvoked, false);
  }],
  ['tool registry validates permissions, schemas and data access; freezes and seals definitions', () => {
    const registry = new AiToolRegistry();
    const tool = {
      id: 'catalog-search', version: 1, description: 'Search approved catalogue', permission: 'network_read' as const,
      argsSchema: toolStringSchema, resultSchema: toolStringSchema,
      dataAccess: {
        localCategories: [],
        transfers: [{ destinationId: 'catalogue', categories: ['catalogue_query'] as const }],
      },
      timeoutMs: 2_000, maxCallsPerRequest: 3,
      async execute(value: string) { return value; },
    };
    registry.register(tool);
    const stored = registry.get('catalog-search');
    assert.ok(stored);
    assert.equal(Object.isFrozen(stored), true);
    assert.equal(Object.isFrozen(stored?.dataAccess.transfers[0].categories), true);
    assert.deepEqual(registry.listIds(), ['catalog-search']);
    assert.throws(() => registry.register(tool), /Duplicate AI tool ID/);
    assert.throws(() => registry.register({ ...tool, id: 'local-with-transfer', permission: 'read_local' }), /read_local/);
    assert.throws(() => registry.register({ ...tool, id: 'missing-schema', argsSchema: makeRuntimeSchema('no-json', 1, () => ({ ok: true as const, value: 'x' })) }), /JSON Schema/);
    registry.seal();
    assert.throws(() => registry.register({ ...tool, id: 'late-tool' }), /sealed/);
  }],
  ['provider registry is compiled, model-allowlisted, sealed, and does not expose credentials', () => {
    const registry = new AiProviderRegistry();
    const adapter = new FakeAdapter();
    registry.register({
      id: 'fake-provider', label: 'Deterministic fake', adapter,
      models: [{ id: 'fake-v1', label: 'Fake v1' }],
    });
    assert.equal(registry.get('fake-provider'), adapter);
    assert.equal(registry.supportsModel('fake-provider', 'fake-v1'), true);
    assert.equal(registry.supportsModel('fake-provider', 'unregistered-model'), false);
    assert.deepEqual(registry.listProfiles(), [{
      id: 'fake-provider', label: 'Deterministic fake', models: [{ id: 'fake-v1', label: 'Fake v1' }],
    }]);
    assert.equal(JSON.stringify(registry.listProfiles()).includes('apiKey'), false);
    assert.throws(() => registry.register({
      id: 'fake-provider', label: 'duplicate', adapter, models: [{ id: 'fake-v2', label: 'Fake v2' }],
    }), /Duplicate AI provider ID/);
    assert.throws(() => registry.register({
      id: 'other-provider', label: 'Mismatched', adapter, models: [{ id: 'fake-v1', label: 'Fake v1' }],
    }), /Invalid AI provider profile/);
    registry.seal();
    assert.throws(() => registry.register({
      id: 'other-provider', label: 'late', adapter: new FakeAdapter('other-provider'),
      models: [{ id: 'other-v1', label: 'Other' }],
    }), /sealed/);
  }],
];

async function main() {
  for (const [name, run] of tests) {
    await run();
    console.log(`✓ ${name}`);
  }
  console.log(`${tests.length}/${tests.length} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
