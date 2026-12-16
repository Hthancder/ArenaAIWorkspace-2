import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildMemoryBlock,confirmDjNotePeriod,createMemoryNote,currentDjNote,editAiDjMemoryNote,
  normalizeMemoryNote,sameAiDjMemoryNote,selectMemoryNotes,type AiDjMemoryNote} from '../../src/services/ai-dj/memoryNotes';
import {requestedMemoryPartition,selectRequestedNotes} from '../../src/services/ai-dj/requestedMemory';
import {relevantLocalNotes} from '../../src/services/ai-dj/localNoteLookup';
import {aiDjShareableHistory,normalizeSession,withoutDjMemorySources} from '../../src/services/ai-dj/sessions';
import {createDurable} from '../../src/services/storage/durable';
import {readMemoryDecision} from '../../src/services/ai-dj/memoryDecision';
import {confirmAiDjMemorySuggestion,createAiDjMemorySuggestionSession} from '../../src/services/ai-dj/memorySuggestion';

const data=new Map<string,string>();
let reject='';
const store=createDurable({
  async getItem(k:string){return data.get(k)??null;},
  async setItem(k:string,v:string){if(k===reject)throw Error('full');data.set(k,v);},
  async removeItem(k:string){data.delete(k);},
},{retryDelayMs:1});
const key=require.resolve('../../src/services/storage/store');
require.cache[key]={id:key,filename:key,loaded:true,exports:{appDurable:store}} as NodeModule;
const owner=require('../../src/services/ai-dj/memoryOwner') as typeof import('../../src/services/ai-dj/memoryOwner');
const notes=require('../../src/services/ai-dj/memoryStore') as typeof import('../../src/services/ai-dj/memoryStore');
const fence=require('../../src/services/ai-dj/portableFence') as typeof import('../../src/services/ai-dj/portableFence');
const one='1'.repeat(64),two='2'.repeat(64),prefs={profileName:'Mây'};
const partition=(o=one,route='dj',live=prefs)=>requestedMemoryPartition(route,live,JSON.stringify(live),o)!;
const secret='mình thích màu xanh da trời';
const requested=normalizeMemoryNote({id:'nauto-c1',text:secret,requestedFor:partition(),origin:'requested',autoLocalOnly:true,
  topic:'personal_preference',createdAt:100,occurredAt:80,confirmedAt:100,revision:'r1'})!;
const imported=normalizeMemoryNote({id:'restored-1',text:'Tôi thường mở cello',origin:'imported',autoLocalOnly:true,topic:'listening_context',
  importedAt:1000,createdAt:80,revision:'r2',portableId:'a'.repeat(36)})!;

test('one local profile: display name is neither a release nor an owner; guest, malformed or cleared identity fails closed',async()=>{
  assert.ok(partition());
  assert.equal(partition(one,'dj',{profileName:'A different name'}),partition());
  assert.notEqual(partition(two),partition());
  assert.notEqual(partition(one,'other-route'),partition());
  assert.equal(requestedMemoryPartition('dj',prefs,JSON.stringify(prefs)),undefined);
  assert.equal(requestedMemoryPartition('dj',prefs,JSON.stringify({...prefs,guestMode:true}),one),undefined);
  const [a,b]=await Promise.all([owner.getDjMemoryOwner(true),owner.getDjMemoryOwner(true)]);
  assert.match(a!,/^[0-9a-f]{64}$/);assert.equal(a,b);
  const pk='@holysic/preferences_v1';data.set(pk,JSON.stringify({...prefs,guestMode:true}));
  assert.equal(await owner.getDjMemoryOwner(true),undefined);
  data.set(pk,JSON.stringify(prefs));assert.equal(await owner.getDjMemoryOwner(true),a);
  data.set(owner.DJ_MEMORY_OWNER_KEY,'null');
  assert.equal(await owner.getDjMemoryOwner(true),undefined);
  await owner.clearDjMemoryOwner(); assert.equal(await owner.getDjMemoryOwner(),undefined);
  assert.notEqual(await owner.getDjMemoryOwner(true),a);
});

