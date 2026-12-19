import test from 'node:test';
import assert from 'node:assert/strict';
import {runDueMusicSchedules,type MusicSchedule} from '../../src/services/ai-dj/musicSchedule';
import {scheduleRunReviewIssue} from '../../src/services/ai-dj/scheduleHistory';
import {runRef,changeScheduleRun} from '../../src/services/ai-dj/scheduleRuns';

const at=Date.parse('2026-12-14T07:00:00+07:00'), hour=3_600_000;
const rule: MusicSchedule={
  id:'exact-dj-rule',rev:1,anchor:at-hour,timing:'interval',date:'2026-12-14',time:'',zone:'Asia/Ho_Chi_Minh',
  interval:60,limit:4,runs:0,expires:at+8*hour,nextAt:at,paused:false,goal:'five',planVersion:2,
};
const build=(list:string[]|undefined)=>runDueMusicSchedules([rule],at,()=>list)[0];

test('follow-up distinguishes a consumed empty result from a paused, unconsumed source',()=>{
  const empty=build([]), changed=build(undefined);
  const emptyRef=runRef(empty,empty.history![0]), changedRef=runRef(changed,changed.history![0]);
  assert.equal(scheduleRunReviewIssue(empty,emptyRef,at),'empty');
  assert.equal(empty.runs,1);
  assert.equal(scheduleRunReviewIssue(changed,changedRef,at),'source_changed');
  assert.equal(changed.runs,0);
  assert.equal(scheduleRunReviewIssue({...changed,paused:false},changedRef,at),undefined);
  assert.equal(scheduleRunReviewIssue({...empty,paused:true},emptyRef,at),undefined);
  assert.equal(scheduleRunReviewIssue(empty,emptyRef,at+hour),undefined);
  assert.equal(scheduleRunReviewIssue({...empty,rev:empty.rev+1,nextAt:at+5*hour},emptyRef,at),'empty');
});

test('an old, archived, imported or conflicting history stamp cannot start editing the current rule',()=>{
  const empty=build([]);
  const ref=runRef(empty,empty.history![0]);
  for(const incorrect of [{...ref,id:'same-title-other-rule'},{...ref,anchor:ref.anchor+1},{...ref,checkedAt:at+1}])
    assert.equal(scheduleRunReviewIssue(empty,incorrect,at),undefined);
  const rows: MusicSchedule[]=[
    {...empty,planVersion:3},{...empty,expires:at},{...empty,nextAt:null},{...empty,runs:empty.limit},
    {...empty,receipt:{...empty.receipt!,at:at+1}},
    {...empty,history:empty.history!.map(event=>({...event,imported:true}))},
    changeScheduleRun(empty,ref,'archive',at),
  ];
  for(const unrelated of rows)assert.equal(scheduleRunReviewIssue(unrelated,ref,at),undefined);
});
