// No device or provider required. Controlled jobs exercise scheduling,
// interruption and receipts independently from HTTP and React rendering.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OfflinePlan,assets,running,stoppable,needsRetry,ownsCopy,bulkRetryable,
  type Asset,type Result,type Work} from '../../src/services/download/offlinePlan';
import {transferLabel} from '../../src/components/download/transferLabel';
import type {DownloadedTrackMeta,Track} from '../../src/types/music';

const song=(id:string)=>({id,source:'itunes',artist:'same',title:'same',albumId:id} as Track);
const stored=(t:Track)=>({track:t,downloadedAt:1,localUri:'blob:'+t.id,audioCopy:'copy-'+t.id,sizeBytes:500} as DownloadedTrackMeta);
const turn=()=>new Promise<void>(ok=>setImmediate(ok));
const success=({task,part}:Work):DownloadedTrackMeta|Result=>part==='audio'?stored(task.track):part==='lyrics'?'timed':'done';
function gates(plan:OfflinePlan) {
  type Ticket=Work&{finish:(r?:Result|DownloadedTrackMeta)=>void};
  const jobs:Ticket[]=[];
  plan.setRunner(w=>new Promise(resolve=>{jobs.push({...w,finish:(r)=>resolve(r??success(w))});}));
  return jobs;
}

test('bounded independent lanes: wait for durable audio; no permit leaks; first failure survives a 520-track batch',async()=>{
  const plan=new OfflinePlan();
  const busy={audio:0,mv:0,lyrics:0,cover:0}, peak={...busy};
  const started=new Set<string>();
  let updates=0;
  const dispose=plan.subscribe(()=>updates++);
  for(let i=0;i<520;i++)assert.equal(plan.add(song('t'+i),assets,480),true);
  assert.equal(plan.list().length,520);
  assert.equal(plan.list(),plan.list());
  await turn();
  assert.equal(updates,1);
  dispose();
  plan.setRunner(async w=>{
    const {part,task}=w;
    const id=part+':'+task.track.id;
    assert.ok(!started.has(id));started.add(id);
    peak[part]=Math.max(peak[part],++busy[part]);
    if(part!=='audio')assert.equal(task.copy?.track.id,task.track.id);
    await Promise.resolve();
    busy[part]--;
    if(id==='audio:t0')throw Error('private stream URL');
    return success(w);
  });
  await turn();
  assert.deepEqual(peak,{audio:2,cover:2,lyrics:1,mv:1});
  assert.equal(started.size,520*4-3);
  assert.equal(plan.list().some(running),false);
  assert.deepEqual(plan.get('t0')?.parts,{audio:'failed',cover:'waiting',lyrics:'waiting',mv:'waiting'});
  assert.ok(plan.list().length<=500);
  assert.equal(JSON.stringify(plan.list()).includes('private stream URL'),false);
});

test('non-audio receipts do not unlock sidecars; failed audio retries the exact requested lanes',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan),a=song('rec');
  assert.equal(plan.add(a,['lyrics'],480),false);
  assert.equal(plan.add(a,['audio'],480,stored(a)),false);
  assert.equal(plan.add(a,['mv'],480,stored(song('alt'))),false);
  plan.add(a,assets,480);
  await turn();assert.equal(jobs.length,1);
  jobs[0].finish('done');await turn();
  assert.equal(plan.get(a.id)?.parts.audio,'failed');
  assert.ok(plan.retry(a.id));await turn();
  jobs[1].finish(stored(song('alt')));await turn();
  assert.equal(plan.get(a.id)?.parts.audio,'failed');
  plan.retry(a.id);await turn();
  jobs[2].finish();await turn();
  assert.deepEqual(jobs.slice(3).map(j=>j.part),['cover','lyrics','mv']);
  for(const j of jobs.slice(3))j.finish();
  await turn();
  assert.equal(needsRetry(plan.get(a.id)!),false);
  assert.equal(plan.retry(a.id),false);
});

