// Run with node -r ./scripts/tests/personalization-loader.cjs --test scripts/tests/dj-memory31.test.ts.
// Real app storage/authority path with a synthetic AsyncStorage adapter: no provider, no device.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasDistinctSaveEvidence,resolveMemoryDecision,declinesMemoryForTurn,type DjMemoryDecision} from '../../src/services/ai-dj/memoryDecision';
import {confirmAiDjMemorySuggestion,createAiDjMemorySuggestionSession,isExplicitAiDjMemoryReview,type DjNoteIssue} from '../../src/services/ai-dj/memorySuggestion';
import {localMemoryReply,reconcileMemoryReply,safeDjVisibleStream,remoteMemoryClaim} from '../../src/services/ai-dj/musicMemoryIntent';
import {AiSettingsRepository} from '../../src/services/ai/settings/settingsRepository';
import {buildMemoryBlock,createMemoryNote} from '../../src/services/ai-dj/memoryNotes';
const asked=(quote:string,requestEvidence:string):DjMemoryDecision=>({action:'save_requested',quote,requestEvidence,continueTask:false});
const fact='anh thích màu xanh da trời';
const request='Ghi chú giúp anh';
const message=request+': '+fact+'.';

test('R31 direct resolution: complete echoed directive, literal quotation marks, NFC, courtesy, and no phrase-only grant',()=>{
  const cases=[
    [message,asked(fact,message),fact,request],
    [message,asked(fact+'.',message),fact+'.',request],
    ['Lần sau, nhớ giúp anh “'+fact+'”.',asked('“'+fact+'”','Lần sau, nhớ giúp anh'),fact,'Lần sau, nhớ giúp anh'],
    ['Ghi chú giúp anh là '+fact+' nhé.',asked(fact,request),fact,request],
    ['Nhớ giúp anh “'+fact+'” nhé.',asked(fact,'Nhớ giúp anh'),fact,'Nhớ giúp anh'],
    ['Ghi chú giúp anh rằng '+fact,asked(fact.normalize('NFD'),request),fact,request],
    ['Hãy nhớ cho lần sau. '+fact+'. Chọn bìa nào?',{...asked(fact,'Hãy nhớ cho lần sau'),continueTask:true},fact,'Hãy nhớ cho lần sau'],
    ['次回から：「僕は青色が好き」',asked('僕は青色が好き','次回から：「僕は青色が好き」'),'僕は青色が好き','次回から'],
  ] as const;
  for(const [turn,raw,quote,requestEvidence] of cases){
    const d=resolveMemoryDecision(turn,raw);
    assert.deepEqual(d,{...raw,quote,requestEvidence},turn);
    assert.ok(d&&hasDistinctSaveEvidence(turn,d),turn);
  }
  assert.equal(resolveMemoryDecision(message,undefined),undefined);
  const same=resolveMemoryDecision(fact,asked(fact,fact))!;
  assert.ok(same&&!hasDistinctSaveEvidence(fact,same),'identical literal cannot grant a direct save');
});

test('R31 malformed decisions may be corrected only by the model, never by adding missing qualifiers or authority',()=>{
  const bad=[
    [message,{action:'save_requested',quote:fact,requestEvidence:request}],
    [message,{action:'save_requested',quote:fact,continueTask:false}],
    [message,asked('anh thích màu đỏ',request)],
    [message,asked(fact,'Tự động lưu')],
    ['Ghi chú giúp anh là hôm nay '+fact+' thôi.',asked(fact,request)],
    ['Ghi chú giúp anh là anh không thích màu xanh da trời.',asked('thích màu xanh da trời',request)],
    ['Ví dụ: '+fact,asked(fact,'Ví dụ: '+fact)],
    ['Miu đừng ghi chú: '+fact,asked(fact,'Miu đừng ghi chú')],
    ['Đừng ghi chú: '+fact,asked(fact,'Đừng ghi chú')],
    ['Anh kể: “'+message+'”',asked(fact,request)],
    [message,asked(fact,'Ghi chú cho anh')],
    [request+': https://music.example',asked('https://music.example',request)],
    [message,{...asked(fact,request),replaces:'x',continueTask:true}],
    [message,{...asked(fact,request),continueTask:'false'}],
    [message,{...asked(fact,request),additional:true}],
  ] as const;
  for(const [turn,raw] of bad)assert.equal(resolveMemoryDecision(turn,raw),undefined,JSON.stringify([turn,raw]));
  assert.ok(!declinesMemoryForTurn('Đừng lưu playlist. '+message));
});

