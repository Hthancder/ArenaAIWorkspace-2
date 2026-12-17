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
const retired=new Map<string,unknown>();
const id = require.resolve('../../src/services/storage/store');
require.cache[id] = { id, filename: id, loaded: true, exports: { appDurable: {
  read: async (k:string) => k.endsWith('/portable_fence_v1') ? {value:retired.get(k)??[],source:'stored'} : k.endsWith('::reset') ? {value:resetMark,source:resetMark ? 'stored':'empty'} : { value: structuredClone(stored), source: 'stored' },
  writeChecked: async (k: string, value: unknown) => { if (refuse) return false; if(k.endsWith('/portable_fence_v1')){retired.set(k,value);return true;} if (k.endsWith('::reset')) {resetMark=String(value); return true;} ++writes; stored = structuredClone(value as unknown[]); return true; },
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
const repository = makeRepo();
const decision=(quote:string)=>({action:'offer' as const,quote,continueTask:false});
const session=()=>{const inner=makeSession(repository);return {openTurn(text:string,notes: Parameters<typeof inner.openTurn>[1]){
 const inspect=inner.openTurn(text,notes);return (quote:string)=>inspect(decision(quote));
}};};
const phrase = 'I prefer acoustic jazz', another = 'Mình thích nghe nhạc không lời';
const offer = (s = session(), text = phrase) => s.openTurn(text, [])(text)!;
let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  stored = []; writes = 0; refuse = false; resetMark = null; await repository.save({...await repository.load(), masterEnabled:true}); await repository.setMemorySuggestionReview(true); await fn(); ++passed; console.log('✓ ' + name);
}
async function main() {
  await test('topic, language and vocabulary do not determine eligibility; structural bounds only',()=>{
    for(const literal of ['Lo-fi nào cũng được','Call me Anh next time','Le jazz, le matin','毎週ピアノで始める','Half-time grooves are my writing ritual.','Cho mình nghe 3/4'])assert.ok(valid(literal),literal);
    for(const invalid of ['', '  hi','x'.repeat(161),'hello\nreminder','a\u202eb'])assert.equal(valid(invalid),false);
  });
  await test('source comes only from a verified model action and complete literal current-turn evidence',()=>{
    const s=makeSession(repository);const pick=s.openTurn(phrase,[]);
    for(const args of [phrase,{}, {quote:phrase}, {action:'save_requested',quote:phrase,continueTask:false},decision('Someone else likes jazz')])assert.equal(pick(args),undefined);
    assert.equal(pick(decision(phrase))?.text,phrase);
    for(const input of ['Tonight '+phrase,phrase+' only once', 'Someone said: “'+phrase+'”', 'If '+phrase+', what would you play?'])
      assert.equal(session().openTurn(input,[])(phrase),undefined,input);
    assert.equal(session().openTurn(phrase+'. Please find a mix.',[])(phrase)?.text,phrase);
  });
  await test('current explicit request can commit under direct-only authority; review-only cannot be elevated; Undo exact row',async()=>{
    const asked='Keep that for future sessions.';
    const direct={action:'save_requested' as const,quote:phrase,requestEvidence:asked,continueTask:false};
    const current=phrase+'. '+asked;
    assert.equal(makeSession(repository).openTurn(current,[] )({...direct,requestEvidence:'Made up approval.'}),undefined);
    const preview=makeSession(repository).openTurn(current,[])(direct)!;
    assert.equal((await save(preview,phrase,undefined,direct)).ok,false);assert.equal(writes,0);
    await repository.setLocalMemoryMode('direct');
    const approved=makeSession(repository).openTurn(current,[])(direct)!;
    const result=await save(approved,phrase,undefined,direct);assert.ok(result.ok);assert.equal(writes,1);
    assert.equal((await save(approved,phrase,undefined,direct)).ok,false);
    const m=await import('../../src/services/ai-dj/memoryStore');
    assert.deepEqual(await m.mutateAiDjMemoryNote({kind:'remove',base:result.notes[0]}),[]);
    await repository.setLocalMemoryMode('review');
  });
  await test('automatic model-selected listener memory: structural origin, category, real opt-in plus reversible effect',async()=>{
    const quote='A quiet piano intro is my morning ritual';
    const d={action:'remember_stated' as const,quote,continueTask:false,subject:'listener' as const,horizon:'durable' as const,category:'listening_context' as const};
    const make=(turn:string=quote,arg:unknown=d)=>makeSession(repository).openTurn(turn,[])(arg);
    for(const wrong of [{...d,subject:'other'}, {...d,horizon:'tonight'}, {...d,category:'medical_history'}, {...d,quote:'I prefer jazz'}, {...d,continueTask:'yes'}])assert.equal(make(quote,wrong),undefined);
    for(const mark of [['“','”'],["'","'"],['‘','’'],['「','」'],['『','』']]){
      const quoted=mark[0]+quote+mark[1];assert.equal(make(quoted,{...d,quote:quoted}),undefined,quoted);
    }
    const onlyReview=make()!;
    assert.equal((await save(onlyReview,quote,undefined,d)).ok,false);assert.equal(writes,0);
    await repository.setLocalMemoryMode('direct');
    const chopped=make(quote+'. Another listener gave their preference.')!;
    assert.equal((await save(chopped,quote,undefined,d)).ok,false,'partial statement cannot get an ambient write');
    const local=make()!;const ok=await save(local,quote,undefined,d);assert.ok(ok.ok);assert.equal(writes,1);
    const m=await import('../../src/services/ai-dj/memoryStore');
    const receipt=ok.notes[0];
    assert.equal(receipt.autoLocalOnly,true);
    assert.equal(normalizeMemoryNote(receipt)?.autoLocalOnly,true);
    assert.equal(buildMemoryBlock([receipt],{language:'en',share:true}),undefined);
    assert.deepEqual(selectMemoryNotes([receipt],900),[]);
    const edited=await m.mutateAiDjMemoryNote({kind:'edit',base:receipt,text:'I edited this note in another view'});
    await assert.rejects(m.mutateAiDjMemoryNote({kind:'remove',base:receipt}),m.AiDjMemoryConflict);
    assert.equal(edited[0].text,'I edited this note in another view');assert.equal(edited[0].autoLocalOnly,true);
    await repository.setLocalMemoryMode('review');
  });
  await test('an explicit no-retention instruction fences all proposals for this turn, even if the model calls anyway',async()=>{
    await repository.setLocalMemoryMode('direct');const s=makeSession(repository);
    const {declinesMemoryForTurn}=await import('../../src/services/ai-dj/memoryDecision');
    for(const no of ['Đừng lưu nhé. Mình thích jazz','Mình thích jazz; đừng ghi nhớ câu này.', 'Please don’t save this. I prefer jazz.', 'Do not store my preference. I prefer slow rock.']){
      assert.equal(declinesMemoryForTurn(no),true,no);
      const inspect=s.openTurn(no,[]);
      for(const quote of [no,'Mình thích jazz','I prefer jazz.']){
        assert.equal(inspect(decision(quote)),undefined);
        assert.equal(inspect({action:'remember_stated',quote,continueTask:false,subject:'listener',horizon:'durable',category:'listening_preference'}),undefined);
        assert.equal(inspect({action:'save_requested',quote,requestEvidence:no,continueTask:false}),undefined);
      }
    }
    for(const unrelated of ['Đừng lưu playlist này.','Do not save this song.','I don’t remember the title.', 'Ví dụ: “Đừng lưu nhé”.','Don’t forget my jazz mix.']){
      assert.equal(declinesMemoryForTurn(unrelated),false,unrelated);
    }
    const quoted='Bạn giải thích câu “Đừng lưu nhé. Mình thích jazz” được không?';
    assert.equal(s.openTurn(quoted,[])(decision('Mình thích jazz')),undefined);
    assert.equal(writes,0);assert.equal(stored.length,0);
    assert.ok(s.openTurn(phrase,[])(decision(phrase)));
    assert.equal(writes,0);await repository.setLocalMemoryMode('review');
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
    assert.deepEqual(await save(p, 'x'.repeat(161)), { ok: false, reason: 'invalid' }); assert.equal(writes, 0);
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
    // Keep lexical ties deliberate: two consecutive calls to Date.now() can
    // straddle a millisecond, in which case the newer confirmation wins.
    const when=Date.UTC(2026,0,16,12);
    const a=createMemoryNote('Mình thường nghe nhạc pop',when)!, b=createMemoryNote('I prefer instrumental jazz',when)!;
    assert.equal(selectMemoryNotes([a,b],900,'vi','Tìm giúp mình một bài nhạc không lời',when+1)[0].id,b.id);
    assert.equal(selectMemoryNotes([a,b],900,'vi','Tìm giúp mình một bài nhạc',when+1)[0].id,a.id);
    const later=createMemoryNote(b.text,when+1)!;
    assert.equal(selectMemoryNotes([a,later],900,'vi','Tìm giúp mình một bài nhạc',when+1)[0].id,later.id);
  });
  console.log(passed+'/'+passed+' checks passed');
}
main().catch(e=>{ console.error(e); process.exitCode=1; });
