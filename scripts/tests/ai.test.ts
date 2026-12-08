// Pure tests for AI foundation contracts and static registration.
//   npx tsx scripts/tests/ai.test.ts

import assert from 'node:assert/strict';
import { AiFeatureDefinition, RuntimeSchema } from '../../src/services/ai/contracts/types';
import { AiFeatureRegistry } from '../../src/services/ai/registry/featureRegistry';
import {
  AiServiceError, describeAiDjFailure, isSettingsFixableFailure, makeAiServiceError, toAiServiceError,
} from '../../src/services/ai/runtime/errors';
import { makeRuntimeSchema, utf8ByteLength, validateJsonValue } from '../../src/services/ai/contracts/validation';

const passSchema = makeRuntimeSchema('sample-input', 1, (input: unknown) =>
  typeof input === 'string'
    ? { ok: true as const, value: input }
    : { ok: false as const, issues: [{ path: '', code: 'type' as const, message: 'Expected string' }] }
);

function feature(id = 'sample-feature'): AiFeatureDefinition<string, string> {
  const outputSchema = makeRuntimeSchema('sample-output', 1, (input: unknown) =>
    typeof input === 'string'
      ? { ok: true as const, value: input }
      : { ok: false as const, issues: [{ path: '', code: 'type' as const, message: 'Expected string' }] },
    { type: 'string', minLength: 1 }
  );
  return {
    id,
    version: 1,
    inputSchema: passSchema,
    outputSchema,
    generationSchemas: [outputSchema as RuntimeSchema<unknown>],
    allowedToolIds: ['search-catalog'],
    allowedMemoryNamespaces: ['music-taste'],
    contextPolicy: {
      allowedLocalCategories: ['local_preference'],
      allowedMemoryNamespaces: ['music-taste'],
      remoteCategories: ['prompt'],
    },
    dataManifest: {
      localCategories: ['local_preference'],
      destinations: [
        {
          id: 'ai-provider',
          kind: 'inference_provider',
          label: 'AI provider',
          categories: ['prompt'],
        },
      ],
    },
    budget: {
      deadlineMs: 10_000,
      maxProviderCalls: 1,
      maxToolCalls: 2,
      maxCallsPerTool: 2,
      maxToolConcurrency: 1,
      maxInputBytes: 2_000,
      maxOutputBytes: 4_000,
      maxToolResultBytes: 2_000,
    },
    async run(input) {
      return input;
    },
  };
}

