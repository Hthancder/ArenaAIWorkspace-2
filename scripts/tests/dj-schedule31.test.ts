import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changeMusicTiming, claimManualPlayback,finishSchedulePlayback,recordPlaybackLoss,forecastMusicRuns, recoverablePlaybackAt, PLAY_CLAIM_TTL, musicTimingIssue, newMusicPlan, nextMusicOccurrence,
  nextReviewedOccurrence, recoverMissedSchedule, requestedDraftGoal, resolveScheduleDelay, runDueMusicSchedules,
  scheduleReminderEntries, skipNextSchedule, suspendSchedule, validMusicPlan, type MusicSchedule,
} from '../../src/services/ai-dj/musicSchedule';
import {applySchedulePreview,matchingMusicSchedule,previewScheduleChange,previewScheduleIntent,reviseMusicSchedule,
  scheduleEditSchema} from '../../src/services/ai-dj/scheduleEdit';
import {scheduleProposalPlan,scheduleProposalSchema} from '../../src/services/ai-dj/scheduleProposal';
import {projectPortableSchedule,restorePortableSchedule,validImportedTemplate} from '../../src/services/ai-dj/portableSchedule';
import {scheduleHistoryHits} from '../../src/services/ai-dj/scheduleHistory';

const now=Date.parse('2026-12-14T16:49:37.123Z'),min=60000,day=1440*min;
const evidence='Đặt lịch sau 30 phút nhắc anh luyện đàn.';
const wire={kind:'note',evidence,timing:'once',delayMinutes:30};
const recurring:MusicSchedule={
  ...newMusicPlan(now),date:'2026-12-14',zone:'Asia/Ho_Chi_Minh',timing:'interval',time:'',interval:30,limit:3,
  id:'schedule',rev:1,anchor:now,expires:now+30*day,nextAt:now+30*min,runs:0,paused:false,
};
const at=(n:number)=>now+n*30*min;
const run=(r:MusicSchedule,t:number)=>runDueMusicSchedules([r],t,()=>['song'])[0];

test('one-off accepts concise or strict null-filled proposals, never a retry field or hidden source',()=>{
  for (const op of [wire,{...wire,time:null,date:null,limit:1,interval:null,order:null,days:null,count:null,
      exclude:null,query:null,versus:null},{kind:'note',evidence,timing:'interval',limit:1,interval:30}]){
    const parsed=scheduleProposalSchema.parse(op);assert(parsed.ok);
    const plan=scheduleProposalPlan(parsed.value,evidence,now);
    assert(plan&&validMusicPlan(plan));
    assert.equal(plan.limit,1);assert.equal(plan.timing,'once');assert.equal(plan.delayMinutes,30);
    assert.equal(nextMusicOccurrence(plan,now+120000,now+120000),at(1)+120000);
    assert.equal(scheduleProposalPlan(parsed.value,'wrong turn',now),undefined);
  }
  for(const delta of [{time:'10:00'},{date:'tomorrow'},{limit:2},{limit:0},{interval:30},{delayMinutes:1.2},
    {delayMinutes:'30'},{delayMinutes:43201},{timing:'daily'},{count:3},{retries:5},{source:null},{historyApproved:true}]){
    assert(!scheduleProposalSchema.parse({...wire,...delta}).ok,JSON.stringify(delta));
  }
  const unfinished=scheduleProposalSchema.parse({...wire,delayMinutes:null,time:null});assert(unfinished.ok);
  assert(!scheduleProposalPlan(unfinished.value,evidence,now));
  const missing=scheduleProposalSchema.parse({kind:'note',timing:'once',evidence:'Hẹn tập đàn'});
  assert(missing.ok && !validMusicPlan(scheduleProposalPlan(missing.value,'Hẹn tập đàn',now)!));
  const recurring=scheduleProposalSchema.parse({kind:'mix',evidence:'Mỗi 30 phút soạn 7 bài, đúng 3 lần',timing:'interval',interval:30,count:7,limit:3});
  assert(recurring.ok);
  const task=scheduleProposalPlan(recurring.value,recurring.value.evidence,now)!;
  assert.equal(task.job?.count,7);assert.equal(task.limit,3);assert.equal(task.interval,30);
});

