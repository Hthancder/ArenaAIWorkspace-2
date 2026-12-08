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
