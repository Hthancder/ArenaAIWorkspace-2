// Settings and consent persistence contracts; deterministic storage only.
// The inferred-memory and local-diagnostics modules were removed (§4): nothing in the app used them,
// and the notes the DJ actually remembers live in `ai-dj/memoryStore.ts`.
//   npx tsx scripts/tests/ai-persistence.test.ts

import assert from 'node:assert/strict';
import { AiDurableStore } from '../../src/services/ai/contracts/storage';
import { RuntimeSchema, ValidationResult } from '../../src/services/ai/contracts/types';
import { issue, makeRuntimeSchema } from '../../src/services/ai/contracts/validation';
import { AiSettingsRepository } from '../../src/services/ai/settings/settingsRepository';
import {
  AI_DATA_PART_IDS, AI_DATA_PART_LABELS, AI_STORAGE_KEYS_BY_PART,
} from '../../src/services/ai/dataParts';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

class FakeDurable implements AiDurableStore {
  readonly data = new Map<string, unknown>();
  readonly unreadableKeys = new Set<string>();
  readonly failedWrites = new Set<string>();
  readonly failedRemoves = new Set<string>();
  readCount = 0;
  async read<T>(key: string, options: { fallback: T; validate: (value: unknown) => boolean }) {
    this.readCount++;
    const exists = this.data.has(key);
    const unreadable = this.unreadableKeys.has(key);
    const value = unreadable ? options.fallback : exists ? this.data.get(key) : options.fallback;
    return {
      value: options.validate(value) ? value as T : options.fallback,
      source: unreadable ? 'unreadable' as const : exists ? 'stored' as const : 'empty' as const,
    };
  }
  async write(key: string, value: unknown) {
    if (this.unreadableKeys.has(key)) return;
    this.data.set(key, JSON.parse(JSON.stringify(value)));
  }
  async writeChecked(key: string, value: unknown) {
    if (this.unreadableKeys.has(key) || this.failedWrites.has(key)) return false;
    this.data.set(key, JSON.parse(JSON.stringify(value)));
    return true;
  }
  async remove(key: string) { this.data.delete(key); }
  async removeChecked(key: string) {
    if (this.failedRemoves.has(key)) return false;
    this.data.delete(key);
    return true;
  }
}

const objectSchema = makeRuntimeSchema<{ tag: string }>('taste-v1', 1, (value): ValidationResult<{ tag: string }> => {
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as any).tag === 'string') {
    return { ok: true, value: { tag: (value as any).tag } };
  }
  return { ok: false, issues: [issue('tag', 'type', 'Expected tag')] };
});