test('local editor separates elapsed delay, run count, draft length and quoted reminders',()=>{
  for(const prompt of [evidence,'Hẹn 30 phút nữa nhắc tôi tập','Schedule a reminder in 30 minutes','Schedule 30 minutes from now']){
    const plan=newMusicPlan(now,prompt);
    assert.equal(plan.delayMinutes,30,prompt);assert.equal(plan.timing,'once');assert.equal(plan.limit,1);
    assert.equal(requestedDraftGoal(prompt),undefined);
    assert.equal(musicTimingIssue({...plan,delayMinutes:0}),'delay');
    assert.equal(changeMusicTiming(plan,'interval',now).delayMinutes,undefined);
  }
  assert.equal(requestedDraftGoal('Sau 30 phút làm bản nháp 15 phút'),15);
  for(const prompt of ['Sau 1 giờ 30 phút','Sau 1 tiếng rưỡi','In 1 hour and 30 minutes']){
    assert.equal(newMusicPlan(now,prompt).delayMinutes,90);
    assert.equal(requestedDraftGoal(prompt),undefined);
  }
  assert.equal(newMusicPlan(now,'Lên lịch mỗi 30 phút tổng cộng 3 lần').limit,3);
  assert.equal(newMusicPlan(now,'Đặt lịch sau 2 giờ nhắc anh “Mỗi 30 phút nghe 3 lần”').delayMinutes,120);
  assert.equal(newMusicPlan(now,'Schedule daily at 11:00, 4 times').limit,4);
});

test('elapsed countdown starts at approval, keeps seconds across midnight or DST and does not re-arm on edit',()=>{
  for(const [iso,zone,date,time] of [
    ['2026-12-14T16:49:37.123Z','Asia/Ho_Chi_Minh','2026-12-15','00:19'],
    ['2026-11-01T05:49:37.123Z','America/New_York','2026-11-01','01:19'],
    ['2026-03-08T06:49:37.123Z','America/New_York','2026-03-08','03:19'],
  ]){
    const anchor=Date.parse(iso);
    const resolved=resolveScheduleDelay({...newMusicPlan(anchor,evidence),zone},anchor)!;
    assert.equal(resolved.at,anchor+30*min);assert.equal(resolved.plan.date,date);assert.equal(resolved.plan.time,time);
    assert(!('delayMinutes' in resolved.plan));assert(validMusicPlan(resolved.plan));
    const row:MusicSchedule={...recurring,...resolved.plan,anchor,nextAt:resolved.at,expires:anchor+30*day};
    assert.equal(nextReviewedOccurrence(row,row,anchor+10*min),row.nextAt);
    assert.equal(matchingMusicSchedule([row],resolved.plan,resolved.at+1),row);
    assert.equal(matchingMusicSchedule([row],resolved.plan,resolved.at+min),undefined);
    assert.equal(run(row,resolved.at-1).runs,0);
    const done=run(row,resolved.at+1000);
    assert.equal(done.runs,1);assert.equal(done.nextAt,null);
    assert.equal(run(done,resolved.at+day/2),done);
    assert(!reviseMusicSchedule(done,{...resolved.plan,limit:3},resolved.at+300));
    const template=restorePortableSchedule(projectPortableSchedule(done,resolved.at+2000)!,resolved.at+3000)!;
    assert(validImportedTemplate(template));assert.equal(template.paused,true);assert.equal(template.nextAt,null);
    assert.equal(template.history?.[0].imported,true);
  }
});

