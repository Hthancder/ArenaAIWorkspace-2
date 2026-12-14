import test from 'node:test';
import assert from 'node:assert/strict';
import type {ListeningEvent,Track} from '../../src/types/music';
import {musicScheduleRequest,newMusicPlan,recoverMissedSchedule,runDueMusicSchedules,validMusicPlan,type MusicSchedule} from '../../src/services/ai-dj/musicSchedule';
import {localScheduleJob,scheduleJobIssue,type ScheduleJob} from '../../src/services/ai-dj/scheduleJob';
import {scheduleProposalSchema,scheduleProposalPlan,type ScheduleProposal} from '../../src/services/ai-dj/scheduleProposal';
import {matchingMusicSchedule,previewScheduleChange,reviseMusicSchedule} from '../../src/services/ai-dj/scheduleEdit';
import {scheduleHistoryHits} from '../../src/services/ai-dj/scheduleHistory';
import {buildScheduleOutput,matchesDraftProof,projectTextJob,type ScheduleInputs} from '../../src/services/ai-dj/scheduleProjection';

const now=new Date(2026,11,14,9).getTime(),day=86400000;
const sample=(n:number,extra:Partial<Track>={}):Track=>({
 id:'song-'+n,artist:'Nắng',title:'Sương '+n,source:'itunes',album:'Mưa',artworkUrl:'',durationSec:190,...extra,
});
const episode=(n:number,track:Track,sec:number,over:Partial<ListeningEvent>={}):ListeningEvent=>({
 id:'event-'+n,track,playedAt:now-n*60000,listenedSec:sec,playbackKind:'full',...over,
});
const row=(job?:ScheduleJob):MusicSchedule=>({
 ...newMusicPlan(now),job,id:'custom',rev:1,runs:0,timing:'daily',time:'09:00',limit:4,anchor:now-day,nextAt:now,expires:now+14*day,paused:false,
});
const blank:ScheduleInputs={liked:[],playlists:[],blocked:()=>false};
const author='Mỗi ngày lúc 07:00 tổng kết 7 ngày gần đây của Nắng theo thời lượng.';
const args:ScheduleProposal={kind:'recap',evidence:author,count:3,days:7,order:'duration',query:'Nắng',exclude:'',versus:'',
 timing:'daily',time:'07:00',date:'',interval:0,limit:3};
