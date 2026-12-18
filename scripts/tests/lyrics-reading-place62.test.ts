import test from 'node:test';
import assert from 'node:assert/strict';
import { currentReadingPlace, readingLineAt, readScrollOffset, type LyricReadingPlace } from '../../src/services/lyrics/readingPlace';
import type { LyricsData } from '../../src/types/music';

const lyrics:LyricsData={trackId:'song-x',provider:'User',synced:true,wordSynced:false,
  lines:[0,17,42].map((startSec,i)=>({id:'lyric-'+i,text:i===0?'Intro':'Refrain',startSec}))};

test('a reading place belongs to the exact stored lyric revision and listening occurrence',()=>{
  const place:LyricReadingPlace={lyrics,token:8,index:2,within:null};
  assert.equal(currentReadingPlace(place,lyrics,8),place);
  assert.equal(currentReadingPlace(place,lyrics,9),undefined);
  assert.equal(currentReadingPlace(place,{...lyrics},8),undefined);
  assert.equal(currentReadingPlace({...place,index:3},lyrics,8),undefined);
  assert.equal(currentReadingPlace(place,null,8),undefined);
});

test('the measured first visible line retains its own repeat and partial offset',()=>{
  const tops=[8,28,95,149,201,815];
  const top=(i:number)=>tops[i];
  assert.deepEqual(readingLineAt(tops.length,121,top),{index:2,within:26});
  assert.deepEqual(readingLineAt(tops.length,815,top),{index:5,within:0});
  assert.deepEqual(readingLineAt(tops.length,0,top),{index:0,within:-8});
  assert.equal(readingLineAt(tops.length,121,i=>i===2?undefined:top(i)),undefined);
  assert.equal(readingLineAt(tops.length,NaN,top),undefined);
});

test('restoring into a shorter reflow does not fall into the next line',()=>{
  assert.equal(readScrollOffset(90,26,62),116);
  assert.equal(readScrollOffset(90,26,18),107);
  assert.equal(readScrollOffset(4,-8,18),0);
});

test('a long lyric read never scans every measured row during a scroll',()=>{
  let lookups=0;
  const place=readingLineAt(4096,28231,i=>{lookups++;return i*13;});
  assert.deepEqual(place,{index:2171,within:8});
  assert.ok(lookups<=14,`unexpectedly measured ${lookups} rows`);
});
