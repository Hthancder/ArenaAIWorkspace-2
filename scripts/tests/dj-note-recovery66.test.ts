// node -r ./scripts/tests/personalization-loader.cjs --test scripts/tests/dj-note-recovery66.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aiDjAgentFeature, AI_DJ_AGENT_TOOLS as T} from '../../src/services/ai-dj/agent';
import {groundedLookup, type LocalNoteLookup} from '../../src/services/ai-dj/localNoteLookup';
import {createNoteRecall, rankNoteLookup, recalledCorrectionTarget, resolveNoteLookup, type NoteReadReceipt} from '../../src/services/ai-dj/noteRecall';
import {normalizeMemoryNote, type AiDjMemoryNote} from '../../src/services/ai-dj/memoryNotes';
import {hasDistinctSaveEvidence, resolveMemoryDecision} from '../../src/services/ai-dj/memoryDecision';
import type {AiFeatureRuntime} from '../../src/services/ai/contracts/types';

const owner='a'.repeat(64), scope={requested:true,manual:false};
const fact=(n:number,text:string,attrs:Partial<AiDjMemoryNote>={})=>normalizeMemoryNote({
  id:'nauto-'+n,text,createdAt:n,usedCount:0,topic:'personal_preference',
  autoLocalOnly:true,origin:'requested',requestedFor:owner,...attrs,
})!;
const colour=fact(1,'Anh thích màu hổ phách');
const draw=fact(2,'Anh nghe cello khi vẽ',{topic:'listening_context'});
const bike=fact(3,'Anh đạp xe sau giờ học');
const rows=[bike,draw,colour];
const overview={view:'overview',continueTask:false} as const;
const next={page:2,continueTask:false} as const;
const miss={phrase:'nhớ gì',continueTask:false};
const other={...miss,phrase:'Miu nhớ'};

test('Continuation binds only the last issued page, its filters and the same granted collections',()=>{
  const cursor={...overview,...next};
  assert.deepEqual(resolveNoteLookup(next,cursor),cursor);
  assert.deepEqual(resolveNoteLookup(cursor,cursor),cursor);
  assert(!resolveNoteLookup(next));
  for(const args of [{...next,page:1},{...next,page:3},{...next,view:'recent'},
    {...next,continueTask:true},{...next,requestedFor:owner},{...next,topic:'personal_preference'}])
    assert(!resolveNoteLookup(args,cursor));
  const read=createNoteRecall(rows,'vi',owner);
  const page=read(overview,scope,[])!;
  assert.deepEqual(page.selected,[bike,draw]);
  assert(!read(cursor,{...scope,manual:true},page.selected));
  assert.deepEqual(read(cursor,scope,page.selected)?.selected,[colour]);
});

test('Only model-requested subjects expand across languages, after partitioning; explicit contrary tones do not merge',()=>{
  const privateRows=[fact(8,'Anh nghe piano khi vẽ',{origin:'automatic'}),
    fact(7,'Anh nghe guitar khi vẽ',{requestedFor:'b'.repeat(64)}),
    fact(6,'Anh nghe jazz khi vẽ',{origin:'imported'}),fact(5,'Anh nghe pop khi vẽ',{expiresAt:1})];
  const read=createNoteRecall([...privateRows,...rows],'vi',owner);
  const ask=(phrase:string)=>({...miss,phrase});
  assert.deepEqual(read(ask('draw'),scope,[])?.result,{status:'nearby',requestedPreferences:[draw.text]});
  assert.deepEqual(read(ask('cycling'),scope,[draw])?.result,{status:'nearby',requestedPreferences:[bike.text]});
  assert.deepEqual(read(ask('reading'),scope,[draw,bike])?.result,{status:'miss'});
  assert(!groundedLookup('Miu nhớ gì về anh?',ask('vẽ')));
  assert(groundedLookup('Khi vẽ tranh',ask('ve tranh')));
  assert.deepEqual(rankNoteLookup([draw],ask('về')).matches,[]);
  assert.deepEqual(rankNoteLookup([fact(4,'Mình thích cà')],ask('cá')).matches,[]);
});