const tests: Array<[string, () => void | Promise<void>]> = [
  ['AI settings default to local/offline-safe and sanitize unknown IDs and secret-shaped fields', async () => {
    const storage = new FakeDurable();
    const repository = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj']),
      providerIds: new Set(['approved-provider']),
      modelsForProvider: (id) => id === 'approved-provider' ? new Set(['safe-model']) : new Set(),
    });
    const defaults = await repository.load();
    assert.equal(defaults.masterEnabled, false);
    assert.equal(defaults.providerProfileId, undefined);
    assert.equal(defaults.memory.shareWithProvider, false);
    const saved = await repository.save({
      version: 1,
      masterEnabled: true,
      enabledFeatureIds: ['ai-dj', 'unknown-feature', '__proto__'],
      providerProfileId: 'unapproved-provider',
      modelId: 'unsafe-model',
      localPersonalization: 'allowed',
      remoteDataCategories: ['prompt', 'made_up'],
      memory: { useLocally: true, shareWithProvider: true, inferredPreferences: 'review' },
      response: { language: 'en', detail: 'verbose', profile: 'unknown' },
      apiKey: 'must-not-persist',
      consents: [{ policyVersion: 'v1', providerId: 'approved-provider', featureId: 'ai-dj', categories: ['prompt'], grantedAt: 10 }],
    });
    assert.deepEqual(saved.enabledFeatureIds, ['ai-dj']);
    assert.equal(saved.providerProfileId, undefined);
    assert.equal(saved.modelId, undefined);
    assert.deepEqual(saved.remoteDataCategories, ['prompt']);
    assert.equal(saved.memory.shareWithProvider, false);
    const raw = JSON.stringify([...storage.data.values()]);
    const exported = await repository.exportJson();
    assert.equal(exported.includes('must-not-persist'), false);
    assert.equal(raw.includes('must-not-persist'), false);
    assert.equal(raw.includes('unapproved-provider'), false);
  }],
  ['consent is recipient/feature/category scoped, replaceable, revocable, and reset is safe', async () => {
    const storage = new FakeDurable();
    const repo = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj']), providerIds: new Set(['provider-a']),
      modelsForProvider: () => new Set(['model-a']),
    });
    const memoryOff = await repo.save({
      version: 1, providerProfileId: 'provider-a', remoteDataCategories: ['memory'],
      localPersonalization: 'off', memory: { useLocally: true, shareWithProvider: true, inferredPreferences: 'off' },
    });
    assert.equal(memoryOff.memory.useLocally, false);
    assert.equal(memoryOff.memory.shareWithProvider, false);
    await repo.save({ version: 1, providerProfileId: 'provider-a', remoteDataCategories: ['prompt', 'memory'], localPersonalization: 'allowed' });
    const receipt = { policyVersion: 'privacy-v1', providerId: 'provider-a', featureId: 'ai-dj', categories: ['prompt'] as const, grantedAt: 123 };
    await repo.recordConsent(receipt);
    await repo.recordConsent({ ...receipt, grantedAt: 456 });
    assert.equal((await repo.load()).consents.length, 1);
    assert.equal((await repo.load()).consents[0].grantedAt, 456);
    assert.equal((await repo.revokeConsent('provider-a', 'ai-dj')).consents.length, 0);
    assert.equal((await repo.reset()).masterEnabled, false);
    assert.equal((await repo.load()).providerProfileId, undefined);
  }],
  ['a granted consent survives the next read, which is what "I consented but cannot chat" was', async () => {
    // The bug: `sanitize` dropped every receipt whose categories were not already in
    // `remoteDataCategories`. Consent grants happened on a device where the categories had not been
    // written yet (or were revoked a moment earlier by an endpoint change), so the receipt was
    // written, then silently discarded on the very next read. Settings showed "already allowed";
    // the chat said "consent needed". Nothing threw, so no test failed.
    const storage = new FakeDurable();
    const repo = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj', 'ai-dj-search', 'ai-dj-agent']),
      providerIds: new Set(['custom-openai-compatible']),
      modelsForProvider: () => new Set(['model-a']),
    });
    await repo.save({
      version: 1, masterEnabled: true,
      enabledFeatureIds: ['ai-dj', 'ai-dj-search', 'ai-dj-agent'],
      providerProfileId: 'custom-openai-compatible', modelId: 'model-a',
    });
    // A receipt arriving while remoteDataCategories is still empty — the exact order that broke.
    await repo.recordConsent({
      policyVersion: 'ai-dj-custom-endpoint-v3', providerId: 'custom-openai-compatible',
      featureId: 'ai-dj-agent', categories: ['prompt', 'catalogue_query'], grantedAt: Date.now(),
    });
    const read = await repo.load();
    assert.equal(read.consents.length, 1, 'the receipt must still be there on the next read');
    assert.deepEqual(read.consents[0].categories, ['prompt', 'catalogue_query']);
    // Keeping the receipt is not the same as allowing the transfer: the gate requires the receipt
    // *and* the matching entry in `remoteDataCategories`. A receipt therefore cannot become a back
    // door into sending data — `ai-dj-readiness.test.ts` covers that half, from the other side.
    const contradictory = await repo.save({
      ...read,
      consents: [{ policyVersion: 'v1', providerId: 'custom-openai-compatible', featureId: 'ai-dj', categories: ['listening_history'], grantedAt: Date.now() }],
      remoteDataCategories: [],
    });
    assert.equal(contradictory.consents.length, 1, 'the receipt is still recorded, as it was given');
    assert.deepEqual(contradictory.remoteDataCategories, [], 'but nothing is allowed to leave the device');
  }],
  ['settings do not migrate an unknown schema version into enabled/network consent', async () => {
    const storage = new FakeDurable();
    storage.data.set('@holysic/ai/settings_v1', { version: 99, masterEnabled: true, remoteDataCategories: ['prompt'] });
    const repo = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj']), providerIds: new Set(['provider-a']), modelsForProvider: () => new Set(),
    });
    const settings = await repo.load();
    assert.equal(settings.masterEnabled, false);
    assert.deepEqual(settings.remoteDataCategories, []);
  }],
  ['unreadable settings are never overwritten by fallback defaults', async () => {
    const storage = new FakeDurable();
    const settingsKey = '@holysic/ai/settings_v1';
    storage.data.set(settingsKey, { version: 1, masterEnabled: true });
    storage.unreadableKeys.add(settingsKey);
    const settings = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj']), providerIds: new Set(['provider-a']), modelsForProvider: () => new Set(),
    });
    assert.equal((await settings.load()).masterEnabled, false);
    await assert.rejects(settings.save({ version: 1, masterEnabled: false }), (error: any) => error.code === 'storage_error');
    // The unreadable value is still there, byte for byte: a read failure must not become a wipe.
    assert.deepEqual(storage.data.get(settingsKey), { version: 1, masterEnabled: true });
  }],
  ['failed durable writes return recoverable storage errors and change nothing', async () => {
    const storage = new FakeDurable();
    const settingsKey = '@holysic/ai/settings_v1';
    storage.failedWrites.add(settingsKey);
    const settings = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj']), providerIds: new Set(['provider-a']), modelsForProvider: () => new Set(),
    });
    await assert.rejects(settings.save({ version: 1, masterEnabled: true }), (error: any) => error.code === 'storage_error');
    assert.equal(storage.data.has(settingsKey), false, 'a failed write leaves no partial value');
  }],
];

