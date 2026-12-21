import test from 'node:test';
import assert from 'node:assert/strict';
import {nextReviewedOccurrence,skipNextSchedule,suspendSchedule,canAddSchedule,eligibleMusicOccurrence,recoverableMissedAt,recoverMissedSchedule,
  runDueMusicSchedules,scheduleNeedsUpdate,scheduleReadyAlert,type MusicSchedule} from '../../src/services/ai-dj/musicSchedule';
import {changeScheduleRun,currentOutput,runRef,scheduleDiscussion,setRunOutput,outputAt} from '../../src/services/ai-dj/scheduleRuns';
import {scheduleHistoryHits} from '../../src/services/ai-dj/scheduleHistory';
import {applySchedulePreview,previewScheduleChange,reviseMusicSchedule} from '../../src/services/ai-dj/scheduleEdit';
import {buildScheduleOutput,matchesDraftProof} from '../../src/services/ai-dj/scheduleProjection';
import {projectPortableSchedule,parsePortableSchedule,restorePortableSchedule,validImportedTemplate} from '../../src/services/ai-dj/portableSchedule';
import type {Track} from '../../src/types/music';

const start=Date.parse('2026-12-14T07:00:00+07:00'),hour=3600000,day=24*hour;
const rule:MusicSchedule={timing:'interval',time:'',date:'2026-12-14',zone:'Asia/Ho_Chi_Minh',interval:60,goal:'five',
  id:'private-local-calendar',rev:1,limit:5,anchor:start-hour,expires:start+30*day,nextAt:start,paused:false,runs:0};
const step=(row:MusicSchedule,when:number,id:string,onlineSince=-Infinity)=>
  runDueMusicSchedules([row],when,()=>[id],onlineSince)[0];
const first=step(rule,start,'recording-7');
const absent=step(first,start+hour+1234,'must-not-run',start+hour+700);
const result=recoverMissedSchedule(absent,start+hour+3000,['recording-manual'])!;
const third=step(result,start+2*hour,'recording-9');
test('the active Home pointer does not mask a later missed occurrence or replay on reconnect',()=>{
  assert.deepEqual(absent.receipt,first.receipt);
  assert.equal(recoverableMissedAt(absent,start+hour+1500),start+hour);
  assert.equal(recoverableMissedAt({...absent,manualOffer:undefined},start+hour+1500),start+hour,'legacy R27');
  assert.equal(step(absent,start+hour+2000,'never'),absent);
  assert.equal(recoverableMissedAt(result,start+hour+4000),undefined);
  assert.equal(result.nextAt,absent.nextAt);assert.equal(result.runs,first.runs);
  assert.equal(result.receipt?.recoveredFrom,start+hour);
  assert.equal(third.runs,2);
  assert.deepEqual(third.history?.map(e=>e.state),['ready','missed','ready','ready']);
  assert.equal(outputAt(third,start)?.trackIds[0],'recording-7');
  assert.equal(outputAt(third,result.receipt!.at)?.trackIds[0],'recording-manual');
  assert.equal(outputAt(third,start+2*hour)?.trackIds[0],'recording-9');
  assert.equal(scheduleReadyAlert(third,start+2*hour),undefined);
  const oldRef=runRef(third,third.history![0]);
  assert.equal(currentOutput(third,{...oldRef,checkedAt:start+1},start+2*hour),undefined);
  assert.equal(currentOutput({...third,paused:true},oldRef,start+2*hour),undefined);
  const saved=setRunOutput(third,{...outputAt(third,start)!,saveState:'saved'});
  assert.equal(saved.receipt,third.receipt);
  assert.equal(outputAt(saved,start)?.saveState,'saved');
  assert.equal(outputAt(saved,result.receipt!.at)?.saveState,undefined);
});

