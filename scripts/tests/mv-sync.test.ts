import assert from 'node:assert/strict';
import test from 'node:test';
import { createMvSync } from '../../src/services/video/mvSync';

function rig() {
  const sync = createMvSync();
  let time = 0;
  const seeks:number[] = [], rates:number[] = [];
  const player = {
    duration:120, playing:true, status:'readyToPlay' as 'loading' | 'readyToPlay',
    play(){this.playing=true;}, pause(){this.playing=false;},
    get currentTime(){return time;}, set currentTime(value:number){seeks.push(value);},
    get playbackRate(){return rates.at(-1) ?? 1;}, set playbackRate(r:number){rates.push(r);},
  };
  const tick = (now:number, audio:number, opts:Partial<Parameters<typeof sync>[1]>={}) =>
    sync(player,{now,audio,rate:1,shift:0,moving:true,nudge:false,...opts});
  return {player,tick,seeks,rates,advance:(t:number)=>{time=t;}};
}
test('one seek across a 5s network stall, resync once ready',()=>{
  const r=rig();
  r.tick(0,30);
  r.player.status='loading';
  for(let i=1;i<=20;i++) r.tick(i*250,30+i/4);
  assert.equal(r.seeks.length,1);
  r.player.status='readyToPlay';
  r.tick(5250,35.25);
  assert.equal(r.seeks.length,2);
});
test('suppress duplicate seeks, but honour a new manual scrub during loading',()=>{
  const r=rig();
  r.tick(0,30); r.tick(250,30.25,{nudge:true}); r.tick(500,30.5);
  r.player.status='loading'; r.tick(750,70);
  assert.deepEqual(r.seeks,[30.15,70.15]);
});
test('negative MV shift holds the first frame until the song catches up',()=>{
  const r=rig();
  for(let i=0;i<16;i++)r.tick(i*250,i/4,{shift:-4});
  assert.equal(r.player.playing,false); assert.deepEqual(r.seeks,[]);
  r.tick(4000,4,{shift:-4});assert.equal(r.player.playing,true);
});
test('paused offset does not restart playback or change rate',()=>{
  const r=rig();r.advance(10);r.tick(0,10,{moving:false});
  r.tick(20,10,{moving:false,shift:.1,rate:.75});
  assert.deepEqual(r.seeks,[10.1]);assert.deepEqual(r.rates,[]);assert.equal(r.player.playing,false);
});
test('follow temporary audio speed with gentle drift correction and hysteresis',()=>{
  const r=rig();
  r.advance(10.15);r.tick(0,10,{rate:.75});
  r.advance(10.28);r.tick(250,10.1875,{rate:.75});
  r.advance(10.38);r.tick(500,10.375,{rate:.75});
  assert.deepEqual(r.rates,[.75*.97,.75]);assert.deepEqual(r.seeks,[]);
});
test('normal 60 second run has no correction writes',()=>{
  const r=rig();
  for(let i=0;i<=240;i++){r.advance(i/4);r.tick(i*250,i/4);}
  assert.deepEqual(r.rates,[]);assert.deepEqual(r.seeks,[]);
});
test('recover stuck ready player and hold the end of a shorter video',()=>{
  const r=rig();r.advance(9.9);
  for(let i=0;i<9;i++)r.tick(i*250,10);
  assert.equal(r.seeks.length,1);
  r.advance(119.9);r.tick(3000,125);
  assert.equal(r.player.playing,false);assert.equal(r.seeks.length,1);
});
test('a single fine paused scrub updates the still once even while loading',()=>{
  const r=rig();r.advance(8);r.tick(0,8,{moving:false});
  r.player.status='loading';
  r.tick(20,8.24,{moving:false});
  r.tick(60,8.24,{moving:false});
  assert.deepEqual(r.seeks,[8.24]);
  assert.deepEqual(r.rates,[]);
  assert.equal(r.player.playing,false);
});
