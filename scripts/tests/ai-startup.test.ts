// Startup guard for the AI platform: can the app's feature registry actually be built?
//   npx tsx scripts/tests/ai-startup.test.ts
//
// Why this exists: `features.register(...)` runs while `appRuntime.ts` is being *imported*, which
// happens during app start. A definition that fails validation therefore does not produce a bad
// reply — it produces a black screen before anything renders.
//
// That is exactly what happened: `aiDjAgentOutputSchema` had no `jsonSchema`, the registry threw
// `ai-dj-agent generation schema must include a bounded provider JSON Schema`, and the app died on
// launch. Typecheck was clean. Every existing test passed, because they ran `feature.run()` directly
// and never asked the registry to accept the definitions. The IPA built fine too — bundling does not
// execute module bodies.
//
// So: build the real registry from the real definitions, here, on every test run.

import assert from 'node:assert/strict';
import { AiFeatureRegistry } from '../../src/services/ai/registry/featureRegistry';
import { AiToolRegistry } from '../../src/services/ai/registry/toolRegistry';
import { aiDjFeature } from '../../src/services/ai-dj/intent';
import { aiDjSearchFeature, aiDjToolRegistry } from '../../src/services/ai-dj/searchTool';
import { aiDjAgentFeature } from '../../src/services/ai-dj/agent';
import { createAiDjAgentToolRegistry } from '../../src/services/ai-dj/agentTools';

const pass: string[] = [];
const fail: string[] = [];
const test = (name: string, run: () => void) => {
  try {
    run();
    pass.push(name);
    console.log(`[OK  ] ${name}`);
  } catch (e) {
    fail.push(name);
    console.log(`[FAIL] ${name}\n        ${e instanceof Error ? e.message : e}`);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Registration itself — the launch path
// ─────────────────────────────────────────────────────────────────────────────

test('the real feature registry accepts every shipped feature', () => {
  const registry = new AiFeatureRegistry();
  // Same order and same call shape as `appRuntime.ts`.
  assert.doesNotThrow(() => registry.register(aiDjFeature), 'composer feature must register');
  assert.doesNotThrow(() => registry.register(aiDjSearchFeature), 'catalogue-search feature must register');
  assert.doesNotThrow(() => registry.register(aiDjAgentFeature), 'agent feature must register');
  assert.doesNotThrow(() => registry.seal());
  assert.deepEqual(
    registry.list().map((f) => f.id).sort(),
    ['ai-dj', 'ai-dj-agent', 'ai-dj-search']
  );
});

test('every generation schema has a provider JSON Schema (the crash in this file is about this)', () => {
  for (const feature of [aiDjFeature, aiDjSearchFeature, aiDjAgentFeature]) {
    assert.ok(feature.generationSchemas.length > 0, `${feature.id} must declare schemas`);
    for (const schema of feature.generationSchemas) {
      assert.ok(
        schema.jsonSchema && typeof schema.jsonSchema === 'object',
        `${feature.id}/${schema.id}: a missing jsonSchema is a launch crash, not a runtime error`
      );
    }
  }
});

test('the agent asks the model for prose only — never for track data', () => {
  const json = aiDjAgentFeature.outputSchema.jsonSchema as {
    properties?: Record<string, unknown>;
    required?: readonly string[];
  };
  assert.deepEqual(
    Object.keys(json.properties ?? {}).sort(),
    ['reply', 'searched', 'toolCallCount'],
    'the proposal is attached by the app; asking a strict provider to return it invites invention'
  );
  assert.equal(json.required?.includes('proposal'), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Tool registries — also built at import time via the feature allowlists
// ─────────────────────────────────────────────────────────────────────────────

test('the catalogue-search tool registry is valid and closed', () => {
  assert.ok(aiDjToolRegistry.listIds().length > 0);
  for (const id of aiDjToolRegistry.listIds()) {
    assert.ok(aiDjToolRegistry.get(id), `${id} must resolve`);
  }
});

test('the agent tool registry builds with a minimal host and seals', () => {
  assert.doesNotThrow(() =>
    createAiDjAgentToolRegistry({
      search: async () => [],
      nowPlaying: async () => undefined,
      resolve: () => [],
      offer: async () => undefined,
    })
  );
  assert.doesNotThrow(() => new AiToolRegistry().seal());
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Each feature's declared tools exist
// ─────────────────────────────────────────────────────────────────────────────

test('every tool a feature declares is registered somewhere the runtime can find it', () => {
  const available = new Set<string>([
    ...aiDjToolRegistry.listIds(),
    ...createAiDjAgentToolRegistry({
      search: async () => [],
      nowPlaying: async () => undefined,
      resolve: () => [],
      offer: async () => undefined,
    }).registry.listIds(),
  ]);
  for (const feature of [aiDjFeature, aiDjSearchFeature, aiDjAgentFeature]) {
    for (const toolId of feature.allowedToolIds) {
      assert.ok(available.has(toolId), `${feature.id} declares ${toolId} but nothing registers it`);
    }
  }
});

console.log(`\n${pass.length}/${pass.length + fail.length} checks passed`);
process.exit(fail.length ? 1 : 0);