test('no generic recency leak; relevant standing style, instrument and colour compete inside a bounded block',()=>{
  const general=createMemoryNote('I prefer plum envelopes')!,style={...createMemoryNote('Prefer short replies')!,topic:'interaction_style' as const};
  const rows=[general,imported,requested,style,createMemoryNote('Mình nghe nhạc không lời')!];
  assert.deepEqual(selectMemoryNotes(rows,900,'en','Play a Duke Ellington tribute'),[style]);
  assert.deepEqual(selectMemoryNotes(rows,900,'en','Instrumental sing-along'),[rows[4],style]);
  assert.deepEqual(selectMemoryNotes([general],900,'en',''),[]);
  assert.deepEqual(selectMemoryNotes(rows,900,'vi','Gợi ý nhạc phù hợp với mình'),[rows[4],style]);
  assert.deepEqual(selectMemoryNotes(rows,900,'vi','Gợi ý nhạc phù hợp để chạy bộ'),[style]);
  assert.deepEqual(selectRequestedNotes(rows,partition(),'en','What is my favourite colour?'),[requested]);
  assert.deepEqual(selectRequestedNotes(rows,partition(),'vi','Hôm nay anh muốn nghe jazz'),[]);
  const cover={...requested,text:'Tôi thích màu xanh da trời khi chọn bìa, phối màu và tông sáng.'};
  const unrelated='Mình hay nghe bản nào gần đây? So với bản đã thích, lời mở đầu khác nhau không? Chỉ dùng dữ liệu trên máy để so sánh cẩn thận nhé.';
  // Accent folding must not turn grammatical “đã” into a hit for “da trời”.
  assert.deepEqual(selectRequestedNotes([cover],partition(),'vi',unrelated),[]);
  assert.deepEqual(selectRequestedNotes([cover],partition(),'vi','Chọn màu bìa playlist và chủ đề'),[cover]);
  assert.deepEqual(selectRequestedNotes(rows,partition(two),'vi','Màu gì?'),[]);
  assert.equal(buildMemoryBlock([requested,imported],{language:'vi',share:true}),undefined);
  assert.deepEqual(relevantLocalNotes(rows,{topic:'listening_context',phrase:'cello',continueTask:false}),[imported]);
  assert.deepEqual(selectMemoryNotes(Array.from({length:30},(_,i)=>createMemoryNote('Jazz '+i)!),900,'en','jazz').length,5);
});

test('an expiry is a stored calendar boundary, not a confirmation on lookup, not an erasure',()=>{
  const clock=new Date(2026,2,8,22,58).valueOf();
  const manual=createMemoryNote('My playlist cover colour',clock)!;
  const timed=confirmDjNotePeriod(manual,'today',clock+1)!;
  const tomorrow=new Date(2026,2,9).valueOf();
  assert.equal(timed.expiresAt,tomorrow);
  assert(currentDjNote(timed,tomorrow-1));assert(!currentDjNote(timed,tomorrow));
  assert.equal(selectMemoryNotes([timed],900,'en','colour',tomorrow-1).length,1);
  assert.deepEqual(selectMemoryNotes([timed],900,'en','colour',tomorrow),[]);
  const expired=normalizeMemoryNote({...timed,expiresAt:1})!;
  assert.equal(buildMemoryBlock([expired],{language:'vi',share:true}),undefined);
  assert.deepEqual(relevantLocalNotes([expired],{phrase:'colour',continueTask:false}),[]);
  assert.deepEqual(selectRequestedNotes([{...requested,expiresAt:1}],partition(),'vi','màu'),[]);
  assert.equal(timed.confirmedAt,clock+1);assert.equal(timed.createdAt,clock);
  assert(!currentDjNote(normalizeMemoryNote({...timed,expiresAt:'later'})!));
  const revived=confirmDjNotePeriod(timed,'ongoing',tomorrow+1)!;
  assert.equal(revived.confirmedAt,tomorrow+1);assert.equal(revived.expiresAt,undefined);
  assert.equal(revived.text,manual.text);assert.ok(!sameAiDjMemoryNote(timed,revived));
});

test('metadata and revisions fence expired or corrected sources even when text and ID did not change',()=>{
  for(const change of [{origin:'automatic'},{importedAt:100},{occurredAt:71},{expiresAt:1010},{confirmedAt:110},{revision:'r0'}])
    assert.equal(sameAiDjMemoryNote(requested,normalizeMemoryNote({...requested,...change})),false);
  const edited=editAiDjMemoryNote(requested,'Chọn vàng mơ',120)!;
  assert.equal(edited.requestedFor,undefined);assert.equal(edited.topic,undefined);assert.equal(edited.occurredAt,undefined);
  assert.equal(edited.createdAt,100);assert.equal(edited.updatedAt,120);assert.equal(edited.confirmedAt,120);
  assert.equal(edited.autoLocalOnly,true);assert.equal(edited.origin,'manual');
  const old=normalizeMemoryNote({id:'old',text:'Câu cũ'})!;
  assert.equal(old.createdAt,0);assert.equal(old.confirmedAt,undefined);assert.equal(old.origin,undefined);
});

