import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {nextOrderArgs,nextOrderResult,createNextRead,eligibleNext,sameWindow,validNextChoices,type NextWindow} from '../../src/services/ai-dj/nextPlan';
import {promoteUpcoming,rankUpcoming} from '../../src/services/playback/promoteUpcoming';
import {aiDjQueueGoal} from '../../src/services/ai-dj/queueGoal';
import {aiDjShareableHistory,normalizeSession,createSession} from '../../src/services/ai-dj/sessions';
import {readLocalAction,localActionLabel} from '../../src/services/ai-dj/localAction';
import {aiDjAgentFeature,djProposeArgsSchema} from '../../src/services/ai-dj/agent';
import {aiDjQueryFromRequest} from '../../src/services/ai-dj/savedCollection';

const track=(id:string,album=''):Track=>({id,artist:'A',title:'Cùng tên',album,source:'itunes',durationSec:135,artworkUrl:''});
const queue=[track('past'),track('current'),track('duet','Studio'),track('hidden'),track('space'),track('duet','Live'),track('duet','Live')];
const w:NextWindow={queue,index:1,epoch:0,ordered:true,token:7};
const visible=(t:Track)=>t.id!=='hidden';
test('The same title/id can name different editions and repeated occurrences. Exact requested rank wins; other plays survive.',()=>{
  const list=createNextRead(),rows=eligibleNext(w,visible);
  assert.deepEqual(rows.map(r=>r.index),[2,4,5,6]);
  assert.equal(list.prepare(w,[3,1],'owner',visible).status,'not_seen');
  list.remember(w,rows);
  const preview=list.prepare(w,[3,1],'owner',visible);
  assert.equal(preview.status,'preview');
  assert.ok(preview.plan);
  assert.deepEqual(preview.plan.after.map(t=>queue.indexOf(t)),[0,1,5,2,3,4,6]);
  assert.ok(validNextChoices(preview.plan,visible));
  assert.ok(!validNextChoices(preview.plan,()=>true));
  assert.equal(preview.plan.after.at(-1),queue[6]);
  assert.equal(list.prepare(w,[1],'owner',visible).status,'unchanged');
  assert.equal(list.prepare(w,[1,1],'owner',visible).status,'not_seen');
  assert.equal(list.prepare(w,[5],'owner',visible).status,'not_seen');
  assert.equal(list.prepare(w,[1,3],'owner',()=>true).status,'stale');
  assert.equal(rankUpcoming(queue,1,[1,3]),queue);
  assert.deepEqual(promoteUpcoming(queue,1,[5,2]).map(t=>queue.indexOf(t)),[0,1,2,5,3,4,6]);
});
test('A slot not returned in a find response is not a grant. Cursor, epoch, mode, token and list replacement revoke access.',()=>{
  const list=createNextRead();
  list.remember(w,[{position:3,index:5}]);
  assert.equal(list.prepare(w,[1],'p',visible).status,'not_seen');
  assert.equal(list.prepare(w,[3],'p',visible).status,'preview');
  for(const update of [{index:0},{token:8},{epoch:1},{ordered:false},{queue:[...queue]}]){
    const newer={...w,...update};
    assert.ok(!sameWindow(newer,w));
    assert.equal(list.prepare(newer,[3],'p',visible).status,'stale');
  }
  const variable={...w,ordered:false},list2=createNextRead();
  list2.remember(variable,eligibleNext(variable,visible));
  assert.equal(list2.prepare(variable,[3],'p',visible).status,'variable');
  list.remember({...w,queue:[...w.queue]},[{position:3,index:5}]);
  assert.ok(!list.current(w,visible));
});
test('No model-supplied queue ID, implicit rank, duplicates, fractional slots or unsupported result shapes',()=>{
  for(const positions of [[],[0],[-1],['position-2'],[1,1],[1.1],[4097],Array(1),[1,2,3,4,5,6,7,8,9]])
    assert.ok(!nextOrderArgs.parse({positions}).ok);
  assert.ok(!nextOrderArgs.parse({positions:[1],trackId:'userID'}).ok);
  assert.ok(nextOrderArgs.parse({positions:[4096,1]}).ok);
  for(const value of [{status:'saved'},{status:['preview']},{status:'preview',queue},{status:'applied'}])
    assert.ok(!nextOrderResult.parse(value).ok);
  assert.ok(nextOrderResult.parse({status:'unchanged'}).ok);
});
test('Recognizing an existing queue does not force a catalogue draft or guess extra songs',()=>{
  for(const text of ['Đưa 2 bài cuối trong hàng chờ lên trước', 'Trong hàng chờ, đưa bài thứ 3 rồi bài thứ 1 lên phát tiếp theo đúng thứ tự đó.',
    'Đổi chỗ bài thứ 3 và bài thứ 1 trong hàng chờ', 'Move the next 2 tracks in my queue up next', 'Reorder my queue.'])
    assert.equal(aiDjQueueGoal(text),undefined,text);
  assert.equal(aiDjQueueGoal('Check my queue then prepare 5 jazz songs')?.target,5);
  assert.equal(aiDjQueueGoal('Queue five songs')?.target,5);
  assert.equal(aiDjQueueGoal('Tạo 5 bài jazz cho hàng chờ')?.target,5);
});
test('Cold receipt is inert and private; imported, forged and executable copies fail closed',()=>{
  const base=createSession(10);
  for(const state of ['pending','applied','reversing','undone'] as const){
    const localAction={kind:'order' as const,count:2,state};
    const e={role:'assistant',scopeVersion:1,text:'Preview',localAction,nextPlan:{queue}};
    const s=normalizeSession({...base,turns:[e]})!;
    assert.deepEqual(s.turns[0].localAction,localAction);
    assert.ok(!JSON.stringify(s).includes('duet'));
    assert.deepEqual(aiDjShareableHistory(s.turns,undefined),[{role:'assistant',content:'Preview'}]);
    assert.equal(normalizeSession({...base,turns:[{...e,fromFile:true,messageOnly:true}]})!.turns.length,0);
    assert.ok(!readLocalAction({...localAction,count:9}));
    assert.ok(!readLocalAction({...localAction,queue}));
    assert.ok(!readLocalAction({...localAction,run:true}));
    assert.equal(localActionLabel(localAction,true).includes('Đã xếp lại'),state==='applied');
  }
});
test('Playlist destination is an optional literal hint. Legacy arguments work, guessing a private collection does not.',()=>{
  assert.ok(djProposeArgsSchema.parse({trackIds:['t1']}).ok);
  assert.ok(!djProposeArgsSchema.parse({trackIds:['t1'],playlistId:'secret'}).ok);
  assert.ok(!djProposeArgsSchema.parse({trackIds:['t1'],playlistName:'A\nB'}).ok);
  assert.equal(aiDjQueryFromRequest('giac mo','Thêm vào playlist Giấc  Mơ nhé'),'Giấc  Mơ');
  assert.equal(aiDjQueryFromRequest('Riêng tư','Thêm bài vào playlist của anh'),undefined);
});
test('No accidental catalogue query using a literal destination across spelling, quotes, whitespace and multiple lists',async()=>{
  const messages=[
    ['Tìm jazz để thêm vào playlist Đường  về','duong ve'],
    ["Add some jazz to playlist “Miu's  Favorites”","miu's favorites"],
    ['Thêm jazz vào playlist “Mơ”, rồi vào playlist “Lối cũ”','loi cu'],
  ];
  for(const [message,query] of messages){
    let n=0,hits=0,denied=0;
    await aiDjAgentFeature.run({message,history:[],context:{appLanguage:'vi',sources:['itunes']}},{
      signal:new AbortController().signal,deadlineAt:Date.now()+30000,requestId:'test',
      generate:async()=>++n===1?{status:'tool_calls',calls:[{toolId:'dj-search-catalogue',callId:'probe',args:{queries:[query]}}]}:
        {status:'completed',output:{reply:'No matches.',searched:false,toolCallCount:0}},
      executeTool:async()=>{hits++;return {tracks:[]};},reportBlockedTool:()=>{denied++;},
    } as any);
    assert.equal(hits,0,query);
    assert.equal(denied,1,query);
  }
});
