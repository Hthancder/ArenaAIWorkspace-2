// Real PlaybackClock/LyricClock with a controlled wall clock and no native player.
const test = require('node:test');
const assert = require('node:assert/strict');
const mod = require('node:module'), original = mod._load;
mod._load = function(name,...args) {
  if(name==='../appActivity') return {AppActivity:{isActive:()=>true}};
  if(name==='../perfProbe') return {perfCount:()=>{},perfOn:()=>false};
  return original.call(this,name,...args);
};
const {PlaybackClock: clock}=require('../../src/services/audio/playbackClock.ts');
const {LyricClock,runLyricClock}=require('../../src/services/lyrics/lyricClock.ts');
mod._load=original;

test('paused rate changes and backward seeks never move the lyric playhead forward', t=>{
  let now=1;
  t.mock.method(Date,'now',()=>now);
  clock.set(10);
  let stop=runLyricClock([1,10],0,()=>false);
  assert.equal(LyricClock.get(),1);
  now+=4500;clock.setRate(.5);
  assert.equal(clock.get(),10);
  clock.set(9.7);
  assert.equal(LyricClock.get(),0);
  clock.set(10.2);stop();
  stop=runLyricClock([1,10.5],0,()=>true);
  assert.equal(LyricClock.get(),0,'new track cannot inherit previous highlighted line');
  stop();
});

test('live lyric boundaries account for rate and stop scheduling on stall',t=>{
  let now=1000, job=null;
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'setTimeout',(fn,delay)=>job={fn,delay});
  t.mock.method(global,'clearTimeout',()=>{job=null;});
  clock.set(20);
  clock.setRate(2,20);
  const stop=runLyricClock([10,20.55,20.95,21.3],0,()=>true);
  assert.equal(Math.round(job.delay),204); // (20.55 - 0.15 - 20) / 2 + 4 ms
  clock.setRate(1,20.2);
  assert.equal(clock.get(),20.2);
  assert.equal(Math.round(job.delay),204);
  now+=204;job.fn();
  assert.equal(LyricClock.get(),1);
  assert.equal(Math.round(job.delay),400);
  now+=1150;job.fn();
  assert.equal(job,null);
  stop();
});

test('timely natural cues animate, while an adjacent scrub and paused restore only update the score',t=>{
  let now=1000;
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'setTimeout',()=>1);
  t.mock.method(global,'clearTimeout',()=>{});
  clock.setRate(1,0);
  clock.set(0);
  const stop=runLyricClock([1,4,8],0,()=>true);
  now+=1110;clock.set(1.11);
  assert.equal(LyricClock.get(),0);
  assert.equal(LyricClock.liveCue(),true);
  now+=100;clock.set(3.9);
  assert.equal(LyricClock.get(),1);
  assert.equal(LyricClock.liveCue(),false,'single-line scrub may not replay a natural entrance');
  now+=3960;clock.set(7.86);
  assert.equal(LyricClock.get(),2);
  assert.equal(LyricClock.liveCue(),true);
  stop();
});