test('single stalled MV cannot block lyrics, artwork or the next song; a retry never fetches saved bytes again',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan);
  for(const id of ['Studio','Live'])plan.add(song(id),['cover','lyrics','mv'],480,stored(song(id)));
  await turn();
  assert.deepEqual(jobs.map(j=>j.part),['cover','lyrics','mv','cover']);
  for(const j of jobs)if(j.part!=='mv')j.finish();
  await turn();assert.equal(jobs[4].part,'lyrics');jobs[4].finish('plain');
  jobs[2].finish('failed');await turn();
  assert.equal(jobs[5].task.track.id,'Live');jobs[5].finish();await turn();
  assert.ok(plan.retry('Studio',360));await turn();
  assert.equal(jobs[6].task.quality,360);
  assert.deepEqual(jobs.map(j=>j.part),['cover','lyrics','mv','cover','lyrics','mv','mv']);
  jobs[6].finish();await turn();
  assert.equal(plan.get('Live')?.parts.lyrics,'plain');
  assert.equal(plan.get('Studio')?.parts.lyrics,'timed');
});

test('a user stop wins over disconnect, queued work does not start, bulk retry does not undo that stop',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan);
  for(const id of ['A','B','C'])plan.add(song(id),['mv'],480);
  await turn();plan.stop('A');plan.interrupt();
  assert.ok(jobs[0].signal.aborted);
  jobs[0].finish('failed');await turn();
  assert.equal(plan.get('A')?.parts.mv,'cancelled');
  assert.equal(plan.get('B')?.parts.mv,'offline');
  assert.equal(plan.get('C')?.parts.mv,'offline');
  assert.equal(jobs.length,1);
  plan.list().forEach(t=>plan.retry(t.track.id,480,true));await turn();
  assert.equal(jobs[1].task.track.id,'B');jobs[1].finish();await turn();
  assert.equal(jobs[2].task.track.id,'C');jobs[2].finish();await turn();
  assert.equal(plan.retry('A'),true);await turn();jobs[3].finish();await turn();
  assert.equal(plan.list().every(t=>t.parts.mv==='done'),true);
});

test('Wi-Fi fallback stops video only; committed audio survives; no obsolete callback can overwrite the retry',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan);
  plan.add(song('A'),assets,480);await turn();
  jobs[0].finish();await turn();
  plan.stop('A','mv','wifi');
  jobs[1].finish();jobs[2].finish();jobs[3].finish('cancelled');await turn();
  assert.deepEqual(plan.get('A')?.parts,{audio:'done',lyrics:'timed',cover:'done',mv:'wifi'});
  plan.retry('A');await turn();jobs[3].committing();
  assert.equal(plan.get('A')?.parts.mv,'busy');
  jobs[4].committing();plan.interrupt();
  assert.equal(jobs[4].signal.aborted,false);
  assert.equal(stoppable(plan.get('A')!),false);
  jobs[4].finish();await turn();
  assert.equal(plan.get('A')?.parts.mv,'done');
  plan.forget('A');assert.equal(plan.get('A'),undefined);
});

test('one ID: attaching audio to a running Player save (and vice versa) neither duplicates nor mixes editions',async()=>{
  for(const videoFirst of [true,false]){
    const plan=new OfflinePlan(),jobs=gates(plan);
    const a=song('A'), first:Asset=videoFirst?'mv':'audio', second:Asset=videoFirst?'audio':'mv';
    const add=(t:Track,p:Asset)=>plan.add(t,[p],480,undefined,p==='mv');
    assert.ok(add(a,first));await turn();
    plan.forget(a.id);assert.ok(plan.get(a.id));
    assert.ok(!add(a,first));assert.ok(!add({...a,albumId:'B'},second));
    assert.ok(add(a,second));await turn();
    jobs[0].finish();await turn();jobs[1].finish();await turn();
    assert.deepEqual(jobs.map(j=>j.part),[first,second]);
    const task=plan.get('A')!;
    assert.equal(task.fromPlayer,true);
    assert.ok(ownsCopy(task,stored(a)));
    assert.ok(!ownsCopy(task,{...stored(a),downloadedAt:2}));
    assert.ok(!ownsCopy(task,undefined));
  }
});

