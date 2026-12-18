import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AI_DJ_AGENT_TOOLS,aiDjAgentFeature,streamedReplyText,streamedReplyPresentation} from '../../src/services/ai-dj/agent';
import {safeDjVisibleStream} from '../../src/services/ai-dj/musicMemoryIntent';
import {DJ_EXPRESSIONS,DJ_EXPRESSION_INSTRUCTION,splitDjExpressions,expressionAt,djClusters,djRevealPlan} from '../../src/services/ai-dj/djExpression';
import {createDjPerformance,djToolAction,djBeat,djVoice,djArticulation} from '../../src/services/ai-dj/djCompanion';

test('model-directed expressions: no emotion from sentiment, position is in the clean reply',()=>{
  assert.equal(splitDjExpressions('Mình rất vui! 😄 Buồn quá.').cues.length,0);
  for(const expression of DJ_EXPRESSIONS){
    const before='Gợi ý 🎵 ';
    const reply=before+'⟪dj:'+expression+'⟫câu kế';
    const {text,cues}=splitDjExpressions(reply);
    assert.ok(DJ_EXPRESSION_INSTRUCTION.includes(expression));
    assert.equal(text,before+'câu kế');
    assert.equal(expressionAt(cues,before.length),undefined);
    assert.equal(expressionAt(cues,before.length+1),expression);
  }
  const many=splitDjExpressions('⟪dj:happy⟫1'.repeat(100));
  assert.equal(many.cues.length,6);assert.equal(many.text,'1'.repeat(100));
});
test('every prefix of prose, JSON, JSON escapes and fenced JSON hides the controls',()=>{
  const reply='⟪dj:happy⟫**Hát** nhé! ⟪dj:curious⟫Tới đâu rồi?';
  const literal=JSON.stringify({reply,searched:false,toolCallCount:0});
  const encoded=literal.replace(/⟪/g,'\\u27ea').replace(/⟫/g,'\\u27eb');
  const ticks=String.fromCharCode(96).repeat(3);
  for(const wire of [reply,literal,encoded,ticks+'json\n'+encoded+'\n'+ticks]){
    for(let i=1;i<=wire.length;i++){
      const clean=streamedReplyText(wire.slice(0,i));
      assert.ok('**Hát** nhé! Tới đâu rồi?'.startsWith(clean),JSON.stringify({wire,i,clean}));
    }
    assert.deepEqual(streamedReplyPresentation(wire),splitDjExpressions(reply));
  }
});
test('non-command regions do not act. Never relabel tool/thought frames or claims as normal prose',()=>{
  const tick=String.fromCharCode(96);
  for(const [left,right] of [[tick,tick],[tick.repeat(3)+'ts\n','\n'+tick.repeat(3)],['> ','.'],['“','”'],['"','"']]){
    assert.deepEqual(splitDjExpressions(left+'A⟪dj:sad⟫B'+right),{text:left+'AB'+right,cues:[]});
  }
  assert.deepEqual(splitDjExpressions('[A](https://ba⟪dj:sad⟫d.test)'),{text:'[A](https://ba d.test)',cues:[]});
  for(const wire of ['⟪dj:happy⟫data: unsafe','⟪dj:happy⟫{"tool_calls":[]}',
    '⟪dj:sad⟫<think>hidden</think>','{"arguments":{"reply":"⟪dj:happy⟫NO"}}',
    '{"reply":"<th⟪dj:happy⟫ink>hidden</think>"}']){
    assert.equal(streamedReplyText(wire),'');
  }
  assert.equal(safeDjVisibleStream(streamedReplyText('Already sa⟪dj:happy⟫ved it.')),'');
  assert.equal(splitDjExpressions('Ghi ⟪dj:run:tool⟫tiếp.⟪dj:s').text,'Ghi tiếp.');
  assert.equal(splitDjExpressions('⟪d⟪dj:sad⟫j:happy⟫OK').text,'OK');
  assert.equal(splitDjExpressions('Một ⟪mẫu⟫').text,'Một ⟪mẫu⟫');
});
test('Vietnamese, emoji, flags, combining marks, punctuation, bounded duration',()=>{
  const clusters=['H','a\u0302\u0301','t',' ','👩🏽‍🎤',' ','🇻🇳','❤️','\r\n'];
  for(const portable of [true,false])assert.deepEqual(djClusters(clusters.join(''),portable),clusters);
  const plan=djRevealPlan('Hai. Ba');
  assert.ok(plan[4].ms-plan[3].ms>plan[1].ms);
  assert.ok(djRevealPlan('…'.repeat(4000)).at(-1)!.ms<=11500);
});
test('no stale timer after skip, hide, drop or turn change; no second stream for actual SSE',()=>{
  let now=0;
  const tasks:Array<()=>void>=[];
  const player=createDjPerformance(()=>now,f=>{tasks.push(f);return tasks.length as unknown as ReturnType<typeof setTimeout>;},()=>{});
  const {text,cues}=splitDjExpressions('H⟪dj:curious⟫a\u0302\u0301t 👩🏽‍🎤⟪dj:love⟫ nhé');
  player.show(true,true);
  player.finish('a',text,cues,false);assert.equal(player.get()?.shown,1);assert.equal(player.get()?.expression,undefined);
  now=40;tasks.shift()!();
  assert.equal(text.slice(0,player.get()?.shown),'Ha\u0302\u0301');assert.equal(player.get()?.expression,'curious');
  player.skip();assert.equal(player.get()?.expression,'love');assert.equal(player.get()?.shown,undefined);
  player.finish('b','hello',[],true);
  now=40_000;tasks.shift()!();tasks.shift()!();assert.deepEqual(player.get(),{id:'b',expression:undefined});
  player.show(false,true);assert.equal(player.get(),undefined);
  player.finish('c',text,cues,false);assert.equal(player.get(),undefined);
  player.show(true,false);player.finish('d',text,cues,false);assert.equal(player.get()?.shown,undefined);
  player.clear();for(const f of tasks)f();assert.equal(player.get(),undefined);
});
test('each registered tool has a deliberate stage, arbitrary tool names never supply an expression',()=>{
  for(const tool of Object.values(AI_DJ_AGENT_TOOLS))assert.notEqual(djToolAction(tool),'tool',tool);
  assert.equal(djToolAction('⟪dj:sad⟫'),'tool');
});
test('a cue in an argument never reaches a search or a tool replay',async()=>{
  let calls=0,tools=0,second='';
  const runtime={requestId:'miu-test',signal:new AbortController().signal,
    async generate(request:unknown){
      if(++calls===1)return {status:'tool_calls',calls:[{callId:'T',toolId:'dj-search-catalogue',args:{queries:['jazz⟪dj:happy⟫']}}]};
      second=JSON.stringify(request);
      return {status:'completed',output:{reply:'No search.',searched:false,toolCallCount:0}};
    },
    async executeTool(){tools++;},
  };
  await aiDjAgentFeature.run({message:'jazz',history:[],context:{appLanguage:'vi',sources:['itunes']}},
    runtime as unknown as Parameters<typeof aiDjAgentFeature.run>[1]);
  assert.equal(calls,2);assert.equal(tools,0);assert.ok(!second.includes('jazz⟪dj:happy⟫'));
});

