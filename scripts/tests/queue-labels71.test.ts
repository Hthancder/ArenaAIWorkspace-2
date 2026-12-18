import assert from 'node:assert/strict';
import test from 'node:test';
import {queueLabels} from '../../src/services/playback/queueLabels';
import type {Track} from '../../src/types/music';

const song=(id:string, change:Partial<Track>={}):Track=>({
 id,title:'Mưa trên hiên',artist:'An Nhiên',album:'Mùa mưa',source:'itunes',
 artworkUrl:'',durationSec:111,releaseYear:2012,...change,
});

test('retains exact occurrence positions and distinguishes identical labels by known year and length',()=>{
 const rows=[song('a'),song('b',{releaseYear:2024,durationSec:119}),song('a')];
 const {indexed,repeated}=queueLabels(rows);
 assert.equal(rows.length,3);
 assert(repeated.has('mua tren hien'));
 assert.deepEqual(indexed.map(r=>[r.edition,r.duplicate]),[['2012 · 1:51',true],['2024 · 1:59',false],['2012 · 1:51',true]]);
 assert.deepEqual(indexed.flatMap((r,i)=>r.text.includes('2024')&&r.text.includes('1:59')?[i]:[]),[1]);
});
test('estimate, live stream, absent or invalid facts do not invent an edition or searchable runtime',()=>{
 const {indexed}=queueLabels([song('a',{releaseYear:NaN,durationEstimated:true}),
  song('b',{releaseYear:undefined,isLive:true}),song('c',{releaseYear:2024,durationSec:4509}),
  song('d',{album:'Phòng thu',releaseYear:2012,durationSec:111})]);
 assert.deepEqual(indexed.map(r=>[r.edition,r.duplicate]),[['',true],['',true],['2024 · 1:15:09',false],['',false]]);
 for(const r of indexed.slice(0,2)){
  assert(!r.text.includes('2012'));
  assert(!r.text.includes('1:51'));
 }
 assert(indexed[2].text.includes('1:15:09'));
});
test('identical complete facts still show an ordinal, not a guessed recording type',()=>{
 const {indexed}=queueLabels([song('a'),song('b')]);
 assert.deepEqual(indexed.map(r=>[r.edition,r.duplicate]),[['',true],['',true]]);
});