test('unavailable MV stays parked until explicitly revisited; bulk retry of a different failed asset does not touch it',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan),a=song('A');
  plan.add(a,['lyrics','mv'],480,stored(a));await turn();
  jobs[0].finish('failed');jobs[1].finish('none');await turn();
  assert.ok(bulkRetryable(plan.get(a.id)!));
  plan.retry('A',480,true);await turn();
  assert.equal(jobs.length,3);
  assert.equal(jobs[2].part,'lyrics');jobs[2].finish();await turn();
  assert.ok(!bulkRetryable(plan.get(a.id)!));assert.ok(needsRetry(plan.get(a.id)!));
});

test('progress is measured, not time-based, and never implies that writing an index succeeded',()=>{
  const label=(received:number,total:number,phase='loading')=>transferLabel({phase,received,total},true);
  assert.equal(label(0,0),'Đang tải…');
  assert.equal(label(32000,0),'32 KB đã tải');
  assert.equal(label(12000,24000),'50% · 12 KB / 24 KB');
  assert.equal(label(24000,24000,'saving'),'Đang lưu…');
  assert.equal(label(0,0,'finding'),'Đang tìm nguồn…');
});

test('a changed pick while queued or writing cancels only that MV and requires a new explicit action',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan);
  plan.add(song('A'),['mv'],480);plan.add(song('B'),['mv'],480);await turn();
  plan.changeVideo('B','exact',false);
  assert.equal(plan.get('B')?.parts.mv,'picked');
  plan.changeVideo('A',null,false);
  assert.ok(jobs[0].signal.aborted);jobs[0].finish('cancelled');await turn();
  assert.equal(plan.get('A')?.parts.mv,'excluded');
  assert.equal(needsRetry(plan.get('A')!),false);assert.equal(jobs.length,1);
  assert.ok(!plan.retry('B',480,true));assert.ok(plan.retry('B'));await turn();
  assert.equal(jobs[1].task.track.id,'B');jobs[1].finish();await turn();
  plan.changeVideo('B','already-local',true);
  assert.equal(plan.get('B')?.parts.mv,'done');
  assert.equal(jobs.length,2);
});

test('the explicit Save Video action must not retry other failed parts of the same recording', async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan);
  plan.add(song('A'),['lyrics','mv'],480,stored(song('A')));await turn();
  jobs[0].finish('failed');jobs[1].finish('none');await turn();
  plan.changeVideo('A','chosen',false);
  assert.ok(plan.requestVideo('A',480));await turn();
  assert.deepEqual(jobs.map(j=>j.part),['lyrics','mv','mv']);
  jobs[2].finish();await turn();
  assert.deepEqual(plan.get('A')?.parts,{lyrics:'failed',mv:'done'});
});

import {pulseAfter,quiet} from '../../src/components/download/offlinePulse';
test('the island waits for selected parts, drops old receipts on retry and never counts a broken video as saved',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan);
  let pulse=quiet;
  const read=()=>pulse=pulseAfter(pulse,plan.list());
  for(const id of ['a','b'])plan.add(song(id),['audio','mv'],480);
  await turn();assert.equal(read().active,2);assert.equal(pulse.part,'audio');
  jobs[0].finish();jobs[1].finish();await turn();
  assert.equal(read().active,2);assert.equal(pulse.part,'mv');assert.equal(pulse.seq,1);
  jobs[2].finish('failed');await turn();
  assert.equal(read().active,1);assert.equal(pulse.rows.length,2);assert.equal(pulse.attention,1);
  jobs[3].finish();await turn();assert.equal(read().active,0);assert.equal(pulse.attention,1);
  plan.retry('a');await turn();assert.equal(read().seq,2);assert.equal(pulse.rows.length,1);
  jobs[4].finish();await turn();assert.equal(read().active,0);assert.equal(pulse.attention,0);
  plan.forget('a');assert.equal(read().rows.length,0);
});

