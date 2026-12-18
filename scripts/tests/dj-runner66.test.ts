// Standalone: node --require ./scripts/tests/personalization-loader.cjs --test scripts/tests/dj-runner66.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchItunesTracks} from '../../src/services/providers/itunesProvider';
import {unqueuedDjEditions,createAiDjConfirmationGate} from '../../src/services/ai-dj/confirmProposal';
import {pendingSearchReceipt,publicTurnReceipt} from '../../src/services/ai-dj/localActivityReceipt';
import {createSession,normalizeSession,aiDjShareableHistory} from '../../src/services/ai-dj/sessions';
import {reviewOnlyProse} from '../../src/services/ai-dj/toolPreview';
import {safeDjVisibleStream,reviewMemoryReply,localMemoryReply} from '../../src/services/ai-dj/musicMemoryIntent';
import {startTool,finishTool,newTurnActivity} from '../../src/components/screens/djTurnActivity';
import {toolProgress,pendingReadCaption} from '../../src/components/screens/djActivityStatus';
import {AI_DJ_AGENT_TOOLS as T,aiDjAgentFeature as agent} from '../../src/services/ai-dj/agent';
import type {Track} from '../../src/types/music';

test('Chat only: one identical catalogue GET on a temporary failure, same signal and exact title',async t=>{
  const signal=new AbortController().signal;
  const attempts:string[]=[];
  let claims=0,emissions=0;
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    attempts.push(url);
    assert.equal(options.signal,signal);
    assert.equal(options.method??'GET','GET');
    return attempts.length===1?new Response('{}',{status:503}):
      Response.json({results:[{trackId:17,trackName:'Ngày mai',artistName:'Sáo',collectionName:'Live'}]});
  });
  const tracks=await searchItunesTracks('Ngày mai',10,'VN',signal,{
    authorize:async()=>{claims++;return true;},
    onRetry:()=>{emissions++;},
  });
  assert.equal(tracks[0].id,'itunes-17');assert.equal(tracks[0].album,'Live');
  assert.equal(attempts.length,2);assert.equal(attempts[1],attempts[0]);
  assert.equal(claims,1);assert.equal(emissions,1);
});
test('A parent abort, server backoff, unavailable authorization or a real empty result cannot cause a second GET',async t=>{
  let reads=0,gate=0,dispatch=0;
  let response:()=>Response;
  t.mock.method(globalThis,'fetch',async ()=>{reads++;return response();});
  for(const phase of ['cancel','stale','explicit','denied','limited','no-guard','expired','no-content','network','empty','twice']){
    reads=gate=dispatch=0;
    const controller=new AbortController();
    response=()=>{
      if(phase==='empty')return Response.json({results:[]});
      if(phase==='network')throw new TypeError('unknown transport');
      if(phase==='no-content')return Response.json({bad:'shape'});
      const status=phase==='denied'?403:phase==='limited'?429:phase==='expired'?504:502;
      return new Response('{}',{status,headers:phase==='explicit'?{'Retry-After':'120'}:{}});
    };
    const read=searchItunesTracks('jazz',8,'VN',controller.signal,phase==='no-guard'?undefined:{
      authorize:async()=>{gate++;if(phase==='expired')controller.abort();return phase!=='stale';},
      onRetry:()=>{dispatch++;},
    });
    if(phase==='cancel')await Promise.resolve().then(()=>controller.abort());
    if(phase==='empty')assert.deepEqual(await read,[]);
    else await assert.rejects(read);
    assert.equal(reads,phase==='twice'?2:1,phase);
    assert.equal(gate,['stale','expired','twice'].includes(phase)?1:0,phase);
    assert.equal(dispatch,phase==='twice'?1:0,phase);
  }
});
const studio:Track={source:'itunes',id:'record-10',title:'Mưa',artist:'An',album:'Studio',durationSec:219,artworkUrl:''};
const live:Track={...studio,id:'record-12',album:'Live'};
test('Exact queue append never substitutes a namesake, repeats a reviewed item or duplicates a moved local file',()=>{
  const copy:Track={...studio,source:'local',id:'lf:old',localIdentity:'file-identity'};
  const others:Track[]=[live,{...studio,source:'innertube'}, {...copy,localIdentity:'file-replaced'}, {...studio,id:'unknown-album',album:undefined}];
  const queue=[studio,copy,studio];
  const reviewed=[...others,{...studio},{...copy,id:'lf:new'},live];
  assert.deepEqual(unqueuedDjEditions(queue,reviewed),others);
  assert.deepEqual(unqueuedDjEditions([...queue,...others],reviewed),[]);
  const gate=createAiDjConfirmationGate();
  const apply=gate.begin(reviewed,'queue')!;
  assert.equal(gate.begin(reviewed,'queue'),undefined);
  apply(true);apply(false);
  assert.equal(gate.begin(reviewed,'queue'),undefined);
  assert.equal(gate.status(reviewed,'queue'),'done');
});
test('Recovery is a source retry, not an extra agent step. A draft proof carries public counts, not executable data.',()=>{
  let log=finishTool(startTool(newTurnActivity(),T.search),T.search,false,{status:'ok',tracks:[live,studio]},true);
  assert.equal(log.total,1);assert.equal(toolProgress(log).unresolved,undefined);
  assert.deepEqual(publicTurnReceipt(log),log);
  assert.equal(log.steps[0].sourceRetry,true);
  log=finishTool(startTool(log,T.propose),T.propose,false,{accepted:true,proposalId:'NOT RETAINED',trackCount:1},true);
  assert.equal(log.steps[1].sourceRetry,undefined);
  assert.equal(pendingSearchReceipt(log),undefined);
  const proof=pendingSearchReceipt(log,true)!;
  assert.deepEqual(proof,log);
  assert.equal(pendingReadCaption(proof,true),'Đã chuẩn bị 1 bài');
  const row={role:'user',delivery:'unconfirmed',text:'night jazz',localActivity:{...proof,toolCalls:[live,studio]}};
  const session=normalizeSession({...createSession(),turns:[row]})!;
  assert.deepEqual(session.turns[0].localActivity,proof);
  assert.doesNotMatch(JSON.stringify(session),/Live|Studio|RET[A-Z]+|record-/);
  assert.deepEqual(aiDjShareableHistory(session.turns,undefined),[]);
  for(const change of [{messageOnly:true},{delivery:undefined},{privateScopes:['library']},{privateRecipient:'x'}]){
    assert.equal(normalizeSession({...createSession(),turns:[{...row,...change}]})!.turns[0]?.localActivity,undefined);
  }
  const [read,offer]=proof.steps;
  for(const changes of [[{tool:T.library},{}],[{count:0},{}],[{}, {count:8}],[{}, {phase:'running'}],[{}, {phase:'failed'}],
    [{outcome:'unavailable'},{}],[{phase:'blocked'},{}],[{outcome:'empty'},{}],[{}, {outcome:'unaccepted'}]]){
    assert.equal(pendingSearchReceipt({total:2,steps:[{...read,...changes[0]},{...offer,...changes[1]}]},true),undefined);
  }
});
test('A completed read cannot mint a fake queue, playlist, playback or schedule write. Preserve other sentences and questions.',()=>{
  const result='Có năm bài, trong đó có Mưa trên hiên.';
  for(const sentence of ['Miu đã thêm 5 bài vào hàng chờ cho anh rồi.','Miu đã đặt lịch phát bài này.','**Đã tạo playlist mới.**',
    'I’ve queued the Live version.','I have scheduled it for tomorrow.','I added this track to your queue.','I started playing Blue.',
    'Đã bắt đầu phát bài yêu thích của anh.']){
    assert.equal(reviewOnlyProse(sentence), '',sentence);
    assert.equal(reviewOnlyProse(sentence+' '+result),result,sentence);
    assert.equal(reviewOnlyProse(result+' '+sentence),result,sentence);
    assert.equal(safeDjVisibleStream(sentence+' '+result),result,sentence);
  }
  for(const sentence of ['Đã tìm thấy 5 bài.', 'Nếu cần, anh hãy thêm bài này vào hàng chờ.',
    'Câu “Miu đã thêm bài vào hàng chờ” chỉ là một ví dụ.','Anh đã thêm bài này vào hàng chờ.',
    'Your queue includes this song.', 'You added this to your playlist.', 'I found five tracks matching that title.',
    'Currently playing: Ngày mai.','Mình đã chuẩn bị bản nháp bên dưới.','Miu chưa đặt lịch.']){
    assert.equal(reviewOnlyProse(sentence),sentence);
    assert.equal(safeDjVisibleStream(sentence),sentence);
  }
  assert.equal(safeDjVisibleStream('Miu đã thêm 5 bài vào hàng'),'');
  assert.equal(safeDjVisibleStream('I just added three'),'');
});
test('The runner keeps verified music text after false music claims, with no further calls or misplaced cues',async()=>{
  const output={reply:'⟪dj:happy⟫Miu đã thêm 5 bài vào hàng chờ cho anh rồi. Có năm bài, trong đó có Mưa trên hiên.',searched:true,toolCallCount:1};
  const script=[{status:'tool_calls',calls:[{callId:'find',toolId:T.search,args:{queries:['night jazz']}}]},
    {status:'completed',output}];
  const calls:string[]=[];
  const reply=await agent.run({message:'Trong night jazz có những bài nào? Chỉ tra cứu thôi.',history:[],context:{
    appLanguage:'vi',sources:['itunes'],allowSuggestion:false
  }},{
    requestId:'search',signal:new AbortController().signal,
    async generate(){return script.shift();},
    async executeTool(id:string){calls.push(id);return {status:'ok',tracks:[{id:'t1'}]};}
  } as any);
  assert.deepEqual(calls,[T.search]);
  assert.equal(reply.reply,'Có năm bài, trong đó có Mưa trên hiên.');
});

