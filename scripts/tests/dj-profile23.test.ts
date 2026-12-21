import {test} from 'node:test';
import assert from 'node:assert/strict';
import {djListenerProfile,currentListenerProfile,listenerProfileStamp} from '../../src/services/ai-dj/listenerProfile';
import {requestedMemoryPartition,selectRequestedNotes} from '../../src/services/ai-dj/requestedMemory';
import {hasDistinctSaveEvidence,canAutoRemember,readMemoryDecision,type DjMemoryDecision} from '../../src/services/ai-dj/memoryDecision';
import {normalizeMemoryNote,editAiDjMemoryNote,selectMemoryNotes,buildMemoryBlock} from '../../src/services/ai-dj/memoryNotes';
import {relevantLocalNotes} from '../../src/services/ai-dj/localNoteLookup';
import {prepareAiDjChatContext,fitAiDjProviderRound,type AiDjAgentInputV1} from '../../src/services/ai-dj/agent';
import {DEFAULT_CONTEXT_BUDGET} from '../../src/services/ai-dj/contextPlan';
import {normalizeSession,aiDjShareableHistory,interruptedDjPair} from '../../src/services/ai-dj/sessions';
const live={profileName:' Mây 夏 🎵',playerStyle:'LIQUID',accountName:'PRIVATE',customHeader:'PRIVATE',signature:'PRIVATE'};
const stored=JSON.stringify(live);
const profile=djListenerProfile(live)!;
const route='recipientA';
const owner='8'.repeat(64);
const slot=requestedMemoryPartition(route,live,stored,owner)!;
assert.ok(slot);
assert.equal(requestedMemoryPartition(route,live,stored),undefined);
const direct=(requestEvidence:string,quote:string):DjMemoryDecision=>({action:'save_requested',quote,requestEvidence,continueTask:false});
test('display name comes only from a vetted Home profile; no account, signature, secrets or guest defaults',()=>{
  assert.deepEqual(profile,{preferredName:'Mây 夏 🎵',playerStyle:'LIQUID'});
  assert.deepEqual(currentListenerProfile(live,stored),profile);
  for(const profileName of ['','     ','mail@example.com','https://example.test','x\ny','abc\u202e','x'.repeat(25),null,1])
    assert.equal(djListenerProfile({...live,profileName}),undefined);
  for(const v of [null,'{','[]','{}',JSON.stringify({...live,guestMode:true}),JSON.stringify({...live,profileName:'Moon'}),JSON.stringify({...live,playerStyle:'IPOD'})])
    assert.equal(currentListenerProfile(live,v),undefined);
  assert.equal(requestedMemoryPartition(route,{...live,guestMode:true},stored,owner),undefined);
  assert.equal(requestedMemoryPartition(route,live,'{}',owner),undefined);
  assert.equal(requestedMemoryPartition(route,live,'{',owner),undefined);
  assert.notEqual(slot,requestedMemoryPartition('recipientB',live,stored,owner));
});
test('profile is bounded user data, never system text; public/isolated/replayed turns stay clean',()=>{
  const input:AiDjAgentInputV1={message:'Chào',history:[],context:{appLanguage:'vi',sources:[],listenerProfile:profile},requestedPreferences:['Màu hổ phách']};
  const plan=prepareAiDjChatContext(input);
  const wire=fitAiDjProviderRound(plan,[],DEFAULT_CONTEXT_BUDGET,0).messages;
  assert.equal(wire.at(-1)?.content,'Chào');
  const quoted=wire.filter(m=>m.role==='user'&&m.content.includes('Mây 夏'));
  assert.equal(quoted.length,1);assert.deepEqual(JSON.parse(quoted[0].content),{holySicListener:profile});
  assert.doesNotMatch(wire[0].content,/PRIVATE|Mây 夏|Màu hổ phách/);
  for(const extra of [{messageOnly:true as const},{continueText:true as const},{publicRevision:true as const},{scheduleEditMode:'selected' as const}]){
    const clean=prepareAiDjChatContext({...input,context:{...input.context,...extra}});
    assert.doesNotMatch(JSON.stringify(clean.messages),/Mây 夏|LIQUID|Màu hổ phách/);
  }
  for(const extra of [{retainedGoalCount:1},{resumeFromRewind:true}]){
    const clean=prepareAiDjChatContext({...input,message:'Find 3 jazz songs',...extra});
    assert.doesNotMatch(JSON.stringify(clean.messages),/Mây 夏|LIQUID|Màu hổ phách/);
  }
});
test('transcript reuse is bound to name, style, route and consent; no stale interruption or absent provenance',()=>{
  const stamp=listenerProfileStamp(profile,route,100,owner);
  assert.match(stamp!,/^[a-f0-9]{64}$/);
  assert.equal(listenerProfileStamp(profile,route,100),undefined);
  const t={text:'Hi there',role:'assistant' as const,scopeVersion:1 as const,profileStamp:stamp};
  const s=normalizeSession({id:'listener',createdAt:Date.now(),updatedAt:Date.now(),turns:[t]})!;
  assert.equal(aiDjShareableHistory(s.turns,route,undefined,false,undefined,stamp).length,1);
  for(const other of [undefined,listenerProfileStamp(profile,route,200,owner),listenerProfileStamp(profile,'another',100,owner),
      listenerProfileStamp(profile,route,100,'6'.repeat(64)),
      listenerProfileStamp({...profile,preferredName:'Moon'},route,100,owner)])
    assert.equal(aiDjShareableHistory(s.turns,route,undefined,false,undefined,other).length,0);
  assert.equal(aiDjShareableHistory(normalizeSession({...s,turns:[{...t,profileStamp:'bad'}]})!.turns,route).length,0);
  assert.equal(interruptedDjPair([{role:'user',text:'Ask'},{...t,interrupted:true,interruptedRecipient:route}],route),undefined);
});
test('explicit quote is a structural fact boundary, not a keyword trigger',()=>{
  for(const [m,d] of [
    ['AI DJ nhớ là “anh thích màu xanh da trời”',direct('AI DJ nhớ là','anh thích màu xanh da trời')],
    ['Keep this: "I prefer teal"',direct('Keep this','I prefer teal')],
    ['覚えて「空色が好き」',direct('覚えて','空色が好き')],
    ['Giữ lại cho lần sau: Tôi làm gốm',direct('Giữ lại cho lần sau','Tôi làm gốm')],
  ] as const)assert.ok(hasDistinctSaveEvidence(m,d),m);
  const d=direct('Remember','I like orange');
  for(const m of ['Remember “I like orange” said Louise','Remember “I like orange” and more','She said “Remember I like orange”',
    'Remember “I like orange tonight”','Remember “I like orange”. Do not remember this.',
    'Here is an example: Remember “I like orange”','Remember “I like orange” “I like orange”'])
    assert.ok(!hasDistinctSaveEvidence(m,d),m);
  assert.ok(!hasDistinctSaveEvidence('Remember user@example.test',direct('Remember','user@example.test')));
  const auto={action:'remember_stated',subject:'listener',category:'personal_preference',horizon:'durable',quote:'I like orange',continueTask:false} as const;
  assert.deepEqual(readMemoryDecision(auto),auto);
  assert.ok(canAutoRemember(auto.quote,auto));
  assert.ok(!canAutoRemember('“I like orange”',auto));
  assert.equal(readMemoryDecision({...auto,replaces:'other'}),undefined);
  assert.equal(readMemoryDecision({...d,replaces:'prior note',continueTask:true}),undefined);
});
test('ordinary manual sharing never exports semantic notes; cross-chat reuse is independently released and relevance-ranked',()=>{
  const item=(id:string,text:string,requestedFor?:string)=>normalizeMemoryNote({id:'nauto-'+id,text,autoLocalOnly:true,requestedFor,topic:'personal_preference'})!;
  const shade=item('a','anh thích màu xanh da trời',slot);
  const rows=[item('b','đêm mùa đông'),item('c','màu cam','b'.repeat(64)),item('d','湖畔 散歩',slot),shade];
  assert.equal(buildMemoryBlock(rows,{share:true,language:'vi'}),undefined);
  assert.deepEqual(selectMemoryNotes(rows,900),[]);
  assert.deepEqual(selectRequestedNotes(rows,slot,'vi','màu gì?'),[shade]);
  assert.deepEqual(selectRequestedNotes(rows,slot,'vi','湖畔'),[rows[2]]);
  assert.deepEqual(selectRequestedNotes(rows,undefined,'en','color'),[]);
  assert.deepEqual(selectRequestedNotes([editAiDjMemoryNote(shade,'Replaced manually')!],slot,'vi',''),[]);
  assert.deepEqual(relevantLocalNotes(rows,{topic:'personal_preference',phrase:'xanh da trời',continueTask:false}),[shade]);
});
