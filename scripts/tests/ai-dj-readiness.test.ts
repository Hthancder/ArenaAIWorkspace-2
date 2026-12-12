// One answer to "can AI DJ run right now?", shared by every door.
//   npx tsx scripts/tests/ai-dj-readiness.test.ts
//
// The bug this pins: the composer computed readiness inline and the conversation did not compute it
// at all. A person whose settings only satisfied the composer got a chat box that accepted a
// message and failed after a round trip with "DJ không trả lời được" — while "AI mix" appeared to
// work fine. Two screens, two answers, one of them wrong.

import assert from 'node:assert/strict';
import { AiSettingsRepository } from '../../src/services/ai/settings/settingsRepository';
import { CUSTOM_PROVIDER_ID } from '../../src/services/ai/providers/customOpenAiCompatible';

/** The same tiny durable store the persistence suite uses: map + the three write guarantees. */
class FakeDurable {
  readonly data = new Map<string, unknown>();
  async read<T>(key: string, options: { fallback: T; validate: (value: unknown) => boolean }) {
    const exists = this.data.has(key);
    const value = exists ? this.data.get(key) : options.fallback;
    return { value: options.validate(value) ? (value as T) : options.fallback, source: exists ? ('stored' as const) : ('empty' as const) };
  }
  async write(key: string, value: unknown) { this.data.set(key, JSON.parse(JSON.stringify(value))); }
  async writeChecked(key: string, value: unknown) { this.data.set(key, JSON.parse(JSON.stringify(value))); return true; }
  async remove(key: string) { this.data.delete(key); }
  async removeChecked(key: string) { this.data.delete(key); return true; }
}
import type { AiDataCategory } from '../../src/services/ai/contracts/types';
import {
  AI_DJ_DEFAULT_TIMEOUT_SECONDS,
  AI_DJ_MAX_TIMEOUT_SECONDS,
  AI_DJ_MIN_TIMEOUT_SECONDS,
  AI_DJ_TIMEOUT_CHOICES,
} from '../../src/services/ai-dj/intent';
import {
  aiDjBlockMessage,
  aiDjComposerRequirements,
  aiDjConversationRequirements,
  checkAiDjReadiness,
  type AiDjReadinessInput,
} from '../../src/services/ai-dj/readiness';

const pass: string[] = [];
const fail: string[] = [];
// Async because one check walks the real settings repository end to end.
const pending: { name: string; run: () => void | Promise<void> }[] = [];
const test = (name: string, run: () => void | Promise<void>) => pending.push({ name, run });
const runAll = async () => {
  for (const { name, run } of pending) {
  try {
    await run();
    pass.push(name);
    console.log(`[OK  ] ${name}`);
  } catch (e) {
    fail.push(name);
    console.log(`[FAIL] ${name}\n        ${e instanceof Error ? e.message : e}`);
  }
  }
};

const POLICY = 'ai-dj-custom-endpoint-v4';
const SEARCH = 'ai-dj-search';
const AGENT = 'ai-dj-agent';

const receipt = (featureId: string, categories: readonly AiDataCategory[]) => ({
  providerId: 'custom-openai-compatible',
  featureId,
  policyVersion: POLICY,
  categories,
  grantedAt: 0,
});

/** A person for whom everything works. */
function healthy(overrides: Partial<AiDjReadinessInput['settings']> = {}, requirements = 'conversation') {
  return {
    settings: {
      masterEnabled: true,
      enabledFeatureIds: ['ai-dj', SEARCH, AGENT],
      providerProfileId: 'custom-openai-compatible',
      modelId: 'gpt-4o-mini',
      consents: [receipt('ai-dj', ['prompt', 'catalogue_query']), receipt(SEARCH, ['prompt', 'catalogue_query']), receipt(AGENT, ['prompt', 'catalogue_query', 'catalogue_result'])],
      remoteDataCategories: ['prompt', 'catalogue_result', 'catalogue_query'],
      ...overrides,
    },
    config: { baseUrl: 'https://api.example.com/v1', modelId: 'gpt-4o-mini' },
    policyVersion: POLICY,
    ...(requirements === 'conversation'
      ? aiDjConversationRequirements(AGENT, SEARCH)
      : aiDjComposerRequirements(SEARCH)),
  } as AiDjReadinessInput;
}

// ─────────────────────────────────────────────────────────────────────────────
// The report: composer works, chat does not
// ─────────────────────────────────────────────────────────────────────────────

