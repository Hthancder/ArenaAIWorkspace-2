import test from 'node:test';
import assert from 'node:assert/strict';
import {captureScheduleReview,sameScheduleReview} from '../../src/services/ai-dj/scheduleEdit';
import {sameRun,runRef,changeScheduleRun} from '../../src/services/ai-dj/scheduleRuns';
import type {MusicSchedule} from '../../src/services/ai-dj/musicSchedule';

const now=Date.parse('2026-12-14T07:00:00+07:00');
const hour=3600000;
const schedule:MusicSchedule={
  id:'fixture',rev:8,anchor:now-2*hour,expires:now+2*24*hour,nextAt:now+hour,
  timing:'interval',interval:60,time:'',date:'2026-12-14',zone:'Asia/Ho_Chi_Minh',goal:'five',
  runs:1,limit:5,paused:false,
  history:[{at:now-hour,checkedAt:now-hour+61000,state:'empty'}],
};

test('a destructive schedule review is immutable and cannot follow an ID into another revision or occurrence',()=>{
  const reviewed=captureScheduleReview(schedule);
  const stored=JSON.parse(JSON.stringify(schedule)) as MusicSchedule;
  assert.ok(sameScheduleReview(stored,reviewed),'unchanged primary row after storage refresh');
  assert.ok(!sameScheduleReview(undefined,reviewed),'deleted row');
  assert.ok(!sameScheduleReview({...stored,id:'other'},reviewed),'other schedule');
  assert.ok(!sameScheduleReview({...stored,rev:9},reviewed),'new schedule revision');
  assert.ok(!sameScheduleReview({...stored,anchor:stored.anchor+hour},reviewed),'same ID, replaced rule');
  assert.ok(!sameScheduleReview({...stored,nextAt:now+2*hour},reviewed),'same ID/revision, edited occurrence');
  assert.ok(!sameScheduleReview({...stored,paused:true},reviewed),'same ID/revision, paused elsewhere');
  stored.history![0].state='source_changed';
  assert.ok(!sameScheduleReview(stored,reviewed),'same ID/revision, result changed during review');
});

test('a matching run key is not authority to delete a newly updated result; fresh confirmation removes only the exact run',()=>{
  const event=schedule.history![0],ref=runRef(schedule,event);
  const updated={...schedule,rev:schedule.rev+1,history:[{...event,state:'source_changed' as const},
    {at:now-20000,checkedAt:now-19000,state:'empty' as const}]};
  assert.ok(sameRun(ref,runRef(updated,updated.history[0])));
  assert.ok(!sameScheduleReview(updated,captureScheduleReview(schedule)));
  const reviewed=captureScheduleReview(updated);
  assert.ok(sameScheduleReview(updated,reviewed));
  const after=changeScheduleRun(updated,ref,'delete',now);
  assert.deepEqual(after.history,updated.history.slice(1));
  assert.equal(after.nextAt,updated.nextAt);
  assert.equal(after.runs,updated.runs);
  assert.ok(!sameScheduleReview(after,reviewed),'idempotent from the old review');
  assert.throws(()=>changeScheduleRun(after,ref,'delete',now));
});
