import { strict as assert } from 'node:assert';
import { scheduleHistoryHits, scheduleHistoryRequest, SCHEDULE_HISTORY_LIMIT } from '../../src/services/ai-dj/scheduleHistory';
import { changeMusicTiming, musicTimingIssue, nextMusicOccurrence, newMusicPlan, musicCalendarDate, requestedDraftGoal, runDueMusicSchedules, validMusicPlan, withinMusicSchedule, musicScheduleRequest,
  scheduleReminderEntries, claimReadyAlerts, scheduleReadyAlert, recoverMissedSchedule, recoverableMissedAt, type MusicSchedulePlan, type MusicSchedule } from '../../src/services/ai-dj/musicSchedule';

const at = (text:string) => Date.parse(text);
const plan: MusicSchedulePlan = { timing:'daily', time:'02:30', date:'2026-03-07',
  zone:'America/New_York', interval:60, goal:15, limit:5 };
assert(validMusicPlan(plan));
assert(!validMusicPlan({...plan,date:'2026-02-30'}));
assert(validMusicPlan({...plan,timing:'interval',time:''}));
assert.equal(nextMusicOccurrence(plan,0,at('2026-03-07T07:30:00Z')),at('2026-03-09T06:30:00Z'));
const autumn = {...plan,time:'01:30',date:'2026-11-01'};
assert.equal(nextMusicOccurrence(autumn,0,at('2026-11-01T00:00:00Z')),at('2026-11-01T05:30:00Z'));
assert.equal(nextMusicOccurrence(autumn,0,at('2026-11-01T05:30:00Z')),at('2026-11-02T06:30:00Z'));
const one = {...plan,timing:'once' as const};
assert.equal(nextMusicOccurrence(one,0,at('2026-03-07T07:30:00Z')),null);
const weekly = {...plan,timing:'weekly' as const};
assert.equal(nextMusicOccurrence(weekly,0,at('2026-03-07T07:30:00Z')),at('2026-03-14T06:30:00Z'));
const weekdays = {...weekly, weekdays:[1,3], endDate:'2026-03-11'};
assert(validMusicPlan(weekdays));
assert(!validMusicPlan({...weekdays, weekdays:[1,1]}));
assert(!validMusicPlan({...weekdays, endDate:'2026-02-30'}));
assert.equal(nextMusicOccurrence(weekdays,0,at('2026-03-07T07:30:00Z')),at('2026-03-09T06:30:00Z'));
assert.equal(nextMusicOccurrence(weekdays,0,at('2026-03-09T06:30:00Z')),at('2026-03-11T06:30:00Z'));
assert(withinMusicSchedule(weekdays,Infinity,at('2026-03-12T03:59:59Z')));
assert(!withinMusicSchedule(weekdays,Infinity,at('2026-03-12T04:00:00Z')));
const anchor = at('2026-12-11T00:00:00Z');
assert.equal(changeMusicTiming({...weekly,weekdays:[]},'once',anchor).weekdays,undefined);
assert(validMusicPlan(changeMusicTiming({...weekly,weekdays:[]},'daily',anchor)));
assert(!validMusicPlan(changeMusicTiming({...weekly,weekdays:[]},'weekly',anchor)));
for (const interval of [NaN,0,14,1441]) {
  const editing = {...plan,timing:'interval' as const,interval};
  assert(!validMusicPlan(changeMusicTiming(editing,'interval',anchor)));
  assert(validMusicPlan(changeMusicTiming(editing,'once',anchor)));
}
assert.equal(changeMusicTiming({...plan,date:'2026-02-31'},'interval',anchor).date,'2026-12-10');
assert.equal(changeMusicTiming({...plan,interval:45},'interval',anchor).interval,45);
const halfTyped=changeMusicTiming({...plan,date:'20',zone:'Asia/'},'interval',anchor);
assert.equal(musicTimingIssue(halfTyped),'zone');
assert(validMusicPlan({...halfTyped,zone:'Asia/Ho_Chi_Minh'}));
assert.equal(musicTimingIssue({...weekly,weekdays:[]}), 'weekdays');
assert.equal(musicTimingIssue({...plan,limit:NaN}), 'limit');
assert.equal(musicTimingIssue({...plan,endDate:'2026-01-01'}), 'end');
const row: MusicSchedule = {...plan, id:'schedule', rev:1, timing:'interval', anchor,
  nextAt:anchor+3600000, expires:anchor+86400000, runs:0, paused:false};