test('R31 explicit refusal wins over a forged echoed action for this turn only; playlist/file refusal is not a memory ban',()=>{
  for(const prompt of [
    'Anh không muốn Miu ghi chú','Miu, anh không cần em lưu ghi chú',
    'Lần này Miu đừng lưu','Trong phiên này mình không muốn bạn ghi nhớ',
    'Hôm nay anh không cho phép Miu tự động ghi chú','Miu đừng bao giờ lưu vào bộ nhớ',
    'Đừng lưu lần này','Mình không muốn lưu ghi chú','I do not want Miu to remember',
    'For this turn I don’t want you to save this note','Please do not save this preference',
  ]){
    const turn=prompt+': '+fact+'.';
    assert.ok(declinesMemoryForTurn(turn),prompt);
    assert.equal(resolveMemoryDecision(turn,asked(fact,turn)),undefined);
    assert.equal(resolveMemoryDecision(turn,asked(fact,prompt)),undefined);
  }
  for(const prompt of ['Anh không muốn lưu playlist','Lần này đừng lưu bài hát','Không muốn Miu lưu file','I do not want you to save this playlist']){
    const turn=prompt+'. '+fact+'. Ghi nhớ giúp anh.';
    assert.equal(declinesMemoryForTurn(turn),false,prompt);
    assert.ok(resolveMemoryDecision(turn,asked(fact,'Ghi nhớ giúp anh')),prompt);
  }
  assert.ok(resolveMemoryDecision(message,asked(fact,request)));
});

test('R31 no provider prose can be a local success receipt; unrelated music answer remains visible',()=>{
  const opt={memoryTurn:true,attempted:false,hasCard:false,standalone:false};
  for(const s of ['Miu đã lưu ghi chú này cho anh.', 'Đã nhớ.', 'Đã nhớ rồi anh nhé.', 'Đã ghi chú.', 'Miu nhớ rồi!', 'Nhớ rồi.', 'I have saved that note.']){
    assert.equal(safeDjVisibleStream(s),'');
    assert.ok(remoteMemoryClaim(s),s);
    assert.equal(reconcileMemoryReply(s,true,opt),localMemoryReply(true,false));
    const rest='Đây là danh sách nhạc.';
    assert.equal(reconcileMemoryReply(s+' '+rest,true,{...opt,attempted:true,saved:true}),rest);
  }
  assert.equal(safeDjVisibleStream('Anh đã nhớ em.'),'Anh đã nhớ em.');
  assert.equal(remoteMemoryClaim('Bạn chưa cho quyền.'),false);
  assert.equal(remoteMemoryClaim('Anh có thể ghi lại sở thích để lần sau mình trò chuyện tiếp.'),false);
  const music='Đã tìm được năm bài.';
  assert.equal(reconcileMemoryReply(music,true,{...opt,attempted:true,issue:'invalid'}),music+'\n\n'+localMemoryReply(true,false,'invalid'));
  assert.equal(reconcileMemoryReply('Đã nhớ.',true,{...opt,issue:'disabled'}),localMemoryReply(true,false,'disabled'));
  assert.equal(reconcileMemoryReply('Đã nhớ.',true,{...opt,attempted:true,standalone:true,issue:'duplicate'}),localMemoryReply(true,false,'duplicate'));
  assert.equal(reconcileMemoryReply('Đã nhớ.',true,{...opt,attempted:true,standalone:true,issue:'storage'}),localMemoryReply(true,false,'storage'));
});

