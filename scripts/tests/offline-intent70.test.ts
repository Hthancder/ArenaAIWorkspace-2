// Simulate two independent process lifetimes over the same storage. No network.
import assert from 'node:assert/strict';
import test from 'node:test';
import {OfflinePlan,needsRetry,running,type OfflineJournal,type Result,type Work} from '../../src/services/download/offlinePlan';
import {newCopy} from '../../src/services/download/downloadRecord';
import type {DownloadedTrackMeta,Track} from '../../src/types/music';

const song=(id:string, extras:Partial<Track>={}):Track=>({id,source:'itunes',title:'Studio',
  artist:'Mèo',durationSec:120,albumId:'album-'+id,isrc:'TEST'+id,artworkUrl:'https://art.invalid/private',...extras});
const audio=(track:Track):DownloadedTrackMeta=>({track,audioCopy:newCopy(),downloadedAt:Date.now(),
  localUri:'file:///device/private/original.mp3',sizeBytes:800_000,qualityLabel:'FLAC'});
const turn=()=>new Promise<void>(resolve=>setImmediate(resolve));
type Disk = {raw:string|null};
function box(disk:Disk, downloads:Record<string,DownloadedTrackMeta>={}, extras:Partial<OfflineJournal>={}):OfflineJournal {
  return {
    read:async()=>disk.raw,write:async raw=>{disk.raw=raw;return true;},
    find:id=>downloads[id],inspect:async()=>undefined,currentVideo:()=>undefined,...extras,
  };
}

test('cold boot restores paused sections, reconnect does not start a request; explicit MV-only retry ignores lyrics', async()=>{
  const disk:Disk={raw:null}, row=audio(song('A')), downloads={A:row};
  const old=new OfflinePlan();
  await old.connectJournal(box(disk,downloads));
  old.setRunner(async({part,signal})=>{
    if(part==='mv'||part==='cover')return new Promise<Result>(ok=>signal.addEventListener('abort',()=>ok('cancelled')));
    return 'failed';
  });
  assert(old.add(row.track,['cover','lyrics','mv'],480,row));
  await turn();
  assert.equal(old.get('A')?.parts.lyrics,'failed');
  assert.equal(old.get('A')?.parts.mv,'busy');
  const coldDisk={raw:disk.raw};
  old.interrupt();
  const cold=new OfflinePlan();
  const jobs:Work[]=[];
  cold.setRunner(async job=>{jobs.push(job);return 'done'});
  await cold.connectJournal(box(coldDisk,downloads));
  await turn();
  assert.equal(jobs.length,0);
  assert(cold.holdsArtwork(row));
  assert.deepEqual(cold.get('A')?.parts,{cover:'paused',lyrics:'failed',mv:'paused'});
  assert(cold.retry('A',360,false,'mv'));
  await turn();
  assert.deepEqual(jobs.map(j=>j.part),['mv']);
  assert.equal(jobs[0].task.copy,row);
  assert.equal(jobs[0].task.quality,360);
  assert.equal(cold.get('A')?.parts.lyrics,'failed');
  assert.equal(cold.get('A')?.parts.cover,'paused');
});

test('user stop is not revived and a complete or forgotten row is pruned on disk', async()=>{
  const disk:Disk={raw:null}, row=audio(song('A'));
  const old=new OfflinePlan();
  await old.connectJournal(box(disk,{A:row}));
  old.setRunner(async({part,signal})=>part==='lyrics'?'failed':new Promise<Result>(ok=>signal.addEventListener('abort',()=>ok('cancelled'))));
  old.add(row.track,['lyrics','mv'],480,row);
  await turn();
  old.stop('A','mv');
  await turn();
  const cold=new OfflinePlan();
  await cold.connectJournal(box(disk,{A:row}));
  assert.deepEqual(cold.get('A')?.parts,{lyrics:'failed'});
  cold.forget('A');
  await turn();
  assert.deepEqual(JSON.parse(disk.raw!).intents,[]);
  cold.setRunner(async()=> 'timed');
  cold.add(row.track,['lyrics'],480,row);
  await turn();
  assert.deepEqual(cold.get('A')?.parts,{lyrics:'timed'});
  assert.deepEqual(JSON.parse(disk.raw!).intents,[]);
});