const delayed = anchor+3*3600000+120000;
let builds = 0;
const done = runDueMusicSchedules([row],delayed,()=>{builds++;return ['song'];});
assert.equal(builds,1);
assert.equal(done[0].receipt?.at,anchor+3*3600000);
assert.deepEqual(done[0].history?.map(({plan,...event})=>event),[
  {at:anchor+3600000,checkedAt:delayed,state:'missed'},
  {at:anchor+2*3600000,checkedAt:delayed,state:'missed'},
  {at:anchor+3*3600000,checkedAt:delayed,state:'ready'},
]);
assert.equal(done[0].nextAt,anchor+4*3600000);
assert.equal(runDueMusicSchedules(done,delayed,()=>{throw new Error('Duplicate run');}),done);
assert.equal(runDueMusicSchedules([{...row,limit:1}],delayed,()=>[])[0].nextAt,null);
const late=anchor+5550000;
const missed=runDueMusicSchedules([row],late,()=>[])[0];
assert.equal(missed.receipt?.state,'missed');
const recovered=recoverMissedSchedule(missed,late,['track'])!;
assert.equal(recovered.receipt?.recoveredFrom,row.nextAt);
assert.equal(recovered.receipt?.at,late);
assert.equal(recovered.nextAt,missed.nextAt);
assert.equal(recovered.runs,missed.runs);
assert.deepEqual(recovered.history?.[0],missed.history?.[0]);
assert.equal(recovered.history?.[1].recoveredFrom,row.nextAt);
assert.equal(recoverMissedSchedule(recovered,late+1,['track']),undefined);
assert.equal(recoverMissedSchedule(missed,late,[]),undefined);
assert.equal(recoverableMissedAt({...missed,paused:true},late),undefined);
assert.equal(recoverableMissedAt(missed,missed.nextAt!),undefined);
assert.equal(recoverableMissedAt({...missed,nextAt:null},missed.receipt!.at+86400000),undefined);
assert.equal(runDueMusicSchedules([{...row,paused:true}],delayed,()=>[])[0].runs,0);
assert.equal(newMusicPlan(anchor,'Lên lịch soạn 15 phút nhạc mỗi ngày 18:30').goal,15);
assert(musicScheduleRequest('Hẹn soạn nhạc mỗi 2 giờ'));
assert(musicScheduleRequest('18:30 mỗi tuần soạn nhạc'));
assert.equal(newMusicPlan(anchor,'Hẹn soạn nhạc mỗi 2 giờ').interval,120);
assert.equal(newMusicPlan(anchor,'Schedule a draft every 20 minutes').timing,'interval');
assert.equal(newMusicPlan(anchor,'18:30 mỗi tuần soạn nhạc').timing,'weekly');
assert(!validMusicPlan(newMusicPlan(anchor,'Hẹn soạn nhạc mỗi 2 phút')));
const zonePlan = {...row, zone:'Asia/Ho_Chi_Minh', endDate:'2026-12-11', interval:60,
  nextAt:at('2026-12-11T16:00:00Z'), expires:anchor+2*86400000};
const end = runDueMusicSchedules([zonePlan],zonePlan.nextAt,()=>['song']);
assert.equal(end[0].nextAt,null);
assert.equal(end[0].receipt?.state,'ready');
const pruned = runDueMusicSchedules(end,zonePlan.nextAt+86400000,()=>{throw new Error('Retention is not a run');});
assert.deepEqual(pruned[0].receipt?.trackIds,[]);
assert.equal(pruned[0].history?.length,1);
assert.equal(runDueMusicSchedules(pruned,zonePlan.nextAt+31*86400000,()=>[])[0].history?.length,0);
const missingSource = runDueMusicSchedules([{...row,source:{playlistId:'gone',updatedAt:1}}],delayed,()=>undefined)[0];
assert.equal(missingSource.paused,true);
assert.equal(missingSource.runs,0);
assert.equal(missingSource.receipt?.state,'source_changed');
assert.deepEqual(scheduleHistoryRequest('Lịch DJ hôm qua đã soạn gì?'),
  {range:'yesterday',state:'ready',timing:undefined,date:undefined});