test('A distinct literal directive + whole first-person fact + separate task is accepted, never clipped or inferred',()=>{
  const quote='anh thích màu xanh da trời', requestEvidence='Nhớ ghi chú';
  const command={action:'save_requested', quote,requestEvidence,category:'personal_preference',continueTask:true} as const;
  const start=requestEvidence+': '+quote+'. ';
  for(const tail of ['Rồi giải thích nhịp 3/4 cho anh.', 'Rồi tìm nhạc không lời.', 'Em biết nhịp 3/4 không?']){
    const valid=resolveMemoryDecision(start+tail,command);
    assert.deepEqual(valid,command);
    assert.ok(hasDistinctSaveEvidence(start+tail,valid!));
  }
  for(const source of [
    'Đừng '+start+'Rồi chọn nhạc.', 'Nếu được '+start+'Rồi chọn nhạc.',
    'Ví dụ: '+start+'Rồi chọn nhạc.', '“'+start+'” Rồi chọn nhạc.',
    'Lan bảo '+start+'Rồi chọn nhạc.', start+'Rồi đừng ghi nhớ.',
    start+'Nhưng chỉ hôm nay thôi.', start+'Giả sử có thật?',
    'Nhớ ghi chú: anh không thích màu xanh da trời. Rồi chọn nhạc.',
    'Nhớ ghi chú: anh thích màu xanh da trời lúc vẽ. Rồi chọn nhạc.',
    'Nhớ ghi chú: “'+quote+'”. Rồi chọn nhạc.',
  ])assert.equal(resolveMemoryDecision(source,command),undefined,source);
  for(const [directive,detail] of [['Lan nói',quote],['Nếu được nhớ',quote],['Ví dụ',quote],
    [requestEvidence,'Lan thích màu xanh da trời'],[requestEvidence,'anh thích màu xanh hôm nay']]){
    const text=directive+': '+detail+'. Rồi chọn nhạc.';
    assert.equal(resolveMemoryDecision(text,{...command,requestEvidence:directive,quote:detail}),undefined,text);
  }
  assert.equal(resolveMemoryDecision(start+'Rồi chọn nhạc.',{...command,continueTask:false}),undefined);
  assert.equal(resolveMemoryDecision(start+'Rồi chọn nhạc.',{...command,replaces:'x'}),undefined);
});

test('Only an exact, current, single issued subject can bind a late correction; no further grant or disclosure',()=>{
  const query={phrase:'khi vẽ',topic:'listening_context',continueTask:true} as const;
  const proof:NoteReadReceipt={query,...createNoteRecall(rows,'vi',owner)(query,scope,[])!};
  const decision={action:'save_requested',category:query.topic,quote:'anh nghe piano khi vẽ',
    requestEvidence:'Sửa ghi chú khi vẽ',replaces:draw.text,continueTask:false} as const;
  const text=decision.requestEvidence+': '+decision.quote+'.';
  const link=(r=proof,current=rows)=>recalledCorrectionTarget(r,decision,owner,current,text);
  assert.equal(link(),draw);
  assert.equal(link(proof,rows.map(n=>({...n}))),undefined);
  assert.equal(link(proof,rows.filter(n=>n!==draw)),undefined);
  assert.equal(recalledCorrectionTarget(proof,decision,'b'.repeat(64),rows,text),undefined);
  for(const observation of ['Anh hay nghe sáo khi vẽ','I listen to a flute while drawing']){
    assert.equal(link(proof,[...rows,fact(8,observation)]),undefined);
    for(const attrs of [{origin:'automatic'} as const,{origin:'imported'} as const,
      {requestedFor:'b'.repeat(64)},{expiresAt:1}]){
      assert.equal(link(proof,[...rows,fact(8,observation,attrs)]),draw);
    }
  }
  for(const q of [{...query,page:2 as const},{...query,topic:undefined},{...query,phrase:'khi'},
    {...query,continueTask:false},{...overview,continueTask:true}])
    assert.equal(link({...proof,query:q}),undefined);
  for(const result of [{...proof.result,limited:true as const},{...proof.result,nextPage:2 as const},
    {...proof.result,status:'nearby' as const},{...proof.result,requestedPreferences:[colour.text]}])
    assert.equal(link({...proof,result}),undefined);
  for(const requestEvidence of ['Nhớ ghi chú khi vẽ','Đừng sửa ghi chú khi vẽ',
    'Lan bảo sửa ghi chú khi vẽ','Giả sử sửa ghi chú khi vẽ','Sửa ghi chú về màu sắc']){
    assert.equal(recalledCorrectionTarget(proof,{...decision,requestEvidence},owner,rows,
      requestEvidence+': '+decision.quote+'.'),undefined);
  }
  for(const quote of ['anh nghe nhạc lúc chạy','anh ấy nghe nhạc khi vẽ','anh nghe nhạc nếu có hứng khi vẽ',
    'anh thích piano khi vẽ hôm nay','Lan nghe nhạc khi vẽ','“anh thích nghe nhạc khi vẽ”']){
    assert.equal(recalledCorrectionTarget(proof,{...decision,quote},owner,rows,
      decision.requestEvidence+': '+quote+'.'),undefined);
  }
});