test('a setup that satisfies the composer also satisfies the conversation', () => {
  const composer = checkAiDjReadiness(healthy({}, 'composer'));
  const conversation = checkAiDjReadiness(healthy({}, 'conversation'));
  assert.equal(composer.ready, true, 'the composer-shaped setup must be ready');
  assert.equal(conversation.ready, true, 'the same setup must not refuse the chat');
});

test('an agent feature that was never enabled blocks the chat, and names the feature', () => {
  const result = checkAiDjReadiness(healthy({ enabledFeatureIds: ['ai-dj', SEARCH] }, 'conversation'));
  assert.equal(result.ready, false);
  assert.equal(result.blockedBy, 'feature_off');
  assert.equal(result.action, 'open_settings');
  // the composer is still fine with the same settings — which is exactly how the mismatch looked
  assert.equal(checkAiDjReadiness(healthy({ enabledFeatureIds: ['ai-dj', SEARCH] }, 'composer')).ready, true);
});

test('an old consent receipt without the agent feature blocks the chat before a request is sent', () => {
  const settings = healthy();
  const result = checkAiDjReadiness({
    ...settings,
    settings: { ...settings.settings, consents: [receipt('ai-dj', ['prompt', 'catalogue_query']), receipt(SEARCH, ['prompt', 'catalogue_query'])] },
  });
  assert.equal(result.ready, false);
  assert.equal(result.blockedBy, 'consent_required');
  assert.equal(result.action, 'grant_consent', 'the person must be told to consent, not to "check settings"');
});

// ─────────────────────────────────────────────────────────────────────────────
// Order of reasons matters: fix the first thing listed
// ─────────────────────────────────────────────────────────────────────────────

test('the first blocker is the earliest thing in the setup order', () => {
  const nothing = checkAiDjReadiness(healthy({
    masterEnabled: false,
    enabledFeatureIds: [],
    consents: [],
    remoteDataCategories: [],
    providerProfileId: undefined,
    modelId: undefined,
  }));
  assert.equal(nothing.blockedBy, 'master_off');

  const noEndpoint = checkAiDjReadiness({ ...healthy(), config: undefined });
  assert.equal(noEndpoint.blockedBy, 'endpoint_missing');

  const noModel = checkAiDjReadiness(healthy({ modelId: undefined }));
  assert.equal(noModel.blockedBy, 'model_missing', 'an endpoint with no model is not usable, and says so');

  const wrongProvider = checkAiDjReadiness(healthy({ providerProfileId: 'someone-else' }));
  assert.equal(wrongProvider.blockedBy, 'endpoint_missing');
});

test('an optional catalogue does not gate prompt-only Chat; each actual destination still needs both receipt and global scope', () => {
  assert.equal(checkAiDjReadiness(healthy({remoteDataCategories:['prompt']})).ready,true);
  const revoked=checkAiDjReadiness({...healthy({remoteDataCategories:['prompt']}),...aiDjConversationRequirements(AGENT,SEARCH,{needsCatalogue:true})});
  assert.equal(checkAiDjReadiness(healthy({remoteDataCategories:[]})).ready,false);
  assert.equal(revoked.ready, false);
  assert.equal(revoked.blockedBy, 'consent_required', 'a receipt alone is not permission to send');
});

test('every blocked state has a message in both languages', () => {
  const codes = ['master_off', 'feature_off', 'endpoint_missing', 'model_missing', 'consent_required'] as const;
  for (const code of codes) {
    for (const vi of [true, false]) {
      const message = aiDjBlockMessage(code, vi);
      assert.ok(message.length > 8, `${code}/${vi} needs a real sentence`);
      assert.equal(/check your settings/i.test(message), false, 'never say "check your settings"');
    }
  }
});