const recap:ScheduleJob={kind:'recap',instruction:author,count:3,days:7,order:'duration',query:'Nắng',historyApproved:true};
const note:ScheduleJob={kind:'note',instruction:'Hôm nay tập cello thế nào?'};
const build=(r:MusicSchedule)=>buildScheduleOutput(r,blank,now);
test('model proposes a review, never a storage row or a grant, and cannot smuggle previous-turn data',()=>{
 const plan=scheduleProposalPlan(args,author,now);
 assert(plan?.job&&!plan.job.historyApproved);
 assert.equal(validMusicPlan(plan),false);
 assert.equal(validMusicPlan({...plan,job:{...plan.job,historyApproved:true}}),true);
 for(const bad of [{historyApproved:true},{source:'private'},{exclude:'abc'},{versus:'abc'},
   {query:'file:///test'},{count:9},{days:0},{days:91},{time:'24:00'},{timing:'interval',interval:5},
   {timing:'once',limit:2},{kind:'web'},{order:'wrong'},{limit:15},{order:'recent',script:'x'}]){
   assert(!scheduleProposalSchema.parse({...args,...bad}).ok,JSON.stringify(bad));
 }
 assert(!scheduleProposalPlan(args,'New listener request',now));
 assert(!scheduleProposalPlan({...args,query:'Mai'},author,now));
 assert(!scheduleProposalPlan({...args,query:'Nang'},author,now));
 assert(!scheduleProposalPlan({...args,date:'2026-12-16'},author,now));
 assert(!scheduleProposalPlan({...args,evidence:'x'.repeat(501)},'x'.repeat(501),now));
});
test('device shortcut distinguishes mưa vs mua and nhạc tối vs nhắc tôi; no stale command pasted instead of the question',()=>{
 assert(!musicScheduleRequest('Hẹn gặp lại!'));
 assert(musicScheduleRequest('Lên lịch soạn 8 bài nhạc tối về mưa'));
 assert.equal(localScheduleJob('Lên lịch soạn 8 bài nhạc tối về mưa')?.kind,'mix');
 assert.equal(localScheduleJob('Lên lịch mua 8 bài nhạc')?.kind,'note');
 assert.equal(localScheduleJob('Hẹn soạn 15 phút nhạc mỗi 2 giờ'),undefined);
 assert.deepEqual(localScheduleJob('Lên lịch nhắc tôi: “Hôm nay tập cello thế nào?”'),note);
 const unsupported='Lên lịch gửi email mỗi 30 phút';
 assert.equal(localScheduleJob(unsupported)?.kind,'note');
 assert.equal(localScheduleJob('Lên lịch so sánh “Sương (Live)” với “Sương (Studio)”')?.versus,'Sương (Studio)');
 assert.equal(localScheduleJob('Lên lịch tổng kết 14 ngày nghe nhạc')?.days,14);
 assert.equal(localScheduleJob('Lên lịch tổng kết 14 ngày nghe nhạc')?.historyApproved,undefined);
});
test('the compiler rejects unsupported scopes, hidden channels and malformed filters',()=>{
 assert(!validMusicPlan({...row(note),readyAlertLanguage:'vi'}));
 assert(!validMusicPlan({...row(recap),source:{playlistId:'x',updatedAt:now}}));
 assert(scheduleJobIssue({...note,historyApproved:true},true));
 assert(scheduleJobIssue({...recap,historyApproved:undefined},true));
 assert(scheduleJobIssue({...recap,query:'https://host/'},true));
 assert(scheduleJobIssue({...recap,instruction:' '},true));
 assert(scheduleJobIssue({kind:'compare',instruction:'A v B',query:'mưa',versus:'Mua'},true));
 assert(scheduleJobIssue({kind:'mix',instruction:'A',count:51},false));
 assert(scheduleJobIssue({kind:'mix',instruction:'A',count:0},false));
 assert(scheduleJobIssue({...note,instruction:'safe\u202eunsafe'},true));
});
test('custom draft matches all words, excludes a complete phrase and does not stop at five; source, exact edition, blacklist and count bind',()=>{
 const liked=[sample(90,{title:'Sương (Live)'}),sample(91,{album:'Trời'}),sample(92,{isLive:true}),
   ...Array.from({length:12},(_,i)=>sample(i))];
 const r=row({kind:'mix',instruction:'Soạn 8 bài',count:8,query:'muA Suong',exclude:'Live'});
 const output=buildScheduleOutput(r,{...blank,liked,blocked:t=>t.id==='song-3'},now)!;
 assert.deepEqual(output.trackIds,['song-0','song-1','song-2','song-4','song-5','song-6','song-7','song-8']);
 const tracks=output.trackIds.map(id=>liked.find(t=>t.id===id)!);
 const ready:MusicSchedule={...r,receipt:{...output,at:now,state:'ready'}};
 assert(matchesDraftProof(ready,tracks));
 assert(!matchesDraftProof(ready,[{...tracks[0],title:'Đổi tên'},...tracks.slice(1)]));
 assert(!matchesDraftProof(ready,[...tracks].reverse()));
 assert.equal(buildScheduleOutput({...r,source:{playlistId:'missing',updatedAt:now}},{...blank,liked},now),undefined);
 assert.deepEqual(buildScheduleOutput(r,{...blank,liked:liked.slice(0,4)},now)?.trackIds,['song-0']);
});
test('reconstruction is restricted to the approved window and artist; snapshot contains no raw names/history, growing time refreshes on read',()=>{
 const events=[episode(1,sample(1),55),episode(2,sample(2),150),episode(3,sample(1),70),
   episode(4,sample(3),95,{playbackKind:'preview'}),episode(5,sample(4),20),
   episode(6,sample(5),360),episode(7,sample(6,{artist:'Nang'}),60),episode(8,sample(7),70,{playedAt:now-7*day})];
 const data:ScheduleInputs={...blank,blocked:t=>t.id==='song-5',history:{events,epoch:'history-token'}};
 const r=row(recap),report=projectTextJob(r,data,now,true)!;
 assert.match(report.view.summary,/3 lượt · 2 bản thu/);
 assert.match(report.view.lines[0],/Sương 2/);
 assert.equal(projectTextJob(r,data,now,false)?.proof.stamp,report.proof.stamp);
 assert(!/Nắng|Sương|song-|event-|history-token/.test(JSON.stringify(buildScheduleOutput(r,data,now))));
 const projection=(changed:ListeningEvent[])=>projectTextJob(r,{...data,history:{events:changed,epoch:'history-token'}},now,true)!;
 const live=projection([{...events[0],listenedSec:115},...events.slice(1)]);
 assert.equal(live.proof.stamp,report.proof.stamp);assert.match(live.view.lines[0],/Sương 1/);
 assert.notEqual(projection(events.slice(1)).proof.stamp,report.proof.stamp);
 assert.notEqual(projection([{...events[0],id:'replacement'},...events.slice(1)]).proof.stamp,report.proof.stamp);
 assert.notEqual(projectTextJob(r,{...data,history:{events,epoch:'erased'}},now,false)?.proof.stamp,report.proof.stamp);
 assert.equal(projectTextJob(row({...recap,historyApproved:undefined}),data,now,true),undefined);
 assert.equal(projectTextJob(r,blank,now,true),undefined);
 assert.match(projection([]).view.summary,/Không có lượt nghe phù hợp/);
});
test('comparison uses validated metadata and refuses an ambiguous title or an unverified edition',()=>{
 const r=row({kind:'compare',query:'Live',versus:'Studio',instruction:'A vs B'});
 const a=sample(1,{title:'Nhà (Live)',isrc:'VNABC2612345'});
 const b=sample(2,{title:'Nhà (Studio)',isrc:'VNABC2654321',durationSec:240});
 const project=(...liked:Track[])=>projectTextJob(r,{...blank,liked},now,false)!;
 assert.match(project(a,b).view.summary,/Different recordings/);
 assert.match(project(a,b).view.lines[2],/0:50/);
 assert.match(project(a,b,{...a,id:'another'}).view.summary,/Not compared/);
 assert.match(project(a,{...b,isrc:undefined}).view.summary,/Not enough evidence/);
 assert.match(project(a).view.summary,/Not compared/);
 assert.notEqual(project(a,b).proof.stamp,project(a,{...b,title:'Khác (Studio)'}).proof.stamp);
});
test('an unavailable read does not falsely consume a run or starve independent tasks; prompt output is local data only',()=>{
 const r=row(note),broken={...row(recap),id:'other'};
 const out=runDueMusicSchedules([broken,r],now,j=>j===broken?null:build(j));
 assert.equal(out[0],broken);assert.equal(out[1].runs,1);assert.equal(out[1].receipt?.state,'ready');
 assert.deepEqual(out[1].receipt?.trackIds,[]);
 assert(!JSON.stringify(out[1].receipt).includes('cello'));
 assert.equal(projectTextJob(r,blank,now,true)?.view.lines[0],note.instruction);
 assert.equal(runDueMusicSchedules(out,now,j=>j===broken?null:assert.fail('duplicate')),out);
 assert.equal(scheduleHistoryHits(out,{range:'today'},now)[0].kind,'note');
 assert.equal(runDueMusicSchedules([{...out[1],paused:true}],now+day,build)[0].receipt?.result,undefined);
});
test('a revised task keeps identity, pause and accounting but retires old evidence; double save and stale goals cannot overlap',()=>{
 const [completed]=runDueMusicSchedules([row(note)],now,build),before={...completed,paused:true};
 const changed=reviseMusicSchedule(before,{...before,job:{...note,instruction:'Hỏi chuyện khác'}},now+1)!;
 assert(changed.paused&&changed.id===before.id&&changed.runs===1&&changed.history===before.history);
 assert.equal(changed.receipt,undefined);
 assert.equal(reviseMusicSchedule(before,{...before,time:'11:00'},now+1)?.receipt,before.receipt);
 assert.equal(matchingMusicSchedule([before],{...before,job:{instruction:note.instruction,kind:note.kind}},before.nextAt!),before);
 const sameJob=reviseMusicSchedule(before,{...before,time:'12:00',job:{instruction:note.instruction+'  ',kind:'note'}},now+1)!;
 assert.equal(projectTextJob(sameJob,blank,now,false)?.proof.stamp,before.receipt?.result?.stamp);
 assert(!matchingMusicSchedule([before],changed,before.nextAt!));
 assert(!previewScheduleChange(before,{goal:30},now+1));
});
test('offline return is not automatic consent. Only an explicit recovery within 24h creates a result and preserves the next date',()=>{
 const r=row(note);const [miss]=runDueMusicSchedules([r],now+60000,()=>assert.fail('replay'),now+30000);
 assert.equal(miss.receipt?.state,'missed');assert.equal(miss.runs,0);
 const at=now+90000,restored=recoverMissedSchedule(miss,at,buildScheduleOutput(r,blank,at)!)!;
 assert.equal(restored.receipt?.result?.asOf,at);
 assert.equal(restored.nextAt,miss.nextAt);assert.equal(restored.runs,0);
 assert(!recoverMissedSchedule(restored,at+1,build(r)!));
 assert(!recoverMissedSchedule(miss,now+2*day,build(r)!));
});