type Test = [string, () => void | Promise<void>];
const tests: Test[] = [
  [
    'UTF-8 byte counting handles ASCII, multibyte text, and surrogate pairs',
    () => {
      assert.equal(utf8ByteLength('abc'), 3);
      assert.equal(utf8ByteLength('đ'), 2);
      assert.equal(utf8ByteLength('🎧'), 4);
      assert.equal(utf8ByteLength('\ud800'), 3);
    },
  ],
  [
    'JSON validation accepts bounded plain data and returns a detached safe object',
    () => {
      const source = { name: 'mix', nested: [1, true, null] };
      const result = validateJsonValue(source);
      assert.equal(result.ok, true);
      if (!result.ok) return;
      assert.notEqual(result.value, source);
      const safeObject = result.value as Record<string, unknown>;
      assert.deepEqual({ ...safeObject }, { name: 'mix', nested: [1, true, null] });
      assert.equal(Object.getPrototypeOf(safeObject), Object.prototype);
    },
  ],
  [
    'JSON validation rejects unsupported prototypes, non-finite numbers, and unsafe keys',
    () => {
      assert.equal(validateJsonValue(new Date()).ok, false);
      assert.equal(validateJsonValue(Number.NaN).ok, false);
      assert.equal(validateJsonValue(JSON.parse('{"__proto__":{"polluted":true}}')).ok, false);
      assert.equal(validateJsonValue(Object.create({ inherited: true })).ok, false);
    },
  ],
  [
    'JSON validation rejects accessors, sparse arrays, and symbol keys without invoking getters',
    () => {
      let invoked = false;
      const getter = Object.defineProperty({}, 'secret', {
        enumerable: true,
        get() {
          invoked = true;
          return 'unexpected';
        },
      });
      assert.equal(validateJsonValue(getter).ok, false);
      assert.equal(invoked, false);
      assert.equal(validateJsonValue([, 'value']).ok, false);
      assert.equal(validateJsonValue(Object.assign({}, { safe: true }, { [Symbol('hidden')]: true })).ok, false);
    },
  ],
  [
    'JSON validation enforces nesting, collection, and UTF-8 string budgets',
    () => {
      assert.equal(validateJsonValue({ a: { b: 1 } }, { maxDepth: 1 }).ok, false);
      assert.equal(validateJsonValue([1, 2, 3], { maxArrayLength: 2 }).ok, false);
      assert.equal(validateJsonValue({ a: '🎧🎧' }, { maxStringBytes: 7 }).ok, false);
      assert.equal(validateJsonValue({ a: '🎧🎧' }, { maxStringBytes: 8 }).ok, true);
      assert.equal(validateJsonValue({ a: '1234', b: '5678' }, { maxTotalBytes: 10 }).ok, false);
    },
  ],
  [
    'schema factory retains an explicit version and parses untrusted input',
    () => {
      const result = passSchema.parse('request');
      assert.deepEqual(result, { ok: true, value: 'request' });
      assert.equal(passSchema.parse({}).ok, false);
      assert.equal(passSchema.id, 'sample-input');
      assert.equal(passSchema.version, 1);
    },
  ],
  [
    'feature registry rejects duplicate, malformed and over-budget registrations',
    () => {
      const registry = new AiFeatureRegistry();
      registry.register(feature());
      assert.throws(() => registry.register(feature()), /Duplicate AI feature ID/);
      assert.throws(() => registry.register(feature('Bad_ID')), /kebab-case/);
      const missingProviderSchema = feature('missing-provider-schema');
      const runtimeOnly = makeRuntimeSchema('runtime-only', 1, (input: unknown) => ({ ok: true as const, value: input }));
      assert.throws(
        () => registry.register({ ...missingProviderSchema, generationSchemas: [runtimeOnly] }),
        /provider JSON Schema/
      );
      const base = feature('too-slow');
      const badBudget = { ...base, budget: { ...base.budget, deadlineMs: 3_600_001 } };
      assert.throws(() => registry.register(badBudget), /deadlineMs/);
    },
  ],
  [
    'feature registry checks policy against the declared data manifest',
    () => {
      const registry = new AiFeatureRegistry();
      const badBase = feature('undeclared-data');
      const bad = {
        ...badBase,
        contextPolicy: { ...badBase.contextPolicy, remoteCategories: ['memory' as const] },
      };
      assert.throws(() => registry.register(bad), /exceeds remote data manifest/);
      const memoryBase = feature('undeclared-memory');
      const badMemory = {
        ...memoryBase,
        contextPolicy: { ...memoryBase.contextPolicy, allowedMemoryNamespaces: ['other'] },
      };
      assert.throws(() => registry.register(badMemory), /exceeds the feature memory allowlist/);
    },
  ],
  [
    'feature registry seals, returns stable order, and freezes registered metadata',
    () => {
      const registry = new AiFeatureRegistry();
      const mutableTools = ['search-catalog'];
      const z = { ...feature('z-feature'), allowedToolIds: mutableTools };
      const a = feature('a-feature');
      registry.register(z);
      registry.register(a);
      mutableTools.push('unregistered-tool');
      assert.deepEqual(registry.list().map((entry) => entry.id), ['a-feature', 'z-feature']);
      assert.deepEqual(registry.get('z-feature')?.allowedToolIds, ['search-catalog']);
      assert.equal(Object.isFrozen(registry.get('z-feature')?.budget), true);
      registry.seal();
      assert.equal(registry.sealed, true);
      assert.throws(() => registry.register(feature('late-feature')), /sealed/);
    },
  ],
  [
    'typed errors keep only safe codes and bounded retry metadata',
    () => {
      const retry = makeAiServiceError('rate_limited', 'req-1', 5_000);
      assert.equal(retry.retryable, true);
      assert.equal(retry.retryAfterMs, 5_000);
      assert.equal(retry.requestId, 'req-1');
      assert.equal(makeAiServiceError('cancelled').retryable, false);
      const safe = toAiServiceError(new Error('raw provider payload with secret'), 'req-2');
      assert.ok(safe instanceof AiServiceError);
      assert.equal(safe.message, 'internal');
      assert.equal(safe.requestId, 'req-2');
      assert.equal(safe.message.includes('secret'), false);
    },
  ],
  ['the settings button appears only for failures settings can fix', async () => {
    const fixable = ['disabled', 'consent_required', 'unauthorized', 'unsupported', 'invalid_output', 'provider_request_rejected'] as const;
    for (const code of fixable) assert.equal(isSettingsFixableFailure(code), true, `${code} should send the person to settings`);
    // A rate limit, a timeout and a dropped network are not settings problems, and sending someone
    // to the endpoint page to fix them is a dead end.
    const notFixable = ['rate_limited', 'timeout', 'offline', 'tool_error', 'incomplete_response', 'cancelled', 'internal', undefined] as const;
    for (const code of notFixable) assert.equal(isSettingsFixableFailure(code), false, `${String(code)} is not a settings problem`);
    // Every code still has a sentence, and the two languages do not share text by accident.
    const codes = [
      'timeout', 'consent_required', 'disabled', 'cancelled', 'provider_refused', 'incomplete_response',
      'invalid_response', 'invalid_output', 'unauthorized', 'rate_limited', 'offline', 'tool_error',
      'policy_rejected', 'unsupported', 'provider_error', 'provider_request_rejected', 'storage_error', 'internal',
    ] as const;
    for (const code of codes) {
      const en = describeAiDjFailure(code, false);
      const vi = describeAiDjFailure(code, true);
      assert.ok(en.length >= 8 && vi.length >= 8, `${code} needs a real sentence`);
      assert.notEqual(en, vi, `${code} is not translated`);
    }
    assert.notEqual(describeAiDjFailure(undefined, false), describeAiDjFailure('timeout', false), 'the fallback is not the timeout sentence');
  }],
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
