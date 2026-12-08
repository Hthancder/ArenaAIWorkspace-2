// Local settings, memory and redacted diagnostics contracts; deterministic storage only.
//   npx tsx scripts/tests/ai-persistence.test.ts

import assert from 'node:assert/strict';
import { AiDurableStore } from '../../src/services/ai/contracts/storage';
import { RuntimeSchema, ValidationResult } from '../../src/services/ai/contracts/types';
import { issue, makeRuntimeSchema } from '../../src/services/ai/contracts/validation';
import { AiLocalDiagnostics } from '../../src/services/ai/diagnostics/localDiagnostics';
import { AiMemoryRepository } from '../../src/services/ai/memory/memoryRepository';
import { AiSettingsRepository } from '../../src/services/ai/settings/settingsRepository';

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
  ['memory is namespaced, schema-checked, provenance-aware and opt-in for remote context', async () => {
    const storage = new FakeDurable();
    let time = 1_000;
    let policy = { useLocally: true, shareWithProvider: false, remoteMemoryConsent: false };
    const repo = new AiMemoryRepository(
      storage, [{ id: 'music-taste', schema: objectSchema }], () => time, () => 'memory-fixed01', () => policy
    );
    const access = { featureId: 'ai-dj', allowedNamespaces: ['music-taste'] };
    await assert.rejects(repo.save({ access, namespace: 'music-taste', value: { tag: 'rock' }, source: 'user_confirmed_inference' }));
    const record = await repo.save({ access, namespace: 'music-taste', value: { tag: 'rock' }, source: 'user' });
    assert.equal(record.source, 'user');
    assert.equal((await repo.readForFeature(access, 'music-taste')).length, 1);
    assert.deepEqual(await new AiMemoryRepository(storage, [{ id: 'music-taste', schema: objectSchema }]).readForFeature(access, 'music-taste'), []);
    assert.deepEqual(await repo.getRemoteContext(access, 'music-taste'), []);
    policy = { useLocally: true, shareWithProvider: true, remoteMemoryConsent: false };
    assert.deepEqual(await repo.getRemoteContext(access, 'music-taste'), []);
    policy = { useLocally: true, shareWithProvider: true, remoteMemoryConsent: true };
    assert.equal((await repo.getRemoteContext(access, 'music-taste')).length, 1);
    assert.equal((await repo.exportJson(access)).includes('holysic-ai-memory-v1'), true);
    assert.equal(await repo.setEnabled(access, record.id, false), true);
    assert.equal((await repo.listForManagement(access)).length, 0);
    assert.equal((await repo.listForManagement(access, { includeDisabled: true })).length, 1);
    await repo.setEnabled(access, record.id, true);
    const updated = await repo.updateRecord({ access, id: record.id, value: { tag: 'jazz' } });
    assert.equal((updated?.value as any).tag, 'jazz');
    assert.equal(await repo.delete(access, record.id), true);
    assert.equal((await repo.listForManagement(access)).length, 0);
  }],
  ['accepted inferred memory preserves provenance and requires confirmation to revise', async () => {
    const storage = new FakeDurable();
    const access = { featureId: 'ai-dj', allowedNamespaces: ['music-taste'] };
    const repo = new AiMemoryRepository(storage, [{ id: 'music-taste', schema: objectSchema }], () => 2_000, () => 'memory-infer01');
    const inference = await repo.save({
      access, namespace: 'music-taste', value: { tag: 'ambient' }, source: 'user_confirmed_inference', confirmed: true,
    });
    assert.equal(inference.lastConfirmedAt, 2_000);
    await assert.rejects(repo.updateRecord({ access, id: inference.id, value: { tag: 'jazz' } }));
    const changed = await repo.updateRecord({ access, id: inference.id, value: { tag: 'jazz' }, confirmed: true });
    assert.equal(changed?.source, 'user_confirmed_inference');
    assert.equal(changed?.lastConfirmedAt, 2_000);
  }],
  ['expired memory is not returned; denied namespaces cannot mutate and clear removes backups', async () => {
    const storage = new FakeDurable();
    let time = 5_000;
    const repo = new AiMemoryRepository(storage, [{ id: 'music-taste', schema: objectSchema }], () => time, () => 'memory-expired1');
    const access = { featureId: 'ai-dj', allowedNamespaces: ['music-taste'] };
    const record = await repo.save({ access, namespace: 'music-taste', value: { tag: 'ambient' }, source: 'user', expiresAt: 5_100 });
    time = 5_100;
    assert.equal(await repo.getForManagement(access, record.id), undefined);
    assert.equal((await repo.listForManagement(access)).length, 0);
    await assert.rejects(repo.save({ access: { featureId: 'ai-dj', allowedNamespaces: [] }, namespace: 'music-taste', value: { tag: 'rock' }, source: 'user' }));
    storage.data.set('@holysic/ai/memory_v1::bak', { version: 1, records: [{ stale: true }] });
    await repo.clearAll();
    assert.equal(storage.data.has('@holysic/ai/memory_v1'), false);
    assert.equal(storage.data.has('@holysic/ai/memory_v1::bak'), false);
  }],
  ['unknown or malformed memory records block destructive writes instead of being silently dropped', async () => {
    const storage = new FakeDurable();
    const memoryKey = '@holysic/ai/memory_v1';
    const stored = { version: 1, records: [{ id: 'memory-oldrecord1', namespace: 'retired-namespace', schemaVersion: 1, value: { old: true }, source: 'user', createdAt: 1, updatedAt: 1, enabled: true }] };
    storage.data.set(memoryKey, stored);
    const repo = new AiMemoryRepository(storage, [{ id: 'music-taste', schema: objectSchema }]);
    const access = { featureId: 'ai-dj', allowedNamespaces: ['music-taste'] };
    await assert.rejects(repo.save({ access, namespace: 'music-taste', value: { tag: 'jazz' }, source: 'user' }), (error: any) => error.code === 'storage_error');
    assert.deepEqual(storage.data.get(memoryKey), stored);
  }],
  ['unreadable settings and memory keys are never overwritten by fallback defaults', async () => {
    const storage = new FakeDurable();
    const settingsKey = '@holysic/ai/settings_v1';
    const memoryKey = '@holysic/ai/memory_v1';
    storage.data.set(settingsKey, { version: 1, masterEnabled: true });
    storage.data.set(memoryKey, { version: 1, records: [{ preserved: true }] });
    storage.unreadableKeys.add(settingsKey);
    storage.unreadableKeys.add(memoryKey);
    const settings = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj']), providerIds: new Set(['provider-a']), modelsForProvider: () => new Set(),
    });
    assert.equal((await settings.load()).masterEnabled, false);
    await assert.rejects(settings.save({ version: 1, masterEnabled: false }), (error: any) => error.code === 'storage_error');
    const memory = new AiMemoryRepository(storage, [{ id: 'music-taste', schema: objectSchema }]);
    const access = { featureId: 'ai-dj', allowedNamespaces: ['music-taste'] };
    await assert.rejects(memory.save({ access, namespace: 'music-taste', value: { tag: 'rock' }, source: 'user' }), (error: any) => error.code === 'storage_error');
    assert.deepEqual(storage.data.get(settingsKey), { version: 1, masterEnabled: true });
    assert.deepEqual(storage.data.get(memoryKey), { version: 1, records: [{ preserved: true }] });
  }],
  ['failed durable writes and removals return recoverable storage errors', async () => {
    const storage = new FakeDurable();
    const settingsKey = '@holysic/ai/settings_v1';
    const memoryKey = '@holysic/ai/memory_v1';
    storage.failedWrites.add(settingsKey);
    const settings = new AiSettingsRepository(storage, {
      featureIds: new Set(['ai-dj']), providerIds: new Set(['provider-a']), modelsForProvider: () => new Set(),
    });
    await assert.rejects(settings.save({ version: 1, masterEnabled: true }), (error: any) => error.code === 'storage_error');
    storage.failedWrites.add(memoryKey);
    const memory = new AiMemoryRepository(storage, [{ id: 'music-taste', schema: objectSchema }]);
    const access = { featureId: 'ai-dj', allowedNamespaces: ['music-taste'] };
    await assert.rejects(memory.save({ access, namespace: 'music-taste', value: { tag: 'jazz' }, source: 'user' }), (error: any) => error.code === 'storage_error');
    storage.failedWrites.delete(memoryKey);
    storage.failedRemoves.add(`${memoryKey}::bak`);
    await assert.rejects(memory.clearAll(), (error: any) => error.code === 'storage_error');
  }],
  ['diagnostics are allowlisted, opt-in, seven-day retained, capped and clearable', async () => {
    const storage = new FakeDurable();
    let enabled = true;
    let time = 10 * 24 * 60 * 60 * 1000;
    const diagnostics = new AiLocalDiagnostics(storage, () => enabled, () => time);
    await diagnostics.record({
      requestId: 'request-safe_1', featureId: 'ai-dj', providerId: 'provider-a', status: 'failed', errorCode: 'timeout', at: time,
      stageMs: { provider_call: 250, prompt: 9_000 }, counts: { providerCalls: 1, toolCalls: 0, outputBytes: 300 },
      prompt: 'private prompt', apiKey: 'secret',
    } as any);
    const listed = await diagnostics.list();
    assert.equal(listed.length, 1);
    assert.equal((listed[0].stageMs as any).prompt, undefined);
    const exported = await diagnostics.exportJson();
    assert.equal(exported.includes('private prompt'), false);
    assert.equal(exported.includes('secret'), false);
    for (let index = 0; index < 205; index++) {
      await diagnostics.record({ requestId: `request-${index}`, featureId: 'ai-dj', status: 'completed', at: time });
    }
    assert.equal((await diagnostics.list()).length, 200);
    enabled = false;
    assert.deepEqual(await diagnostics.list(), []);
    enabled = true;
    time += 8 * 24 * 60 * 60 * 1000;
    assert.deepEqual(await diagnostics.list(), []);
    await diagnostics.clear();
    assert.equal(storage.data.has('@holysic/ai/diagnostics_v1'), false);
  }],
  ['diagnostics reject payload-like identifiers and arbitrary error text', async () => {
    const storage = new FakeDurable();
    const diagnostics = new AiLocalDiagnostics(storage, () => true, () => 1_000);
    await diagnostics.record({ requestId: 'prompt with spaces', featureId: 'ai-dj', status: 'failed', at: 1_000, errorMessage: 'raw prompt' } as any);
    assert.deepEqual(await diagnostics.list(), []);
    assert.equal(JSON.stringify([...storage.data.values()]).includes('raw prompt'), false);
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