test('three automatic executions stop at exactly three, independent of failed reads, skips, manual catches and notification projection',()=>{
  const plan={...recurring,reminderLanguage:'vi' as const};
  assert.deepEqual(forecastMusicRuns(plan,now,at(1),plan.expires),[at(1),at(2),at(3)]);
  assert.deepEqual(scheduleReminderEntries([plan],now).map(e=>e.at),[at(1),at(2),at(3)]);
  const [failed]=runDueMusicSchedules([plan],at(1),()=>null);assert.equal(failed,plan);
  const first=run(failed,at(1)+15000);assert.equal(first.runs,1);
  const skipped=skipNextSchedule(first,at(1)+min);
  assert.equal(skipped.nextAt,at(3));assert.equal(skipped.runs,1);
  const [missed]=runDueMusicSchedules([skipped],at(3)+min,()=>assert.fail('must not catch up silently'),at(3)+min);
  assert.equal(missed.runs,1);assert.equal(missed.nextAt,at(4));
  const recovered=recoverMissedSchedule(missed,at(3)+2*min,['song'])!;
  assert.equal(recovered.runs,1);assert(!recoverMissedSchedule(recovered,at(3)+3*min,['song']));
  const second=run(recovered,at(4));const last=run(second,at(5));
  assert.equal(last.runs,3);assert.equal(last.nextAt,null);
  assert.equal(run(last,at(6)),last);
  assert.equal(scheduleHistoryHits([last],{range:'week'},at(6)).length,6);
  assert.deepEqual(scheduleReminderEntries([last],at(6)),[]);
  assert.equal(run({...plan,nextAt:plan.expires},plan.expires+8000).runs,1);
  assert.equal(run({...plan,nextAt:plan.expires},plan.expires+11*min).runs,0);
});

test('change total vs remaining with existing ledger, paused identity and stale updates guarded',()=>{
  const first=suspendSchedule(run(recurring,at(1)));
  for(const op of [{limit:2},{limit:null,remainingRuns:1}]){
    const edit=scheduleEditSchema.parse({evidence:'Chỉ thêm một lần nữa',...op});assert(edit.ok);
    const review=previewScheduleIntent(first,edit.value,at(1)+1)!;
    assert.equal(review.changes.limit,2);
    for(const stale of [[],[{...first,rev:first.rev+1}],[{...first,paused:false}],[{...first,nextAt:null}]]){
      assert.throws(()=>applySchedulePreview(stale,review,at(1)+2));
    }
    const [updated]=applySchedulePreview([first],review,at(1)+2);
    for(const k of ['id','anchor','expires','runs','nextAt','history','receipt','paused','zone'] as const) assert.deepEqual(updated[k],first[k],k);
    assert.equal(updated.limit,2);assert.equal(updated.rev,first.rev+1);assert.equal(run(updated,at(2)).runs,1);
    assert.equal(run({...updated,paused:false},at(2)).nextAt,null);
  }
  for(const invalid of [{limit:0},{limit:15},{remainingRuns:-1},{limit:3,remainingRuns:2},{remainingRuns:0.5},{retries:1}]){
    assert(!scheduleEditSchema.parse({...invalid,evidence:'edit'}).ok);
  }
  assert(!previewScheduleChange(first,{limit:1},at(1)+3));
  const later=reviseMusicSchedule(first,{...first,timing:'once',delayMinutes:30,time:'',limit:2},at(1)+200)!;
  assert.equal(later.nextAt,at(2)+200);assert.equal(later.limit,2);assert.equal(later.paused,true);
  assert.equal(later.delayMinutes,undefined);assert.equal(later.receipt,first.receipt);
});

test('previews account for explicit stop and the 30-day horizon, never extra runs after review',()=>{
  const weekly={...recurring,timing:'weekly' as const,date:'2026-12-15',time:'00:30',limit:12};
  const first=nextMusicOccurrence(weekly,now,now)!;
  assert.equal(forecastMusicRuns(weekly,now,first,weekly.expires).length,5);
  assert.equal(forecastMusicRuns({...weekly,endDate:'2026-12-22'},now,first,weekly.expires).length,2);
  assert.deepEqual(forecastMusicRuns(recurring,now,at(2),recurring.expires,1),[at(2),at(3)]);
});