test('deleting or archiving one exact run never affects other saves, causes a second catch-up or changes the rule',()=>{
  const ref=runRef(result,result.history![2]);
  const archived=changeScheduleRun(result,ref,'archive',start+2*hour);
  assert.equal(archived.receipt,undefined);
  assert.equal(scheduleHistoryHits([archived],{range:'month',archived:true},start+2*hour).length,1);
  assert.equal(scheduleHistoryHits([archived],{range:'month'},start+2*hour).length,2);
  assert.equal(currentOutput(archived,ref,start+2*hour)?.trackIds[0],'recording-manual');
  const restored=changeScheduleRun(archived,ref,'restore',start+2*hour);
  assert.equal(restored.receipt,undefined,'no replay on Home');
  const erased=changeScheduleRun(restored,ref,'delete',start+2*hour);
  assert.equal(erased.history?.length,2);assert.equal(outputAt(erased,ref.at),undefined);
  assert.equal(recoverableMissedAt(erased,start+hour+5000),undefined);
  assert.equal(outputAt(erased,start)?.trackIds[0],'recording-7');
  for(const k of ['id','runs','limit','nextAt','anchor','expires'] as const)assert.equal(erased[k],result[k]);
  assert.throws(()=>changeScheduleRun(erased,ref,'delete',start+2*hour));
  assert.throws(()=>changeScheduleRun(result,{...ref,anchor:ref.anchor+1},'archive',start+2*hour));
});

test('time edits pin the old plan, changed sources retire all proofs and catch-up, including a change back',()=>{
  const old=runRef(third,third.history![0]),at=start+2*hour+4000;
  const preview=previewScheduleChange(third,{interval:120},at)!;
  const changed=applySchedulePreview([third],preview,at)[0];
  assert.equal(changed.planVersion,2);assert.equal(changed.history![0].plan?.interval,60);
  assert.equal(changed.history![0].plan?.version,1);
  assert.equal(currentOutput(changed,old,at)?.trackIds[0],'recording-7');
  const next=step(changed,changed.nextAt!,'new');
  assert.equal(next.history?.at(-1)?.plan?.version,2);
  const other={...changed,source:{playlistId:'sensitive',updatedAt:start}};
  const revised=reviseMusicSchedule(changed,other,at)!;
  assert.equal(revised.runOutputs,undefined);assert.equal(revised.receipt,undefined);
  const original=reviseMusicSchedule(revised,changed,at)!;
  assert.equal(currentOutput(original,old,at),undefined);
  const held=setRunOutput(changed,{...outputAt(changed,start)!,saveState:'pending'});
  assert.equal(reviseMusicSchedule(held,other,at),undefined);
  const missed=reviseMusicSchedule(absent,other,start+hour+4000)!;
  assert.equal(recoverableMissedAt(missed,start+hour+5000),undefined);
});

test('clock boundaries prune each artifact independently; bounded gaps retain real latest dates, not fabricated runs',()=>{
  const finished={...third,nextAt:null};
  assert.equal(scheduleNeedsUpdate(finished,start+day-1),false);
  assert.equal(scheduleNeedsUpdate(finished,start+day),true);
  const expired=step(finished,start+day,'unused');
  assert.equal(outputAt(expired,start),undefined);assert.equal(expired.history?.length,4);
  assert.equal(expired.receipt,finished.receipt);
  const all=step(expired,start+31*day,'unused');
  assert.equal(all.history?.length,0);assert.equal(all.runOutputs,undefined);
  const gap=step(rule,start+22*hour+1,'no',start+22*hour+1);
  assert.equal(gap.history?.length,14);assert.equal(gap.history?.[0].at,start+9*hour);
  assert.equal(gap.history?.at(-1)?.at,start+22*hour);assert.equal(gap.runs,0);
  assert.equal(recoverableMissedAt(gap,start+22*hour+2),start+22*hour);
  const stamp=runRef(gap,gap.history!.at(-1)!);
  assert.equal(recoverableMissedAt(changeScheduleRun(gap,stamp,'delete',stamp.at+3),stamp.at+5),undefined);
});

test('ordinary mixes bind to a recording revision; reviewed discussion is short, inert and free of IDs/URLs',()=>{
  const song:Track={id:'raw-id',album:'Clouds',source:'itunes',title:'Bình minh',artist:'Mây',durationSec:215,artworkUrl:''};
  const built=buildScheduleOutput(rule,{liked:[song],playlists:[],blocked:()=>false},start)!;
  const ready:MusicSchedule={...rule,receipt:{...built,state:'ready',at:start}};
  assert(matchesDraftProof(ready,[song]));assert(!matchesDraftProof(ready,[{...song,title:'Bình minh (Live)'}]));
  const preview=scheduleDiscussion(true,'7:00','Đã soạn 5 bài',['Bình minh · Mây','file:///bad','https://example.invalid','N'.repeat(600)])!;
  assert(preview.includes('Bình minh'));assert(preview.length<=500);
  assert(!/raw-id|file:|https:/.test(preview));
  assert.equal(scheduleDiscussion(false,'07:00','',['file:///music','1. /private/secret/song','C:\\Users\\Minh\\audio','https://example.invalid','content://item/42']),undefined);
});