test('automatic cover repair follows ownership, refreshes receipts, and leaves stopped covers alone',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan),a=stored(song('a'));
  const repaired={...a,artworkLocalUri:'blob:cover'};
  plan.add(a.track,['cover'],480,a);
  await turn();assert.equal(plan.holdsArtwork(a),true);
  jobs[0].finish('offline');await turn();
  assert.equal(plan.holdsArtwork(a),false);
  plan.artworkSaved({...repaired,audioCopy:'replacement'});
  assert.equal(plan.get('a')?.parts.cover,'offline');
  plan.artworkSaved(repaired);
  assert.equal(plan.get('a')?.parts.cover,'done');
  plan.add(a.track,['cover'],480,a);await turn();
  plan.stop('a');jobs[1].finish('failed');await turn();
  assert.equal(plan.holdsArtwork(a),true);
  assert.equal(plan.holdsArtwork({...a,audioCopy:'replacement'}),false);
  assert.equal(plan.get('a')?.parts.cover,'cancelled');
});

test('clearing saved lyrics removes only the lyric receipt while the MV finishes',async()=>{
  const plan=new OfflinePlan(), jobs=gates(plan);
  plan.add(song('t'),['lyrics','mv'],480,stored(song('t')));
  plan.add(song('kept'),['lyrics'],480,stored(song('kept')));
  await turn();
  jobs.find(j=>j.part==='lyrics')!.finish();
  await turn();
  assert.equal(plan.get('t')?.parts.lyrics,'timed');
  jobs.find(j=>j.part==='lyrics'&&j.task.track.id==='kept')!.finish();
  await turn();
  assert.equal(plan.get('kept')?.parts.lyrics,'timed');
  plan.forgetSavedLyrics(['t']);
  assert.equal(plan.get('t')?.parts.lyrics,undefined);
  assert.equal(plan.get('kept')?.parts.lyrics,'timed');
  jobs.find(j=>j.part==='mv')!.finish();
  await turn();
  assert.deepEqual(plan.get('t')?.parts,{mv:'done'});
});

test('transport retries keep each requested MV limit even when the new default is higher',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan);
  plan.add(song('oldA'),['mv'],480);
  plan.add(song('oldB'),['mv'],720);
  await turn();
  plan.interrupt();jobs[0].finish('failed');await turn();
  assert.equal(plan.get('oldA')?.parts.mv,'offline');
  assert.equal(plan.get('oldB')?.parts.mv,'offline');
  assert.ok(plan.retry('oldA',1080,true));
  assert.ok(plan.retry('oldB',1080,true));
  await turn();
  assert.equal(jobs[1].task.quality,480);
  jobs[1].finish();await turn();
  assert.equal(jobs[2].task.quality,720);
  jobs[2].finish();await turn();
});

test('unavailable quality is kept out of a batch; a named single-video retry can change the cap',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan),a=song('limited');
  plan.add(a,['mv'],480);
  await turn();jobs[0].finish('quality');await turn();
  assert.ok(needsRetry(plan.get(a.id)!));
  assert.ok(!bulkRetryable(plan.get(a.id)!));
  assert.equal(plan.retry(a.id,1080,true),false);
  assert.ok(plan.retry(a.id,1080));
  await turn();
  assert.equal(jobs[1].task.quality,1080);
  jobs[1].finish();await turn();
});

test('retry just the MV while lyrics are still running, without refetching the song or other parts',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan),a=song('companions');
  plan.add(a,['cover','lyrics','mv'],480,stored(a));
  await turn();
  assert.deepEqual(jobs.map(j=>j.part),['cover','lyrics','mv']);
  jobs[0].finish();jobs[2].finish('offline');await turn();
  assert.ok(plan.retry(a.id,undefined,false,'mv'));
  assert.equal(plan.retry(a.id,undefined,false,'mv'),false);
  await turn();
  assert.deepEqual(jobs.map(j=>j.part),['cover','lyrics','mv','mv']);
  assert.equal(jobs[3].task.quality,480);
  jobs[3].finish();jobs[1].finish();await turn();
  assert.deepEqual(plan.get(a.id)?.parts,{cover:'done',lyrics:'timed',mv:'done'});
});

test('retrying a video by itself may not bypass uncommitted audio',async()=>{
  const plan=new OfflinePlan(),jobs=gates(plan),a=song('awaitingAudio');
  plan.add(a,['audio','mv'],480);
  await turn();plan.interrupt();jobs[0].finish('failed');await turn();
  assert.equal(plan.retry(a.id,undefined,false,'mv'),false);
  assert.deepEqual(plan.get(a.id)?.parts,{audio:'offline',mv:'offline'});
});