test('skip missing, replaced and ambiguous owners without touching local media',async()=>{
  const disk:Disk={raw:null}, track=song('A'), row=audio(track);
  const old=new OfflinePlan();
  await old.connectJournal(box(disk,{A:row}));
  old.add(track,['mv','cover'],480,row);
  await turn();
  assert.equal(JSON.parse(disk.raw!).intents[0].owner.copy,row.audioCopy);
  const raw=disk.raw;
  for(const live of [undefined,audio(track),{...row,ambiguousLegacy:true}]){
    const cold=new OfflinePlan();
    await cold.connectJournal(box({raw},live?{A:live}:{},{inspect:async()=>{throw Error('not local owner')}}));
    assert.equal(cold.get('A'),undefined);
  }
});

test('exact prospective owner rescues only companion work after audio index commit, never writes or restarts audio',async()=>{
  const disk:Disk={raw:null}, track=song('A'), row=audio(track);
  const old=new OfflinePlan();
  await old.connectJournal(box(disk));
  let receipt:string|null=null;
  old.setRunner(async({committing})=>{
    await committing(row);
    receipt=disk.raw;
    return 'failed';
  });
  old.add(track,['audio','cover','lyrics','mv'],480);
  await turn();
  assert.equal(JSON.parse(receipt!).intents[0].pendingOwner.copy,row.audioCopy);
  const cold=new OfflinePlan(), seen:Work[]=[];
  cold.setRunner(async job=>{seen.push(job);return 'failed'});
  await cold.connectJournal(box({raw:receipt},{A:{...row,artworkLocalUri:'blob:real-cover'}},{
    inspect:async (task,part)=>part==='lyrics'?'edited':undefined,
  }));
  await turn();
  assert.equal(seen.length,0);
  assert.deepEqual(cold.get('A')?.parts,{audio:'done',cover:'done',lyrics:'edited',mv:'paused'});
  assert(cold.retry('A'));
  await turn();
  assert.deepEqual(seen.map(j=>j.part),['mv']);
  const stale=new OfflinePlan();
  await stale.connectJournal(box({raw:receipt},{A:{...row,audioCopy:newCopy()}}));
  assert.equal(stale.get('A'),undefined);
  const pre=new OfflinePlan();
  await pre.connectJournal(box({raw:receipt}));
  assert.equal(pre.get('A')?.parts.audio,'paused');
  assert.equal(pre.retry('A',480,false,'mv'),false);
  assert(!running(pre.get('A')!));
});

test('durable minimal metadata and manual pick fencing preserve local selection',async()=>{
  const disk:Disk={raw:null}, live=audio(song('A',{streamUrl:'https://signed.invalid/SECRET',
    mvId:'vid_video',localIdentity:'record-generation'}));
  const old=new OfflinePlan();
  await old.connectJournal(box(disk,{A:live},{currentVideo:()=> 'old_studio'}));
  old.add(live.track,['mv','cover','lyrics'],480,live,true);
  await turn();
  assert(!/private|SECRET|signed.invalid|streamUrl|localUri|fromPlayer|headers/.test(disk.raw!));
  const cold=new OfflinePlan();
  await cold.connectJournal(box({raw:disk.raw},{A:live},{currentVideo:()=> 'new_live'}));
  assert.equal(cold.get('A')?.parts.mv,'picked');
  const no=new OfflinePlan();
  await no.connectJournal(box({raw:disk.raw},{A:live},{currentVideo:()=> null}));
  assert.equal(no.get('A')?.parts.mv,'excluded');
  const evicted=new OfflinePlan();
  await evicted.connectJournal(box({raw:disk.raw},{A:live},{inspect:async(_,part)=>part==='lyrics'?'timed':'done'}));
  assert.deepEqual(evicted.get('A')?.parts,{cover:'paused',lyrics:'timed',mv:'done'});
  const seed=new OfflinePlan(), raw:Disk={raw:null};
  await seed.connectJournal(box(raw));
  seed.add(song('B',{streamUrl:'https://signed.invalid/SECRET'}),['audio','cover','lyrics'],480);
  await turn();
  assert(!raw.raw!.includes('SECRET'));
  const unavailable=new OfflinePlan();
  await unavailable.connectJournal(box(raw));
  assert.equal(unavailable.get('B'),undefined);
});