test('contradictory numeric magnitudes never turn into a valid proposal; quoted text cannot alter the clock',()=>{
  const draft=(ask:string,args:object)=>{
    const result=scheduleProposalSchema.parse({kind:'note',evidence:ask,...args});assert(result.ok);
    return scheduleProposalPlan(result.value,ask,now);
  };
  const once='Sau 30 phút, nhắc anh luyện đàn một lần thôi.';
  const repeat='Cứ 30 phút nhắc anh luyện đàn, đúng 3 lần.';
  assert(!draft(once,{timing:'once',delayMinutes:180}));
  for (const request of ['Sau 1 giờ 30 phút nhắc tôi tập','Nhắc tôi sau 1 tiếng rưỡi','Remind me in 1 hour and 30 minutes']){
    assert(!draft(request,{timing:'once',delayMinutes:60}));
    assert(draft(request,{timing:'once',delayMinutes:90}));
  }
  assert(draft('Hẹn tôi sau khoảng một tiếng rưỡi',{timing:'once',delayMinutes:90}));
  assert(!draft(once,{timing:'interval',interval:30,limit:3}));
  assert(!draft(repeat,{timing:'interval',interval:30,limit:2}));
  assert(!draft(repeat,{timing:'interval',interval:45,limit:3}));
  assert(draft(repeat,{timing:'interval',interval:30,limit:3}));
  assert(draft('Sau 1 giờ nhắc anh “Luyện mỗi 30 phút, đúng 3 lần”',{timing:'once',delayMinutes:60}));
  assert(draft('Schedule on Fridays',{timing:'weekly',time:'12:30',limit:2}));
});

const title='Đường về',artist='An Nhiên',recording={source:'download' as const,id:'device-'+'a'.repeat(64),
  stamp:'b'.repeat(64),title,artist,album:'Live',duration:20};
const instruction='Đặt lịch sau 30 phút phát bài Đường về của An Nhiên.';
const song:MusicSchedule={...recurring,job:{kind:'play',instruction,query:title},recording,playApproved:true};
const play=(row:MusicSchedule,t:number,from=now,active=true)=>runDueMusicSchedules([row],t,()=>assert.fail('never search Likes or build a draft'),from,active)[0];

test('a play proposal is only a query; no model-provided recording, grant or playback import',()=>{
  const call={kind:'play',query:title,evidence:instruction,timing:'once',delayMinutes:30};
  const intent=scheduleProposalSchema.parse({...call,count:1});assert(intent.ok);
  const proposal=scheduleProposalPlan(intent.value,instruction,now)!;
  assert.equal(proposal.job?.kind,'play');assert(!proposal.playApproved);assert(!validMusicPlan(proposal));
  assert.equal(newMusicPlan(now,instruction).job?.kind,'play');
  assert(validMusicPlan({...proposal,recording}));
  for(const spoof of [{recording},{playApproved:true},{count:2},{historyApproved:true},{id:'url'}])
    assert(!scheduleProposalSchema.parse({...call,...spoof}).ok);
  assert(!projectPortableSchedule(song,now));
  assert(!validMusicPlan({...song,recording:{...recording,id:'https://example.org/file'}}));
  assert(!validMusicPlan({...recurring,recording}));
  assert(!validMusicPlan({...song,source:{playlistId:'id',updatedAt:now}}));
  assert(!matchingMusicSchedule([song],{...song,recording:{...recording,stamp:'d'.repeat(64)}},at(1)));
});

