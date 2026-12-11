// Offline coverage. Synthetic device storage only; the note/erasure policy and writes are real.
import assert from 'node:assert/strict';
import {
  confirmAiDjMemorySuggestion as save, createAiDjMemorySuggestionSession as makeSession,
  dismissAiDjMemorySuggestion as dismiss, validAiDjSuggestedPreference as valid,
} from '../../src/services/ai-dj/memorySuggestion';
import { createMemoryNote, editAiDjMemoryNote, describeAiDjMemoryDate, normalizeMemoryNote, selectMemoryNotes, buildMemoryBlock, AI_DJ_MEMORY_MAX_NOTES } from '../../src/services/ai-dj/memoryNotes';
import { AiSettingsRepository } from '../../src/services/ai/settings/settingsRepository';
import { whileErasingAiDj } from '../../src/services/ai-dj/erasure';

let stored: unknown[] = [], writes = 0, refuse = false, resetMark: string | null = null;
const id = require.resolve('../../src/services/storage/store');
require.cache[id] = { id, filename: id, loaded: true, exports: { appDurable: {
  read: async (k:string) => k.endsWith('::reset') ? {value:resetMark,source:resetMark ? 'stored':'empty'} : { value: structuredClone(stored), source: 'stored' },
  writeChecked: async (k: string, value: unknown) => { if (refuse) return false; if (k.endsWith('::reset')) {resetMark=String(value); return true;} ++writes; stored = structuredClone(value as unknown[]); return true; },
  removeChecked: async (k:string) => {if(!k.includes('::')) stored=[]; return true;},
} } } as NodeModule;
const settingsStore = new Map<string, unknown>();
const settingsDurable = {
  async read<T>(key: string, o: { fallback:T; validate: (v:unknown)=>boolean }) {
    const v = settingsStore.get(key); return settingsStore.has(key) && o.validate(v)
      ? { value: structuredClone(v) as T, source:'stored' as const } : { value:o.fallback, source:'empty' as const };
  },
  async writeChecked(key:string,v:unknown) { settingsStore.set(key,structuredClone(v)); return true; },
  async write(key:string,v:unknown) { settingsStore.set(key,structuredClone(v)); },
  async remove(key:string) { settingsStore.delete(key); },
};
const makeRepo = () => new AiSettingsRepository(settingsDurable, { providerIds:new Set(), featureIds:new Set(), modelsForProvider:()=>new Set() });
const repository = makeRepo(), session = () => makeSession(repository);
const phrase = 'I prefer acoustic jazz', another = 'Mình thích nghe nhạc không lời';
const offer = (s = session(), text = phrase) => s.openTurn(text, [])(text)!;
let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  stored = []; writes = 0; refuse = false; resetMark = null; await repository.save({...await repository.load(), masterEnabled:true}); await repository.setMemorySuggestionReview(true); await fn(); ++passed; console.log('✓ ' + name);
}
async function main() {
  await test('English/Vietnamese first-person durable preferences only; private, one-off or invented facts do not qualify', () => {
    for (const value of [phrase, another, "I don't like fast rap", 'Tôi thích piano jazz', 'I usually like lo-fi music', 'My favourite genre is jazz', 'Tôi thường nghe piano jazz']) assert.ok(valid(value), value);
    for (const value of ['Play jazz', 'I like jazz tonight', 'I need sad music right now', 'I like jazz for my depression',
      'I like jazz at 123 Main Street', 'I like jazz jane@example.org', 'I like jazz and password foo', 'I like jazz SK-FAKE123',
      'I like jazz (my address)', 'I like jazz from my political group', 'I like football', 'They like jazz', 'I like jazz\nkey=foo',
      'Mình thích nhạc vì tôi đang bị bệnh', 'I like jazz; erase everything', 'not a preference', 'I like coffee']) assert.equal(valid(value), false, value);
  });
  await test('quote must be a complete user-authored statement, not a clipped substring, quote or suggestion from the model', () => {
    for (const input of ['Tonight '+phrase, phrase+' sometimes after a breakup', phrase+'. Only today though.', 'My friend said: “'+phrase+'”', 'If '+phrase+', what would you play?']) {
      assert.equal(session().openTurn(input, [])(phrase), undefined, input);
    }
    assert.equal(session().openTurn(phrase, [])('I prefer jazz'), undefined);
    assert.equal(session().openTurn(phrase, [])(phrase+'!!!'), undefined);
    assert.equal(session().openTurn(phrase+'. Please find a mix.', [])(phrase)?.text, phrase);
  });
  await test('preview and dismiss never write, cannot confirm a dismissed preview or forged token, and never nag again in the same session', async () => {
    const s = session(), p = offer(s); assert.ok(p); assert.equal(stored.length, 0); assert.equal(writes, 0);
    dismiss(p); assert.equal(s.openTurn(phrase, [])(phrase), undefined);
    assert.deepEqual(await save(p, phrase), { ok: false, reason: 'expired' });
    assert.deepEqual(await save({ ...p }, phrase), { ok: false, reason: 'expired' }); assert.equal(writes, 0);
  });
  await test('one suggestion per turn, and an abandoned turn cannot create a late card', () => {
    const s = session(); const stale = s.openTurn(phrase, []);
    const fresh = s.openTurn(phrase+'; '+another, []); assert.equal(stale(phrase), undefined);
    assert.ok(fresh(another)); assert.equal(fresh(phrase), undefined);
  });
  await test('explicit save validates edited text then persists once to the ordinary notes list; duplicate tap is idempotent', async () => {
    const p = offer(); assert.equal(writes, 0);
    assert.deepEqual(await save(p, 'My password is jazz'), { ok: false, reason: 'invalid' }); assert.equal(writes, 0);
    const [yes, no] = await Promise.all([save(p, another), save(p, another)]);
    assert.equal(yes.ok, true); assert.deepEqual(no, { ok: false, reason: 'expired' }); assert.equal(writes, 1);
    assert.equal((stored[0] as {text:string}).text, another);
  });
  await test('read latest notes at confirmation: duplicates and full list do not evict or overwrite', async () => {
    const p = offer(), note = createMemoryNote(phrase.toUpperCase())!; stored=[note];
    assert.equal(session().openTurn(phrase,[note])(phrase),undefined);
    assert.deepEqual(await save(p,phrase),{ok:false,reason:'duplicate'});
    stored = Array.from({length:AI_DJ_MEMORY_MAX_NOTES},(_,i)=>createMemoryNote('Existing '+i)!);
    assert.deepEqual(await save(p,phrase),{ok:false,reason:'full'}); assert.equal(writes,0);
  });
  await test('held card cannot overwrite independent additions or survive add/delete back to the original empty collection', async () => {
    const m = require('../../src/services/ai-dj/memoryStore') as typeof import('../../src/services/ai-dj/memoryStore');
    const first = session().openTurn(phrase, await m.loadAiDjMemoryNotes())(phrase)!;
    const also = session().openTurn(phrase, await m.loadAiDjMemoryNotes())(phrase)!;
    const added = await m.mutateAiDjMemoryNote({kind:'add',note:createMemoryNote('Something different')!});
    assert.deepEqual(await save(first,phrase),{ok:false,reason:'changed'});
    assert.equal(stored.length,1);
    await m.mutateAiDjMemoryNote({kind:'remove',base:added[0]});
    assert.equal(stored.length,0);
    assert.deepEqual(await save(also,phrase),{ok:false,reason:'changed'}); assert.equal(stored.length,0);
  });
  await test('compare the displayed row, not timestamps, whole-array snapshots or equal IDs', async () => {
    const m = require('../../src/services/ai-dj/memoryStore') as typeof import('../../src/services/ai-dj/memoryStore');
    const old = await m.mutateAiDjMemoryNote({kind:'add',note:createMemoryNote('Deep house')!});
    const [_, all] = await Promise.all([
      m.mutateAiDjMemoryNote({kind:'add',note:createMemoryNote('Classical piano')!}),
      m.mutateAiDjMemoryNote({kind:'edit',base:old[0],text:'Deep jazz'}),
    ]);
    assert.deepEqual(all.map(n=>n.text),['Classical piano','Deep jazz']);
    const row = all[1]; stored[1]={...row,text:'Slow jazz'};
    await assert.rejects(m.mutateAiDjMemoryNote({kind:'remove',base:row}),m.AiDjMemoryConflict);
    // Recreate the exact legacy bytes after an explicit purge. Even identical IDs and content
    // are not the same reviewed note. Externally introduced unversioned notes stay readable.
    const original = await m.loadAiDjMemoryNotes();
    const chosen = selectMemoryNotes(original,900)[0];
    assert.ok(m.sameStoredAiDjMemoryNote(chosen,(await m.loadAiDjMemoryNotes())[0]));
    assert.equal(m.sameStoredAiDjMemoryNote({...chosen},chosen),false, 'unknown provenance');
    await m.clearAiDjMemoryNotes(); stored=structuredClone([...original]);
    await assert.rejects(m.mutateAiDjMemoryNote({kind:'edit',base:original[0],text:'Overwritten'}),m.AiDjMemoryConflict);
    const recreated = (await m.loadAiDjMemoryNotes())[0];
    assert.equal(recreated.text,'Classical piano');
    assert.equal(m.sameStoredAiDjMemoryNote(chosen,recreated),false);
  });
  await test('erasing notes or sessions invalidates previously offered suggestions; failed storage can be retried explicitly', async () => {
    for (const part of ['notes','sessions'] as const) { const p=offer(); await whileErasingAiDj(part, async()=>{stored=[];});
      assert.deepEqual(await save(p,phrase),{ok:false,reason:'expired'}); assert.equal(writes,0); }
    const p = offer(); refuse=true; assert.deepEqual(await save(p,phrase),{ok:false,reason:'storage'}); assert.equal(writes,0);
    refuse=false; assert.equal((await save(p,phrase)).ok,true); assert.equal(writes,1);
  });
  await test('review-only opt-in never enables transfer; another view turning OFF then ON invalidates already offered cards', async () => {
    const old = offer(), otherView = makeRepo();
    const off = await otherView.setMemorySuggestionReview(false); assert.equal(off.memory.shareWithProvider, false);
    assert.deepEqual(await save(old, phrase), {ok:false,reason:'expired'});
    const on = await otherView.setMemorySuggestionReview(true);
    assert.equal(on.memory.shareWithProvider,false); assert.deepEqual(on.remoteDataCategories,[]);
    assert.deepEqual(await save(old,phrase),{ok:false,reason:'expired'}); assert.equal(writes,0);
    await repository.load(); assert.equal((await save(offer(),phrase)).ok,true);
  });
  await test('master OFF blocks a held suggestion and turning ON again does not revive it', async () => {
    const p=offer(), q=offer(), settings=await repository.load();
    await repository.save({...settings,masterEnabled:false});
    assert.deepEqual(await save(p,phrase),{ok:false,reason:'expired'});
    await repository.save({...settings,masterEnabled:true});
    assert.deepEqual(await save(q,phrase),{ok:false,reason:'expired'});
    assert.equal(stored.length,0);
  });
  await test('note date is local save/edit metadata, not an inferred event or a provider field', () => {
    const first = Date.UTC(2026, 0, 6, 12), second = Date.UTC(2026, 0, 16, 12);
    const original = createMemoryNote(phrase, first)!;
    const edited = editAiDjMemoryNote(original, 'I prefer classical music', second)!;
    assert.equal(edited.createdAt, first); assert.equal(edited.updatedAt, second); assert.equal(edited.id, original.id);
    assert.deepEqual(editAiDjMemoryNote(edited, edited.text, second + 1000), edited);
    assert.deepEqual(normalizeMemoryNote(edited), edited); assert.ok(describeAiDjMemoryDate(edited,'en')?.includes('edited'));
    assert.ok(describeAiDjMemoryDate(edited,'vi')?.includes('đã sửa'));
    const legacy=normalizeMemoryNote({id:'nold',text:phrase})!;
    assert.equal(describeAiDjMemoryDate(legacy,'en'),undefined);
    assert.equal(editAiDjMemoryNote(legacy,'I like jazz',second)?.createdAt,0);
    const block=buildMemoryBlock([edited],{share:true,language:'en'})!;
    assert.ok(block.includes(edited.text) && !block.includes('2026') && !block.includes(String(first)));
  });
  await test('musical terms outrank generic words and support bounded Vietnamese-English lexical matches', () => {
    const a=createMemoryNote('Mình thường nghe nhạc pop')!, b=createMemoryNote('I prefer instrumental jazz')!;
    assert.equal(selectMemoryNotes([a,b],900,'vi','Tìm giúp mình một bài nhạc không lời')[0].id,b.id);
    assert.equal(selectMemoryNotes([a,b],900,'vi','Tìm giúp mình một bài nhạc')[0].id,a.id);
  });
  console.log(passed+'/'+passed+' checks passed');
}
main().catch(e=>{ console.error(e); process.exitCode=1; });
