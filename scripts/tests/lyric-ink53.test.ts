import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inkFrame, makeInkTimeline } from '../../src/services/lyrics/lyricInk';
import type { LyricWord } from '../../src/types/music';

function word(text:string,startSec:number,endSec:number,joined=false):LyricWord {
  return {text,startSec,endSec,joined};
}

test('the ink timeline retains exact spelling, spaces and joined punctuation',()=>{
  const m=makeInkTimeline([word('Nghe',2,2.5),word('này',3,4,true),word('!',4,4.5)]);
  assert.equal(m.full,'Nghe này!');
  assert.equal(inkFrame(m,0).shown,0);
  assert.equal(inkFrame(m,2.13).shown,2);
  assert.equal(inkFrame(m,2.8).shown,'Nghe '.length);
  assert.equal(inkFrame(m,20).shown,m.full.length);
  assert.equal(inkFrame(m,20).next,Infinity);
});

test('a decomposed Vietnamese mark and an emoji sequence are never cut into pieces',()=>{
  const vietnamese='o\u031b\u0301',emoji='👩🏽‍🎤', text=vietnamese+emoji;
  const m=makeInkTimeline([word(text,1,3)]);
  for(let t=.9;t<4;t+=.007)
    assert.ok([0,vietnamese.length,text.length].includes(inkFrame(m,t).shown));
  assert.equal(m.full,text);
});

test('latest binary search handles rewind, overlapping timings, and end without polling',()=>{
  const m=makeInkTimeline([word('Tình',1,3.5),word('ơi',2,2.18),word('này',4,5)]);
  assert.ok(m.edges.every((x,i)=>!i||x.at>m.edges[i-1].at));
  const last=inkFrame(m,6);
  assert.equal(last.next,Infinity);
  assert.ok(inkFrame(m,2).shown<last.shown);
  assert.ok(inkFrame(m,2).next>2);
});

test('long imported words and invalid timings do not create unbounded tiny steps',()=>{
  const s='a'.repeat(3800);
  const m=makeInkTimeline([word(s,NaN,Infinity),word('余',1,1.05)]);
  assert.ok(m.edges.length<8);
  assert.equal(m.full,s+' 余');
  assert.equal(inkFrame(m,10).next,Infinity);
});