test('pending warm start cannot replace an explicit new same-ID action, unsupported schema is not overwritten',async()=>{
  const disk:Disk={raw:null}, row=audio(song('A'));
  const old=new OfflinePlan();
  await old.connectJournal(box(disk,{A:row}));
  old.add(row.track,['lyrics'],480,row);
  await turn();
  const cold=new OfflinePlan();
  const first=cold.connectJournal(box(disk,{A:row}));
  cold.add(row.track,['cover'],480,row);
  await first;
  assert.deepEqual(cold.get('A')?.parts,{cover:'queued'});
  const newer:Disk={raw:'{"version":2,"intents":[]}'};
  const future=new OfflinePlan();
  await future.connectJournal(box(newer));
  future.add(song('B'),['mv'],480);
  await turn();
  assert.equal(newer.raw,'{"version":2,"intents":[]}');
});

test('quota failure detaches journal writes, but does not strand foreground transfers',async()=>{
  let writes=0;
  const store=box({raw:null},{},{write:async()=>{writes++;return false;}});
  const p=new OfflinePlan();
  await p.connectJournal(store);
  p.setRunner(async()=> 'failed');
  p.add(song('A'),['mv'],480);
  p.add(song('B'),['mv'],480);
  await turn();
  assert.equal(writes,1);
  assert(p.list().every(needsRetry));
});

test('a stalled journal write cannot block foreground tasks indefinitely',async()=>{
  const disk:Disk={raw:null};
  const plan=new OfflinePlan();
  const calls:string[]=[];
  let finished!:()=>void;
  const done=new Promise<void>(resolve=>{finished=resolve});
  await plan.connectJournal(box(disk,{},{write:()=>new Promise(()=>{})}));
  plan.setRunner(async({task})=>{calls.push(task.track.id);finished();return 'none'});
  plan.add(song('A'),['mv'],480);
  assert.deepEqual(calls,[]);
  await done;
  assert.deepEqual(calls,['A']);
  assert.equal(disk.raw,null);
});

test('forget only the deleted sidecar; both parked and active cases preserve other work',async()=>{
  const disk:Disk={raw:null}, row=audio(song('A'));
  const old=new OfflinePlan();
  await old.connectJournal(box(disk,{A:row}));
  old.add(row.track,['mv','lyrics','cover'],480,row);
  await turn();
  const parked=new OfflinePlan();
  await parked.connectJournal(box({raw:disk.raw},{A:row}));
  assert(parked.forgetPart('A','mv'));
  assert.deepEqual(parked.get('A')?.parts,{cover:'paused',lyrics:'paused'});
  let stopping=false;
  old.setRunner(async({part,signal})=>{
    if(part==='mv')return new Promise<Result>(ok=>signal.addEventListener('abort',()=>{
      stopping=true;ok('cancelled');
    }));
    return part==='lyrics'?'timed':'failed';
  });
  await turn();
  assert.equal(old.get('A')?.parts.mv,'busy');
  assert(old.forgetPart('A','mv'));
  await turn();
  assert(stopping);
  assert.deepEqual(old.get('A')?.parts,{lyrics:'timed',cover:'failed'});
  assert(!JSON.parse(disk.raw!).intents[0].parts.mv);
});

test('boot inspection shares a deadline across the whole queue and never trusts an unverified receipt',async()=>{
  const rows=Array.from({length:16},(_,i)=>audio(song('A'+i)));
  const files=Object.fromEntries(rows.map(row=>[row.track.id,row]));
  const disk:Disk={raw:null}, old=new OfflinePlan();
  await old.connectJournal(box(disk,files));
  for(const row of rows)old.add(row.track,['lyrics','mv'],480,row);
  await turn();
  let inspected=0;
  const cold=new OfflinePlan();
  let network=0;
  cold.setRunner(async()=>{network++;return 'failed'});
  await cold.connectJournal(box(disk,files,{inspect:()=>{inspected++;return new Promise(()=>{});}}));
  assert.equal(cold.list().length,16);
  assert(cold.list().every(row=>row.parts.lyrics==='paused'&&row.parts.mv==='paused'));
  assert(inspected>=1&&inspected<=16);
  assert.equal(network,0);
});