test('a saved mixed-turn source and its derived answer disappear from future projections, not from the local transcript',()=>{
  const follow='Tìm nhạc cho chuyến đi';
  const turns=normalizeSession({id:'music',createdAt:1,updatedAt:5,turns:[
    {role:'user',text:'Hãy nhớ '+secret+'. Gợi ý một bài.',messageOnly:true},
    {role:'assistant',text:'Được, chọn Blue.',scopeVersion:1,messageOnly:true},
    {role:'user',text:secret},
    {role:'assistant',text:'Legacy paraphrase',scopeVersion:1,privateScopes:['memory'],privateRecipient:'endpoint'},
    {role:'user',text:follow,scopeVersion:1},
    {role:'assistant',text:'Stylistic paraphrase',scopeVersion:1,privateScopes:['memory'],privateRecipient:'endpoint'}
  ]})!.turns;
  assert.equal(turns.length,6);
  assert.deepEqual(aiDjShareableHistory(withoutDjMemorySources(turns),'endpoint'),[{role:'user',content:follow}]);
});

test('import and correction share one lease: stale preview, arbitrary grant, capacity error and failed storage never partially append',async()=>{
  const initial=await notes.loadAiDjMemoryNotes();
  const live=await notes.mutateAiDjMemoryNote({kind:'add',note:requested,baseNotes:initial});
  await assert.rejects(notes.appendImportedDjNotes(initial,[imported],()=>{}));
  await assert.rejects(notes.appendImportedDjNotes(live,[{...imported,requestedFor:partition()}],()=>{}));
  await assert.rejects(notes.appendImportedDjNotes(live,[imported],()=>{throw Error('changed');}));
  await assert.rejects(notes.appendImportedDjNotes(live,[imported,imported],()=>{}));
  assert.equal((await notes.loadAiDjMemoryNotes()).length,1);
  reject='@holysic/ai/ai_dj_memory_v1';
  await assert.rejects(notes.appendImportedDjNotes(live,[imported],()=>{}));reject='';
  const restored=await notes.appendImportedDjNotes(live,[imported],()=>{});
  assert.equal(restored.length,2);assert.equal(restored[0].autoLocalOnly,true);
  const changed=await notes.mutateAiDjMemoryNote({kind:'confirm',base:restored[0],period:'today'});
  assert.equal(changed[0].autoLocalOnly,true);assert.equal(changed[0].requestedFor,undefined);
  assert.ok(!notes.sameStoredAiDjMemoryNote(restored[0],changed[0]));
  await assert.rejects(notes.mutateAiDjMemoryNote({kind:'remove',base:restored[0]}));
  await notes.mutateAiDjMemoryNote({kind:'remove',base:changed[0]});
  assert.equal(fence.wasRetired(await fence.retiredReferences(),'notes',imported.portableId!),true);
  const corrected=await notes.mutateAiDjMemoryNote({kind:'correct',base:changed[1],note:{...requested,text:'màu hổ phách'}});
  assert.equal(corrected.length,1);assert.equal(corrected[0].createdAt,100);
  await notes.clearAiDjMemoryNotes();assert.equal((await notes.loadAiDjMemoryNotes()).length,0);
});

test('automatic observation vs explicit direction: only the latter has a listener confirmation and a scoped recipient',async()=>{
  const gate={getMemorySuggestionVersion:()=>7,async whileMemorySuggestionsAllowed<T>(v:number,fn:()=>Promise<T>){return v===7?fn():undefined;}};
  const chat=createAiDjMemorySuggestionSession(gate);
  for(const direct of [false,true]){
    const quote=direct?'Tôi thích màu lam':'Khi ngồi vẽ mình thường mở cello';
    const message=direct?'Nhớ giúp mình “'+quote+'”':quote;
    const decision=readMemoryDecision(direct?{action:'save_requested',quote,requestEvidence:'Nhớ giúp mình',continueTask:false}:
      {action:'remember_stated',quote,subject:'listener',horizon:'durable',category:'listening_context',continueTask:false})!;
    const base=await notes.loadAiDjMemoryNotes();
    const preview=chat.openTurn(message,base,{recipient:partition(),disclosed:[]},123)(decision)!;
    const saved=await confirmAiDjMemorySuggestion(preview,quote,undefined,decision);
    assert(saved.ok);const n=saved.notes[0];
    assert.equal(n.occurredAt,123);assert.equal(n.origin,direct?'requested':'automatic');
    assert.equal(n.requestedFor,direct?partition():undefined);
    assert.equal(n.confirmedAt,direct?n.createdAt:undefined);
    assert.equal(buildMemoryBlock([n],{language:'vi',share:true}),undefined);
  }
});