test('Only a verified read with useful remaining text can quiet a false note claim, never a rejected save',()=>{
  const context = {memoryTurn:true,attempted:false,standalone:true,hasCard:false,catalogueReadOnly:true};
  const claim = 'Miu đã lưu ghi chú cho anh.';
  const music = 'Có 5 bài, trong đó có Mưa trên hiên.';
  const mixed = claim+' '+music;
  assert.deepEqual(reviewMemoryReply(mixed,true,context),{text:music+'\n\nChưa lưu ghi chú.',quiet:true});
  assert.deepEqual(reviewMemoryReply(music,true,context),{text:music});
  assert.deepEqual(reviewMemoryReply(claim,true,context),{text:localMemoryReply(true,false)});
  assert.deepEqual(reviewMemoryReply(mixed,true,{...context,catalogueReadOnly:false}),
    {text:music+'\n\n'+localMemoryReply(true,false)});
  assert.deepEqual(reviewMemoryReply(mixed,true,{...context,attempted:true,standalone:false,issue:'invalid'}),
    {text:music+'\n\n'+localMemoryReply(true,false,'invalid')});
});

test('A discarded lead-in leaves exact and partial goal counts to the app; useful draft prose still works',async()=>{
  const wrong='Miu đã thêm toàn bộ vào hàng chờ.';
  const useful='Bạn thử ba giai điệu đêm này nhé.';
  for(const [count,prose] of [[3,wrong],[2,wrong],[3,useful],[3,wrong+' '+useful]] as const){
    const tracks=Array.from({length:count},(_,i)=>({id:'t'+(i+1)}));
    const calls:string[]=[];
    let round=0;
    const result=await agent.run({message:'Tìm đúng 3 bài night jazz, mỗi bài một nghệ sĩ.',history:[],context:{
      appLanguage:'vi',sources:['itunes'],allowSuggestion:false
    }},{
      requestId:'preview', signal:new AbortController().signal,
      async generate() {
        if(++round===1)return {status:'tool_calls',calls:[{callId:'find',toolId:T.search,args:{queries:['night jazz']}}]};
        if(round===2)return {status:'tool_calls',calls:[{callId:'preview',toolId:T.propose,args:{trackIds:tracks.map(t=>t.id),note:''}}]};
        return {status:'completed',output:{reply:prose,searched:true,toolCallCount:2}};
      },
      async executeTool(id:string) {
        calls.push(id);
        if(id===T.search)return {status:'ok',tracks};
        assert.equal(id,T.propose);
        return {accepted:true,trackCount:count};
      },
    } as any);
    assert.deepEqual(calls,[T.search,T.propose]);
    assert.equal(result.goalCount,count);
    assert.equal(result.goalStatus,count===3?'ready':'partial');
    assert.ok(!result.reply.includes(wrong));
    if(prose.includes(useful))assert.equal(result.reply,useful);
    else assert.match(result.reply,new RegExp('Đã xác minh '+count+'/3 bài'));
  }
});