test('speech movement follows only new visible letters, never tone, hidden words or a stalled request',()=>{
  const partial=djBeat('Gợi ý',2);
  assert.deepEqual(partial,{at:2,shape:'round'});
  assert.equal(djBeat('Go\u031b\u0323').shape,'round');
  assert.deepEqual(djBeat('Gợ '),partial);
  assert.equal(djBeat('chữ!').shape,'pause');
  assert.equal(djBeat('👩🏽‍🎤').shape,'pause');
  const v=djVoice(undefined,partial,100);
  assert.deepEqual(djArticulation(v,90),{jaw:0,round:0});
  assert.ok(djArticulation(v,190).jaw>.7);
  assert.ok(djArticulation(v,190).round>0);
  const next=djVoice(v,djBeat('Gợi ý'),210);
  assert.equal(next?.start,100);
  assert.ok(djArticulation(next,270).round<0);
  assert.deepEqual(djArticulation(next,480),{jaw:0,round:0});
  assert.deepEqual(djArticulation(next,10000),{jaw:0,round:0});
  const resume=djVoice(next,djBeat('Gợi ý nghe'),10010);
  assert.equal(resume?.start,10010);
  assert.ok(djArticulation(resume,10095).jaw>.7);
  assert.equal(djVoice(resume,djBeat('Gợi ý nghe.'),10110),undefined);
  assert.equal(djVoice(resume,undefined,10110),undefined);
});
test('catalogue, inspection, selection fitting and drafting have separate host-driven gestures',()=>{
  assert.deepEqual(['dj-search-catalogue','dj-inspect-selection','dj-compare-recordings',
    'dj-fit-selection','dj-propose-queue','dj-propose-schedule-edit','dj-suggest-memory'].map(djToolAction),
    ['search','checking','checking','fitting','mix','schedule','note']);
});