assert.equal(scheduleHistoryRequest('Xem lịch sử chạy hằng tuần 2026-12-11')?.timing,'weekly');
assert.equal(scheduleHistoryRequest('Lên lịch DJ soạn 15 phút mỗi ngày'),undefined);
assert.equal(scheduleHistoryRequest('Xem lịch sử nghe nhạc'),undefined);
const checkedAt = new Date(2026,11,11,12).getTime();
const historyRows = Array.from({length:10},(_,i)=>({...row,id:'history-'+i,
  history:[{at:checkedAt-(i+1)*60_000,checkedAt,state:'ready' as const}]}));
assert.equal(scheduleHistoryHits(historyRows,{range:'today'},checkedAt).length,SCHEDULE_HISTORY_LIMIT);
assert.equal(scheduleHistoryHits(historyRows,{range:'yesterday'},checkedAt).length,0);
assert.equal(scheduleHistoryHits(historyRows,{range:'month',state:'missed'},checkedAt).length,0);
assert.equal(scheduleHistoryHits(historyRows,{range:'week',date:'2026-12-11'},checkedAt)[0].ref.id,'history-0');
assert.equal(scheduleHistoryHits(historyRows,{range:'week',date:'2026-12-11'},checkedAt+31*86400000).length,0);
const reminders: MusicSchedule = {...row, reminderLanguage:'vi'};
assert.equal(scheduleReminderEntries([row],anchor).length,0);
assert.equal(scheduleReminderEntries([{...reminders,paused:true}],anchor).length,0);
assert.deepEqual(scheduleReminderEntries([{...reminders,limit:3,runs:1}],anchor),[1,2].map(hour=>({
  id:'holysic.dj-reminder.schedule.'+(anchor+hour*3600000), at:anchor+hour*3600000, vi:true,
})));
assert.equal(scheduleReminderEntries([reminders,{...reminders,id:'second'}],anchor).length,row.limit);
assert.equal(scheduleReminderEntries([{...reminders,timing:'once',nextAt:null}],anchor).length,0);
assert.equal(scheduleReminderEntries([{...reminders,expires:row.nextAt!-1}],anchor).length,0);
assert.equal(scheduleReminderEntries([{...reminders,timing:'once',date:'2026-03-07'}],anchor+2*86400000).length,0);
assert.equal(scheduleReminderEntries([{...reminders,limit:14},{...reminders,id:'more',limit:14,
  anchor:anchor+1800000,nextAt:anchor+5400000}],anchor).length,14);
assert.equal(scheduleReminderEntries([{...zonePlan,reminderLanguage:'en'}],anchor).length,1);
const alertPlan: MusicSchedule = {...row,readyAlertLanguage:'vi'};
const readyInBackground = runDueMusicSchedules([alertPlan],row.nextAt!,()=>['song']);
assert.equal(scheduleReadyAlert(readyInBackground[0],row.nextAt!),undefined);
const claimed = claimReadyAlerts([alertPlan],readyInBackground)[0];
assert.deepEqual(scheduleReadyAlert(claimed,row.nextAt!),{id:`holysic.dj-ready.schedule.${anchor}.${row.nextAt}`,vi:true});
assert.equal(scheduleReadyAlert({...claimed,paused:true},row.nextAt!),undefined);
assert.equal(scheduleReadyAlert({...claimed,readyAlertLanguage:undefined},row.nextAt!),undefined);
assert.equal(scheduleReadyAlert(claimed,row.nextAt!+86400000),undefined);
assert.equal(claimReadyAlerts(readyInBackground,readyInBackground)[0].receipt?.readyNotice,undefined);
assert.equal(claimReadyAlerts([row],runDueMusicSchedules([row],row.nextAt!,()=>['song']))[0].receipt?.readyNotice,undefined);
for (const build of [()=>[],()=>undefined]) {
  const result = runDueMusicSchedules([alertPlan],row.nextAt!,build);
  assert.equal(claimReadyAlerts([alertPlan],result)[0].receipt?.readyNotice,undefined);
}
console.log('PASS date, weekly, interval, DST, repeat cap, catch-up, missed and pause');

