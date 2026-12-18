import {test} from 'node:test';
import assert from 'node:assert/strict';
import {djClockStamp,djClockHeader,djPlayerReading} from '../../src/services/ai-dj/deviceContext';
import {nextMusicOccurrence,type MusicSchedulePlan} from '../../src/services/ai-dj/musicSchedule';
import {prepareAiDjChatContext, fitAiDjProviderRound, type AiDjAgentInputV1} from '../../src/services/ai-dj/agent';
import {DEFAULT_CONTEXT_BUDGET} from '../../src/services/ai-dj/contextPlan';
import {normalizeSession,aiDjShareableHistory,interruptedDjPair} from '../../src/services/ai-dj/sessions';
const at=Date.parse;
const vi='Asia/Ho_Chi_Minh', ny='America/New_York';
const before=at('2026-12-14T16:59:59Z'),after=at('2026-12-14T17:00:02Z');
const input:AiDjAgentInputV1={message:'What time is it?',history:[],context:{sources:[],appLanguage:'en',shareLocalTime:true}};
const old=process.env.TZ;
function zone(name:string,f:()=>void){
  try{process.env.TZ=name;f();}finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old;}
}
test('Vietnamese midnight, UTC and device zone are distinct, including long turns',()=>zone(vi,()=>{
  assert.match(djClockStamp(before,true)!,/^2026-12-14T23:59:59\+07:00 Mon \[Asia\/(?:Saigon|Ho_Chi_Minh)\]$/);
  assert.equal(djClockStamp(after,true,false),'2026-12-15T00:00:02+07:00 Tue');
  assert.equal(djClockStamp(after,false),'2026-12-14T17:00:02Z Mon');
  assert.equal(djClockStamp(NaN,true),undefined);
  assert.match(djClockHeader(true,before,after),/Request date: 2026-12-14/);
  assert.doesNotMatch(djClockHeader(false,before,after),/Asia|07:00|Request date/);
  const real=Date.now;
  try{
    Date.now=()=>before;
    const plan=prepareAiDjChatContext(input);
    assert.match(String(plan.messages[0].content),/23:59:59/);
    Date.now=()=>after;
    const messages=fitAiDjProviderRound(plan,[],DEFAULT_CONTEXT_BUDGET,0).messages;
    assert.match(String(messages[0].content),/00:00:02/);
    assert.doesNotMatch(JSON.stringify(messages),/23:59:59/);
    assert.match(String(plan.messages[0].content),/23:59:59/); // no mutation
    for(const options of [{messageOnly:true as const},{publicRevision:true as const},{scheduleEditMode:'selected' as const}]){
      const isolated=prepareAiDjChatContext({...input,context:{...input.context,...options}});
      assert.doesNotMatch(JSON.stringify(isolated.messages),/Asia|07:00|00:00:02|time now:|Current UTC/);
    }
  }finally{Date.now=real;}
}));
test('DST gaps, folds and fractional offsets agree with upcoming local schedule occurrence',()=>{
  zone(ny,()=>{
    const plan:MusicSchedulePlan={timing:'daily',time:'02:30',date:'2026-03-07',zone:ny,interval:60,goal:15,limit:5};
    const due=nextMusicOccurrence(plan,0,at('2026-03-07T07:30:00Z'))!;
    assert.equal(djClockStamp(due,true,false),'2026-03-09T02:30:00-04:00 Mon');
    assert.match(djClockStamp(at('2026-11-01T05:30:00Z'),true)!,/01:30:00-04:00/);
    assert.match(djClockStamp(at('2026-11-01T06:30:00Z'),true)!,/01:30:00-05:00/);
  });
  zone('Asia/Kathmandu',()=>assert.match(djClockStamp(after,true)!,/\+05:45/));
  zone(vi,()=>assert.equal(djClockStamp(nextMusicOccurrence(
    {timing:'daily',time:'00:00',date:'2026-12-14',zone:vi,interval:60,goal:15,limit:5},0,before)!,true,false),
    '2026-12-15T00:00:00+07:00 Tue'));
});
test('ambient local context never crosses a grant or a recipient; bad metadata fails closed',()=>{
  const recipient='https://dj.invalid/v1',item={role:'assistant' as const,scopeVersion:1 as const,text:'Local time',clockRecipient:recipient};
  const session=normalizeSession({id:'clock',createdAt:before,updatedAt:after,title:'Test',turns:[item]})!;
  assert.equal(aiDjShareableHistory(session.turns,recipient,undefined,true).length,1);
  assert.equal(aiDjShareableHistory(session.turns,recipient).length,0);
  assert.equal(aiDjShareableHistory(session.turns,'https://other.invalid/v1',undefined,true).length,0);
  const malformed=normalizeSession({...session,turns:[{...item,clockRecipient:42}]})!;
  assert.equal(aiDjShareableHistory(malformed.turns,recipient,undefined,true).length,0);
  assert.equal(interruptedDjPair([{role:'user',text:'q'},{...item,interrupted:true,interruptedRecipient:'r'}],'r'),undefined);
});
test('no pretend clock in live radio, buffering, unknown length or invalid elapsed state',()=>{
  const source={isPlaying:false,isBuffering:false,positionSec:91.8,durationSec:192.2,trackDurationSec:193};
  assert.deepEqual(djPlayerReading(source),{state:'paused',positionSec:91,durationSec:192});
  assert.deepEqual(djPlayerReading({...source,isBuffering:true}),{state:'buffering'});
  assert.deepEqual(djPlayerReading({...source,isPlaying:true,isLive:true}),{state:'playing'});
  assert.deepEqual(djPlayerReading({...source,durationSec:180,trackDurationSec:0,positionSec:NaN}),{state:'paused'});
  assert.deepEqual(djPlayerReading({...source,positionSec:999}),{state:'paused',durationSec:192});
});
