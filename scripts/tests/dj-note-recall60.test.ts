// node -r ./scripts/tests/personalization-loader.cjs --test scripts/tests/dj-note-recall60.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aiDjAgentFeature,AI_DJ_AGENT_TOOLS as T} from '../../src/services/ai-dj/agent';
import {noteLookupSchema,groundedLookup,type LocalNoteLookup} from '../../src/services/ai-dj/localNoteLookup';
import {createNoteRecall,noteResultSchema,rankNoteLookup,type NoteLookupResult} from '../../src/services/ai-dj/noteRecall';
import {selectMemoryNotes,createMemoryNote,normalizeMemoryNote,type AiDjMemoryNote} from '../../src/services/ai-dj/memoryNotes';
import {chatMemoryAction} from '../../src/services/ai-dj/chatMemoryAction';
import {reconcileMemoryReply} from '../../src/services/ai-dj/musicMemoryIntent';
import type {AiFeatureRuntime} from '../../src/services/ai/contracts/types';
const owner='a'.repeat(64);
const other='b'.repeat(64);
const manual={manual:true,requested:false},both={...manual,requested:true};
const overview={view:'overview',continueTask:false} as const;
const recent={...overview,view:'recent'} as const;
const requested=(i:number,text:string,props:Partial<AiDjMemoryNote>={})=>normalizeMemoryNote({
  id:'nauto-'+i,origin:'requested',requestedFor:owner,autoLocalOnly:true,topic:'personal_preference',
  text,createdAt:100+i,confirmedAt:100+i,...props})!;
const colour=requested(1,'anh thích màu hổ phách',{updatedAt:145,confirmedAt:145});
const instrument=requested(2,'khi ngồi vẽ anh mở cello',{topic:'listening_context'});
const unrelated=requested(3,'anh thích bánh quế');
const stack=[unrelated,instrument,colour];

test('recall inputs and results are closed: no implied broad mode, ungrounded phrase, prompt override, cursor or private metadata',()=>{
  for(const message of ['DJ nhớ gì về mình?','What do you remember about me?']){
    assert.equal(chatMemoryAction(message,{online:true,sharedRecall:true}),undefined);
    assert.deepEqual(chatMemoryAction(message,{online:false,sharedRecall:true}),{kind:'view'});
  }
  assert.deepEqual(chatMemoryAction('Mở bộ nhớ',{online:true,sharedRecall:true}),{kind:'view'});
  for(const q of [overview,{...recent,page:2},{topic:'personal_preference',continueTask:true}])assert(noteLookupSchema.parse(q).ok);
  for(const q of [{continueTask:false},{...overview,page:0},{...overview,page:2.4},{...overview,page:4},
    {...overview,phrase:'anh'},{...overview,topic:'interaction_style'},{...overview,requestedFor:owner},
    {...overview,manual:true},{...overview,view:'all'}])assert(!noteLookupSchema.parse(q).ok);
  assert(!groundedLookup('Miu nhớ gì về anh?',{phrase:'cello',continueTask:false}));
  assert(groundedLookup('Góc ngồi vẽ?',{phrase:'ngoi ve',continueTask:false}));
  for(const result of [{status:'handled_on_device',count:1},{status:'empty',requestedPreferences:['x']},
    {status:'matched',requestedPreferences:['x'],id:'a'},{status:'matched',savedTasteNotes:['x','y','z']},
    {status:'matched',savedTasteNotes:['x'],limited:true,nextPage:2},{status:'matched'},{status:'nearby',savedTasteNotes:['x'.repeat(161)]}])
    assert(!noteResultSchema.parse(result).ok);
});