assert.equal(musicCalendarDate(at('2026-12-31T18:00:00Z'),'Asia/Ho_Chi_Minh',1),'2027-01-02');
assert.equal(musicCalendarDate(at('2026-03-08T04:00:00Z'),'America/New_York',1),'2026-03-08');
assert.equal(newMusicPlan(anchor,'Hẹn sáng mai 07h30 soạn 15 phút nhạc').time,'07:30');
assert.equal(newMusicPlan(anchor,'Schedule 5 songs tomorrow at 18:00').date,musicCalendarDate(anchor,Intl.DateTimeFormat().resolvedOptions().timeZone,1));
assert.equal(requestedDraftGoal('Soạn 30 phút nhạc mỗi 15 phút'),30);
assert.equal(requestedDraftGoal('Schedule music every 15 minutes'),undefined);
assert.equal(requestedDraftGoal('A 15-minute mix'),15);
assert.equal(requestedDraftGoal('Tạo bản nháp 5 bài hôm nay'),'five');

// Recorded occurrences keep their original wall clock and goal after an edit.
const changed={...done[0],goal:'five' as const,zone:'Asia/Ho_Chi_Minh',timing:'weekly' as const};
const archived=scheduleHistoryHits([changed],{range:'week',timing:'interval'},delayed);
assert.equal(archived.length,3);
assert.equal(archived[0].zone,row.zone);
assert.equal(archived[0].goal,row.goal);
assert.equal(newMusicPlan(anchor,'Schedule 5 songs tomorrow at 12:15 AM').time,'00:15');
assert.equal(newMusicPlan(anchor,'Schedule 5 songs tomorrow at 7:30 PM').time,'19:30');
assert.equal(newMusicPlan(anchor,'Lên lịch mai 07:15 soạn 5 bài').date,musicCalendarDate(anchor,Intl.DateTimeFormat().resolvedOptions().timeZone,1));
const noBuild=():string[]=>{throw Error('No catch-up permitted');};
const offlineAt=row.nextAt!+1;
const reopened=runDueMusicSchedules([row],offlineAt+2000,noBuild,offlineAt);
assert.equal(reopened[0].receipt?.state,'missed');
assert.equal(reopened[0].runs,0);
assert.equal(reopened[0].nextAt,row.nextAt!+3600000);
assert.equal(runDueMusicSchedules(reopened,offlineAt+3000,noBuild,offlineAt),reopened);
const resumed=runDueMusicSchedules(reopened,reopened[0].nextAt!+2000,()=>['new'],offlineAt);
assert.deepEqual(resumed[0].receipt?.trackIds,['new']);
assert.equal(resumed[0].runs,1);
const gap=resumed[0].nextAt!+3000;
const preserved=runDueMusicSchedules(resumed,gap,noBuild,gap);
assert.deepEqual(preserved[0].receipt,resumed[0].receipt);
assert.equal(preserved[0].history?.at(-1)?.state,'missed');
assert.equal(preserved[0].runs,1);
assert.equal(runDueMusicSchedules([{...row,runs:row.limit}],offlineAt+2000,noBuild)[0].nextAt,null);
console.log('PASS reconnect before grace, continuity of old draft, event clock snapshots, no duplicate execution, AM/PM');

// Two days offline, back inside the timer grace: latest miss can be prepared
// once by hand; there is no automatic draft, credit consumption or timer drift.
const firstMiss=at('2026-12-10T00:00:00Z'), reconnect=firstMiss+2*86400000+120000;
const multi:MusicSchedule={...row,timing:'daily',date:'2026-12-10',time:'07:00',
  zone:'Asia/Ho_Chi_Minh',anchor:firstMiss-600000,nextAt:firstMiss,expires:firstMiss+7*86400000};
const gapDay=runDueMusicSchedules([multi],reconnect,noBuild,reconnect)[0];
assert.equal(recoverableMissedAt(gapDay,reconnect),firstMiss+2*86400000);
assert.equal(gapDay.nextAt,firstMiss+3*86400000);
assert.equal(gapDay.runs,0);
// R28 no longer silently drops the middle day from the run ledger.
assert.deepEqual(gapDay.history?.map(e=>e.state),['missed','missed','missed']);
assert.equal(recoverMissedSchedule(gapDay,reconnect,['track'])?.receipt?.recoveredFrom,firstMiss+2*86400000);
const multiIntervals={...multi,timing:'interval' as const,anchor:firstMiss-900000,interval:15,endDate:'2026-12-11'};
const gapIntervals=runDueMusicSchedules([multiIntervals],reconnect,noBuild,reconnect)[0];
assert.equal(gapIntervals.nextAt,null);
assert.equal(recoverableMissedAt(gapIntervals,reconnect),at('2026-12-11T16:45:00Z'));
console.log('PASS multi-day gap and interval cutoff respect the last manual recovery window');