tests.push(['every AI storage key in the source belongs to a part of "delete all AI data"', () => {
  // Walk the real files. The bug this catches is a future key that nothing knows how to delete:
  // the person taps "delete all AI data", sees a success message, and their text is still there.
  const keys = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (!/\.tsx?$/.test(entry) || /\.test\.ts$/.test(entry)) continue;
      const source = readFileSync(full, 'utf8');
      for (const match of source.matchAll(/'(@holysic\/ai\/[a-z0-9_]+)'/g)) keys.add(match[1]);
    }
  };
  walk('src');
  assert.ok(keys.size >= 5, `expected the AI keys to be found in src, saw ${keys.size}`);
  const known = new Set(Object.values(AI_STORAGE_KEYS_BY_PART).flat());
  assert.deepEqual([...keys].filter((key) => !known.has(key)), [], 'these AI storage keys are not covered by any deletable part');
  // And the reverse: a key declared here that no longer exists in the source is a stale claim.
  assert.deepEqual([...known].filter((key) => !keys.has(key)), [], 'these keys are claimed by a part but not found in the source');
  // Every part has a name in both languages: a partial failure must be reportable.
  for (const id of AI_DATA_PART_IDS) {
    assert.ok(AI_DATA_PART_LABELS[id]?.vi && AI_DATA_PART_LABELS[id]?.en, `${id} needs a label`);
  }
  assert.equal(new Set(AI_DATA_PART_IDS).size, AI_DATA_PART_IDS.length, 'no duplicate parts');
  assert.deepEqual([...AI_DATA_PART_IDS].sort(), Object.keys(AI_DATA_PART_LABELS).sort());
  // Music data is not an AI part: "delete AI data" must never mean "delete my listening history".
  const music = [...known].filter((key) => /history|playlist|liked|library|download/.test(key));
  assert.deepEqual(music, [], 'AI data deletion must not reach music data');
}]);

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