test('broad questions cover distinct topics; recent orders by correction; a narrow miss tries the subject across tags and never pads with unrelated facts',()=>{
  assert.deepEqual(rankNoteLookup(stack,overview).matches,[colour,instrument,unrelated]);
  assert.deepEqual(rankNoteLookup(stack,recent).matches,[colour,unrelated,instrument]);
  const q={topic:'personal_preference',phrase:'ngoi ve',continueTask:false} as const;
  assert.deepEqual(rankNoteLookup(stack,q),{nearby:true,matches:[instrument]});
  assert.deepEqual(rankNoteLookup(stack,{...q,phrase:'drawing music'}),{nearby:true,matches:[instrument]});
  assert.deepEqual(rankNoteLookup(stack,{...q,phrase:'ngôi nhà'}).matches,[]);
  assert.deepEqual(rankNoteLookup(stack,{...q,phrase:'đi tàu'}).matches,[]);
  const manual=createMemoryNote(colour.text)!;
  assert.deepEqual(selectMemoryNotes([manual],900,'vi','Nhịp ba có mấy phách?'),[]);
  assert.deepEqual(selectMemoryNotes([manual],900,'vi','Bìa playlist nên dùng tông màu gì?'),[manual]);
  assert.deepEqual(rankNoteLookup(stack,{phrase:'nhịp ba có mấy phách',continueTask:false}).matches,[]);
  const tone=createMemoryNote('夏には琵琶を聴く')!;
  assert.deepEqual(rankNoteLookup([tone],{phrase:'夏には琵琶を聴く',continueTask:false}).matches,[tone]);
});

test('partition before ranking: private-only, other listener, automatic, imported, expired and unreleased legacy rows cannot affect even nextPage',()=>{
  const written=createMemoryNote('Anh tập jazz',180)!;
  const deny=[requested(9,'người khác',{requestedFor:other}),requested(11,'hết hạn',{expiresAt:201}),
    requested(20,'tự nhận ra',{origin:'automatic'}),requested(21,'nhập từ tệp',{origin:'imported'}),
    requested(22,'ghi chú cũ',{requestedFor:undefined})];
  const rows=[...deny,colour,written];
  const page=(scope:typeof both,partition?:string)=>createNoteRecall(rows,'vi',partition)(overview,scope,[],201)!;
  assert.deepEqual(page(manual,owner),{result:{status:'matched',savedTasteNotes:[written.text]},selected:[written]});
  assert.deepEqual(page({...both,manual:false},owner),{result:{status:'matched',requestedPreferences:[colour.text]},selected:[colour]});
  assert.deepEqual(page({...both,manual:false}),{result:{status:'handled_on_device'},selected:[]});
  assert.deepEqual(page({...manual,manual:false},owner),{result:{status:'handled_on_device'},selected:[]});
  assert.deepEqual(page(both,owner).result,{status:'matched',requestedPreferences:[colour.text],savedTasteNotes:[written.text]});
  assert.deepEqual(createNoteRecall(deny,'vi',owner)(overview,both,[],201)?.result,{status:'empty'});
  assert.deepEqual(createNoteRecall([colour],'vi',owner)(overview,both,[colour])?.result,{status:'covered'});
  assert.deepEqual(createNoteRecall([colour],'vi',owner)({phrase:'đi tàu',continueTask:false},both,[])?.result,{status:'miss'});
});

test('cursor, page and per-collection turn ceilings include the initial prompt, never repeat a row or extend note lifetime',()=>{
  const rows=Array.from({length:20},(_,i)=>requested(i,'x'.repeat(156)+i));
  const read=createNoteRecall(rows,'vi',owner),seen=[rows[0]],before=JSON.stringify(rows);
  const first=read(overview,both,seen)!;seen.push(...first.selected);
  const last=read({...overview,page:2},both,seen)!;seen.push(...last.selected);
  assert.deepEqual(first.result,{status:'matched',requestedPreferences:[rows[19].text,rows[18].text],nextPage:2});
  assert.deepEqual(last.result,{status:'matched',requestedPreferences:[rows[17].text,rows[16].text],limited:true});
  assert.equal(new Set(seen).size,5);
  assert.deepEqual(read(recent,both,seen)?.result,{status:'limited'});
  assert.equal(read({...overview,page:2},both,seen),undefined);
  assert.equal(JSON.stringify(rows),before);
  const fresh=createNoteRecall(rows,'en',owner);
  assert.equal(fresh({...overview,page:2},both,[]),undefined);
  assert(fresh(overview,both,[]));
  assert.equal(fresh({...recent,page:2},both,[]),undefined);
});