test('consent granted in Settings makes the chat ready — the whole path, not each part', async () => {
  // "I allowed it in settings but cannot chat" was two bugs stacked, and neither threw:
  //   1. `sanitize` discarded any consent receipt whose categories were not already in
  //      `remoteDataCategories`, so a receipt written before the category list was dropped on the
  //      next read;
  //   2. `save()` rewrote the receipt list from the sanitized view, so the second of three receipts
  //      erased the first two.
  // This test walks the exact order the Settings screen writes things in, through the real
  // repository, and asks the same question the chat asks.
  const store = new FakeDurable();
  const features = ['ai-dj', 'ai-dj-search', 'ai-dj-agent'];
  let cached: any;
  const repo = new AiSettingsRepository(store as any, {
    featureIds: new Set(features),
    providerIds: new Set([CUSTOM_PROVIDER_ID]),
    modelsForProvider: () => new Set(cached?.models?.map((model: any) => model.id) || []),
  });
  await repo.save({ ...(await repo.load()), masterEnabled: true, enabledFeatureIds: features });
  const config = {
    label: 'My AI', baseUrl: 'https://api.example.com/v1', allowInsecureHttp: false,
    modelMode: 'auto' as const, apiFormat: 'chat_completions' as const, customHeaderNames: [],
    modelId: 'gpt-4o-mini', models: [{ id: 'gpt-4o-mini', label: 'gpt-4o-mini' }],
  };
  await store.writeChecked('@holysic/ai/custom_provider_v1', { version: 1, ...config });
  cached = config; // what `saveAiDjProviderConfig` refreshes before saving the model
  await repo.save({ ...(await repo.load()), providerProfileId: CUSTOM_PROVIDER_ID, modelId: 'gpt-4o-mini' });
  const grantedAt = Date.now();
  for (const featureId of features) {
    await repo.recordConsent({
      policyVersion: POLICY, providerId: CUSTOM_PROVIDER_ID, featureId, grantedAt,
      categories: featureId === 'ai-dj' ? ['prompt'] : featureId === AGENT ? ['prompt', 'catalogue_query', 'catalogue_result'] : ['prompt', 'catalogue_query'],
    });
  }
  await repo.save({ ...(await repo.load()), remoteDataCategories: ['prompt', 'catalogue_result', 'catalogue_query'] });

  const settings = await repo.load();
  assert.equal(settings.modelId, 'gpt-4o-mini', 'the model chosen on that screen survives');
  assert.equal(settings.consents.length, 3, 'every feature keeps its receipt');
  const readiness = checkAiDjReadiness({
    settings, config: config as any, policyVersion: POLICY,
    ...aiDjConversationRequirements('ai-dj-agent', 'ai-dj-search', { sharesMemory: false }),
  });
  assert.equal(readiness.ready, true, `the chat must be usable after consenting (blocked by ${readiness.blockedBy})`);
});

test('the timeout has three answers, and the default is one of them', () => {
  // The settings card shows pills instead of a number box, so the choices have to be sane and the
  // default has to be selectable — otherwise the card opens with nothing highlighted.
  assert.ok(AI_DJ_TIMEOUT_CHOICES.length >= 3);
  assert.ok(AI_DJ_TIMEOUT_CHOICES.some((choice) => choice.seconds === AI_DJ_DEFAULT_TIMEOUT_SECONDS));
  for (const choice of AI_DJ_TIMEOUT_CHOICES) {
    assert.ok(choice.seconds >= AI_DJ_MIN_TIMEOUT_SECONDS && choice.seconds <= AI_DJ_MAX_TIMEOUT_SECONDS);
    assert.ok(choice.vi.trim() && choice.en.trim(), 'both languages, or the pill is blank in one');
  }
  assert.equal(AI_DJ_DEFAULT_TIMEOUT_SECONDS, 30, 'the advertised default is the one the store uses');
  // Ascending, so the pills read 15 · 30 · 60 rather than in declaration order luck.
  const seconds = AI_DJ_TIMEOUT_CHOICES.map((choice) => choice.seconds);
  assert.deepEqual(seconds, [...seconds].sort((a, b) => a - b));
});

test('turning memory on makes the memory category required, not optional', () => {
  // A note that is sent without the `memory` category would be data leaving the device without a
  // receipt that mentions it — the exact thing the consent model exists to prevent.
  const settings = healthy();
  const withMemory = checkAiDjReadiness({
    ...settings,
    ...aiDjConversationRequirements(AGENT, SEARCH, { sharesMemory: true }),
    settings: { ...settings.settings, remoteDataCategories: ['prompt', 'catalogue_result', 'catalogue_query'] },
  });
  assert.equal(withMemory.ready, false);
  assert.equal(withMemory.blockedBy, 'consent_required');

  const allowed = checkAiDjReadiness({
    ...settings,
    ...aiDjConversationRequirements(AGENT, SEARCH, { sharesMemory: true }),
    settings: {
      ...settings.settings,
      remoteDataCategories: ['prompt', 'catalogue_result', 'catalogue_query', 'memory'],
      consents: [...settings.settings.consents.map((r) => ({ ...r, categories: [...r.categories, 'memory' as const] }))],
    },
  });
  assert.equal(allowed.ready, true);
});

test('the ready state carries no blocker and no action', () => {
  const result = checkAiDjReadiness(healthy());
  assert.deepEqual(result, { ready: true, blockedBy: undefined, action: undefined });
});

void runAll().then(() => {
  console.log(`\n${pass.length}/${pass.length + fail.length} checks passed`);
  process.exit(fail.length ? 1 : 0);
});