test('a portable schedule is an inert template, not a disguised local/external task, approval or result',()=>{
  const privateRule:MusicSchedule={...third,source:{playlistId:'sensitive',updatedAt:start},reminderLanguage:'vi',readyAlertLanguage:'en'};
  const portable=projectPortableSchedule(privateRule,start+3*hour)!;
  assert.equal(portable.sourceKind,'playlist');assert.equal(portable.history.length,4);
  assert(!/sensitive|trackIds|readyAlert|reminderLanguage|recording-|receipt|private-local/.test(JSON.stringify(portable)));
  const dormant=restorePortableSchedule(portable,start+3*hour)!;
  assert(validImportedTemplate(dormant));
  assert.equal(eligibleMusicOccurrence(dormant,start+4*hour,start),null);
  assert.equal(recoverableMissedAt(dormant,start+4*hour),undefined);
  assert.equal(dormant.paused,true);assert.equal(dormant.nextAt,null);assert.equal(dormant.source,undefined);
  assert.equal(dormant.runs,0);assert(dormant.history?.every(e=>e.imported));
  const recap=projectPortableSchedule({...rule,job:{kind:'recap',instruction:'Tổng kết',days:7,count:4,order:'frequent',historyApproved:true}},start)!;
  assert(!('historyApproved' in recap.plan.job!));
  assert(validImportedTemplate(restorePortableSchedule(recap,start)!));
  assert.equal(parsePortableSchedule({...recap,plan:{...recap.plan,job:{...recap.plan.job,historyApproved:true}}}),undefined);
  for(const bad of [{...portable,sourceKind:'unknown'}, {...portable,plan:{...portable.plan,source:privateRule.source}},
    {...portable,receipt:first.receipt},{...portable,history:[{...portable.history[0],result:'secret'}]},
    {...portable,history:[...portable.history,portable.history[0]]},
    {...portable,history:[null]}, {...portable,plan:undefined},{...portable,plan:{...portable.plan,date:[portable.plan.date]}}]){
    assert.equal(parsePortableSchedule(bad),undefined);
  }
  assert(canAddSchedule(Array(7).fill({...rule,nextAt:null})));
  assert(!canAddSchedule(Array(7).fill(dormant)));
  assert(!canAddSchedule(Array(35).fill({...rule,nextAt:null})));
});

test('skipping one future slot is not a miss, replay credit, completed run or reminder',()=>{
  const chosen=skipNextSchedule(first,start+60000);
  assert.equal(chosen.history?.at(-1)?.skippedFor,start+hour);
  assert.equal(chosen.history?.at(-1)?.state,'skipped');
  assert.equal(chosen.nextAt,start+2*hour);assert.equal(chosen.runs,1);
  assert.equal(recoverableMissedAt(chosen,start+hour+10),undefined);
  assert.equal(step(chosen,start+hour,'no'),chosen);
  assert.equal(chosen.receipt,first.receipt);
  const stopped=suspendSchedule(chosen);
  const resumeAt=start+120000;
  assert.equal(nextReviewedOccurrence(stopped,stopped,resumeAt),start+2*hour);
  assert.equal(previewScheduleChange(stopped,{goal:15},resumeAt)?.nextAt,start+2*hour);
  assert.equal(reviseMusicSchedule(stopped,{...stopped,limit:6},resumeAt)?.nextAt,start+2*hour);
  assert.equal(nextReviewedOccurrence(stopped,stopped,start+2*hour+1),start+3*hour);
  assert.equal(nextReviewedOccurrence(stopped,{...stopped,interval:30},resumeAt),start+hour/2);
  assert.throws(()=>skipNextSchedule(first,first.nextAt!));
  assert.throws(()=>skipNextSchedule({...first,paused:true},start+60000));
  const portable=projectPortableSchedule(chosen,start+hour);
  assert.equal(portable?.history.at(-1)?.skippedFor,start+hour);
  const paused=suspendSchedule({...first,readyAlertLanguage:'vi',receipt:{...first.receipt!,readyNotice:true}});
  assert.equal(scheduleReadyAlert({...paused,paused:false},start+hour),undefined);
  const archived=changeScheduleRun({...absent,manualOffer:undefined},runRef(absent,absent.history![0]),'archive',start+hour+7000);
  assert.equal(recoverableMissedAt(archived,start+hour+7000),start+hour);
});