async function run(script:(LocalNoteLookup|string)[],max=7){
  const reads:LocalNoteLookup[]=[],seen:AiDjMemoryNote[]=[];
  const lookup=createNoteRecall(rows,'vi',owner);
  const posts:{tools?:string[],messages:unknown[]}[]=[];
  const result=await aiDjAgentFeature.run({
    message:'Miu nhớ gì về anh?',history:[],
    context:{appLanguage:'vi',sources:['itunes'],allowLocalNoteLookup:true,allowSuggestion:true},
  },{
    requestId:'memory-66',signal:new AbortController().signal,
    remainingGeneration(){return {calls:max-posts.length,inputBytes:100000,outputBytes:5000};},
    async generate(payload:typeof posts[number]){
      posts.push(JSON.parse(JSON.stringify(payload)));
      const action=script.shift();assert.ok(action);
      if(typeof action==='string')return {status:'completed',output:{reply:action}};
      assert(payload.tools?.includes(T.personalNotes));
      return {status:'tool_calls',calls:[{callId:'c'+posts.length,toolId:T.personalNotes,args:action}]};
    },
    async executeTool(id:string,args:LocalNoteLookup){
      assert.equal(id,T.personalNotes);
      reads.push(args);
      const page=lookup(args,scope,seen);assert.ok(page);
      seen.push(...page.selected);
      return page.result;
    },
  } as unknown as AiFeatureRuntime);
  assert.equal(script.length,0);
  assert(posts.length<=max);
  return {reads,posts,seen,result};
}

test('Repairs one wrong cursor before dispatch. Only the two valid pages count and no extra capability appears',async()=>{
  const answer='Anh hay mở cello khi vẽ và thích màu hổ phách.';
  const {posts,reads,seen,result}=await run([overview,{...overview,page:3},next,answer]);
  assert.deepEqual(reads,[overview,{...overview,page:2}]);
  assert.deepEqual(seen,rows);
  assert.equal(result.reply,answer);
  assert.deepEqual(posts[2].tools,[T.personalNotes]);
  assert.equal(posts[3].tools,undefined);
  assert(!JSON.stringify(posts).includes(owner));
});

test('Two distinct failed searches permit one final scoped attempt, not repeated prose, silent disclosure or a fourth read',async()=>{
  const wrong='Em không nhớ gì.', answer='Anh nghe cello khi vẽ.';
  const script=[miss,wrong,other,wrong];
  const {reads,posts,seen,result}=await run([...script,overview,answer]);
  assert.deepEqual(reads,[miss,other,overview]);
  assert.deepEqual(seen,[bike,draw]);
  assert.equal(result.reply,answer);
  for(const p of posts.slice(1,-1)){
    assert.deepEqual(p.tools,[T.personalNotes]);
    assert(!JSON.stringify(p).includes(wrong));
    assert(rows.every(n=>!JSON.stringify(p).includes(n.text)));
  }
  assert.equal(posts.at(-1)?.tools,undefined);
  assert(!JSON.stringify(posts).includes(colour.text));
  const bounded=await run([...script],4);
  assert.equal(bounded.reads.length,2);
  assert.deepEqual(bounded.seen,[]);
  assert.notEqual(bounded.result.reply,wrong);
});