test('R31 real durable store and agreement gate on non-web branch: silent drop, rejected write, revocation, verify once, duplicate, cold reload, stale Undo',async()=>{
  const key='@holysic/ai/ai_dj_memory_v1',data=new Map<string,string>();
  let fault:'silent'|'reject'|undefined,reads=0,writes=0,subscriptions=0;
  const kv={
    async getItem(k:string){if(k===key)++reads;return data.get(k)??null;},
    async setItem(k:string,value:string){
      if(k===key){++writes;if(fault==='silent')return;if(fault==='reject')throw Error('full');}
      data.set(k,value);
    },
    async removeItem(k:string){data.delete(k);},
  };
  for(const [moduleName,mock] of [['@react-native-async-storage/async-storage',kv],['react-native',{AppState:{addEventListener:()=>{++subscriptions;}}}]] as const){
    const id=require.resolve(moduleName);
    require.cache[id]={id,filename:id,loaded:true,exports:mock} as NodeModule;
  }
  const {appDurable}=require('../../src/services/storage/store') as typeof import('../../src/services/storage/store');
  const notes=require('../../src/services/ai-dj/memoryStore') as typeof import('../../src/services/ai-dj/memoryStore');
  assert.equal(subscriptions,1);assert.equal(typeof window,'undefined');
  const repo=new AiSettingsRepository(appDurable,{providerIds:new Set(),featureIds:new Set(),modelsForProvider:()=>new Set()});
  await repo.save({...await repo.load(),masterEnabled:true});
  const direct=await repo.setLocalMemoryMode('direct');
  assert.equal(direct.memory.shareWithProvider,false);
  const d=resolveMemoryDecision(message,asked(fact,message))!;
  const session=createAiDjMemorySuggestionSession(repo);
  const prepare=async()=>session.openTurn(message,await notes.loadAiDjMemoryNotes())(d)!;
  const confirm=async()=>confirmAiDjMemorySuggestion(await prepare(),fact,undefined,d);
  const stale=await prepare();
  await repo.setLocalMemoryMode('off');await repo.setLocalMemoryMode('direct');
  assert.deepEqual(await confirmAiDjMemorySuggestion(stale,fact,undefined,d),{ok:false,reason:'expired'});assert.equal(writes,0);
  for(const mode of ['silent','reject'] as const){
    fault=mode;
    assert.deepEqual(await confirm(),{ok:false,reason:'storage'});
    assert.equal(data.get(key),undefined);
  }
  fault=undefined;const [beforeWrites,beforeReads]=[writes,reads];
  const ready=await prepare();
  assert.ok(isExplicitAiDjMemoryReview(ready));
  const ok=await confirmAiDjMemorySuggestion(ready,fact,undefined,d);
  assert.ok(ok.ok);assert.equal(writes,beforeWrites+1);
  assert.ok(reads>=beforeReads+3,'prepare, compare, primary readback');
  assert.equal(ok.notes[0].text,fact);assert.equal(ok.notes[0].origin,'requested');
  assert.ok(ok.notes[0].autoLocalOnly&&!ok.notes[0].requestedFor);
  assert.equal(buildMemoryBlock(ok.notes,{language:'vi',share:true}),undefined);
  assert.equal((await confirmAiDjMemorySuggestion(ready,fact,undefined,d)).ok,false);
  const cold=require.resolve('../../src/services/ai-dj/memoryStore');delete require.cache[cold];
  const next=require(cold) as typeof notes;
  const rows=await next.loadAiDjMemoryNotes();
  assert.deepEqual(rows,ok.notes);
  let issue:DjNoteIssue|undefined;
  assert.equal(session.openTurn(message,rows,undefined,Date.now(),r=>issue=r)(d),undefined);
  assert.equal(issue,'duplicate');assert.equal(writes,beforeWrites+1);
  const fresh=await next.mutateAiDjMemoryNote({kind:'edit',base:rows[0],text:'anh thích màu hổ phách'});
  await assert.rejects(next.mutateAiDjMemoryNote({kind:'remove',base:rows[0]}),next.AiDjMemoryConflict);
  assert.deepEqual(await next.loadAiDjMemoryNotes(),fresh);
  const accent='anh thích cà';
  assert.ok(session.openTurn('Nhớ rằng '+accent,[createMemoryNote('anh thích cá')!])(asked(accent,'Nhớ rằng')),'search folding is not identity');
});