test('foreground reservation is durable and single use; crash, deletion or pause cannot grant replay',()=>{
  assert.equal(play(song,at(1),now,false),song);
  const unsigned={...song,playApproved:undefined};
  assert.equal(play(unsigned,at(1)),unsigned);
  const first=play(song,at(1));
  assert.equal(first.receipt?.playback,'pending');assert.equal(first.runs,1);assert.equal(first.nextAt,at(2));
  assert.equal(play(first,at(1)+1000),first);
  assert.throws(()=>claimManualPlayback(first,at(1)+1000));
  const crash=play(first,at(1)+PLAY_CLAIM_TTL+1);
  assert.equal(crash.receipt?.playback,'uncertain');assert.equal(crash.history?.[0].playback,'uncertain');
  assert.equal(finishSchedulePlayback(crash,first,'started'),crash);
  assert.equal(recoverablePlaybackAt(crash,at(1)+2*min),undefined);
  const delivered=finishSchedulePlayback(first,first,'started');
  assert.equal(delivered.history?.[0].playback,'started');
  assert.equal(finishSchedulePlayback(delivered,first,'busy'),delivered);
  assert(!recoverablePlaybackAt(delivered,at(1)+min));
  const removed={...first,receipt:undefined,history:[]};
  assert.equal(finishSchedulePlayback(removed,first,'started'),removed);
  const paused=finishSchedulePlayback(suspendSchedule(first),first,'busy');
  assert(!recoverablePlaybackAt(paused,at(1)+min));
  assert.equal(play(paused,at(2)),paused);
});

test('known non-start or offline → explicit manual playback, without shifting recurrence or charging twice',()=>{
  for(const state of ['busy','blocked','failed','changed','missing','missed','offline','unavailable','otherAudio','noOutput','interrupted','signalUnavailable'] as const){
    const claim=play(song,at(1));
    const row=state==='missed'?play(song,at(1)+min,at(1)+min):finishSchedulePlayback(claim,claim,state);
    assert.equal(recoverablePlaybackAt(row,at(1)+2*min),at(1));
    const manual=claimManualPlayback(row,at(1)+2*min);
    assert.equal(manual.receipt?.recoveredFrom,at(1));assert.equal(manual.nextAt,at(2));assert.equal(manual.runs,row.runs);
    assert.throws(()=>claimManualPlayback(manual,at(1)+3*min));
    const done=finishSchedulePlayback(manual,manual,'started');
    assert(!recoverablePlaybackAt(done,at(1)+3*min));
    assert.equal(scheduleHistoryHits([done],{range:'week'},at(1)+3*min)[0].playback,'started');
    assert.equal(play(done,at(2)).runs,row.runs+1);
  }
  const once={...song,timing:'once' as const,time:'00:19',date:'2026-12-15',limit:1};
  const missed=play(once,at(1)+2*min);
  assert.equal(missed.receipt?.state,'missed');assert.equal(missed.nextAt,null);
  assert.equal(recoverablePlaybackAt(missed,at(1)+day),undefined);
  assert.equal(recoverMissedSchedule(missed,at(1)+3*min,['wrong song']),undefined);
});

test('post-start interruption updates only its live event; no duplicate, stale, anonymous or recovery authority',()=>{
  const claim=play(song,at(1)),running=finishSchedulePlayback(claim,claim,'started');
  const event=recordPlaybackLoss(running,claim);
  assert.equal(event.receipt?.playback,'startedInterrupted');
  assert.equal(event.history?.[0].playback,'startedInterrupted');
  assert.equal(event.runs,1);assert.equal(event.nextAt,at(2));assert.equal(event.manualOffer,null);
  assert.equal(recordPlaybackLoss(event,claim),event);
  assert(!recoverablePlaybackAt({...event,manualOffer:at(1)},at(1)+min));
  assert.throws(()=>claimManualPlayback(event,at(1)+min));
  assert(!/volume|ticket|generation|Bluetooth|AVAudio|routeUID/.test(JSON.stringify(event)));
  for(const stale of [
    suspendSchedule(running), {...running,id:'other'}, {...running,anchor:now+1},
    {...running,receipt:undefined}, {...running,planVersion:2}, {...running,history:[]},
    {...running,recording:{...recording,stamp:'9'.repeat(64)}},
    {...running,history:running.history?.map(e=>({...e,archived:true as const}))},
    play(running,at(2)), finishSchedulePlayback(claim,claim,'otherAudio'),
    finishSchedulePlayback(claim,claim,'uncertain')
  ])assert.equal(recordPlaybackLoss(stale,claim),stale);
});