async function dialogue(script:(LocalNoteLookup|string)[],responses:NoteLookupResult[]){
  const calls:{tools?:string[];dataCategories:string[];messages:unknown[]}[]=[];
  let reads=0;
  const result=await aiDjAgentFeature.run({message:'Miu nhớ gì về anh?',context:{appLanguage:'vi',sources:['itunes'],allowLocalNoteLookup:true,allowSuggestion:true},history:[]},{
    requestId:'recall-fixture',signal:new AbortController().signal,
    async generate(payload:typeof calls[number]){
      calls.push(JSON.parse(JSON.stringify(payload)));
      const action=script.shift();assert(action);
      return typeof action==='string'?{status:'completed',output:{reply:action}}:
        {status:'tool_calls',calls:[{toolId:T.personalNotes,args:action,callId:'c'+calls.length}]};
    },
    async executeTool(id:string){assert.equal(id,T.personalNotes);++reads;const response=responses.shift();assert(response);return response},
  } as unknown as AiFeatureRuntime);
  assert.equal(script.length,0);
  return {result,calls,reads};
}
const miss={phrase:'nhớ gì',continueTask:false};
test('actual agent loop: first filter misses, premature prose is withheld, a scoped second read and a page answer naturally',async()=>{
  const answer='Anh hay mở cello khi vẽ và thích màu hổ phách.';
  const {result,calls,reads}=await dialogue([miss,'Chưa thấy gì.',overview,{...overview,page:2},answer],
    [{status:'miss'},{status:'matched',requestedPreferences:[instrument.text],nextPage:2},
      {status:'matched',savedTasteNotes:[colour.text]}]);
  assert.equal(reads,3);assert.equal(result.reply,answer);
  assert.deepEqual(result.privateScopes,['memory']);
  for(const c of calls.slice(1,-1))assert.deepEqual(c.tools,[T.personalNotes]);
  assert.equal(calls.at(-1)!.tools,undefined);
  assert(!calls[1].dataCategories.includes('requested_memory'));
  assert(calls[3].dataCategories.includes('requested_memory'));
  assert(calls[4].dataCategories.includes('memory'));
  assert(!JSON.stringify(calls.at(-1)).includes('Chưa thấy gì.'));
  const display=reconcileMemoryReply('Miu đã lưu ghi chú. '+answer,true,{memoryTurn:true,attempted:false,readOnlyRecall:true,standalone:true,hasCard:false});
  assert.equal(display,answer);
});

test('an empty shared notebook, a local-only receipt and a repeated miss stop without invented facts, writes or retry loops',async()=>{
  for(const status of ['handled_on_device','empty'] as const){
    const {calls,result}=await dialogue([overview],[{status}]);
    assert.equal(calls.length,1);
    assert(!result.privateScopes);
    assert(!result.reply.includes('chưa lưu'));
  }
  const repeat=await dialogue([miss,miss,'Anh thích bản Night.'],[{status:'miss'}]);
  assert.equal(repeat.reads,1);assert(!repeat.result.reply.includes('Night'));
  assert.equal(repeat.calls.length,3);assert(!repeat.calls.at(-1)!.tools);
  const repeatedProse=await dialogue([miss,'Không có.','Anh thích bản Night.'],[{status:'miss'}]);
  assert.equal(repeatedProse.reads,1);assert(!repeatedProse.result.reply.includes('Night'));
  assert.equal(repeatedProse.calls.length,3);
});
