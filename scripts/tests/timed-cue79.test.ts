import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timedCueAt,timedCueSpans} from '../../src/services/lyrics/timedCue';
import {lyricRail} from '../../src/services/lyrics/lyricRail';
import type {LyricLine} from '../../src/types/music';

const cue=(id:string,startSec:number,endSec?:number,fields:Partial<LyricLine>={}):LyricLine=>
  ({id,text:id,startSec,endSec,...fields});

test('lead survives an overlapping harmony and the harmony end, without inventing a tail',()=>{
  const lead=cue('lead',12,29), other=cue('harmony',15,20,{isBackground:true});
  const lines=[other,lead];
  assert.deepEqual(timedCueSpans(lines),[{start:12,end:29,line:lead}]);
  for(const t of [12,17,20,24,28.999])assert.equal(timedCueAt(lines,t,0),lead);
  assert.equal(timedCueAt(lines,29,0),undefined);
  assert.equal(timedCueAt(lines,30,1.5),lead);
  assert.equal(timedCueAt(lines,27,-2),undefined);
  assert.equal(timedCueSpans(lines),timedCueSpans(lines));
});

test('a second lead can sing out and yield back, backing-only lines show only where they last',()=>{
  const a=cue('a',2,10), b=cue('b',4,6), c=cue('c',8,12,{isBackground:true});
  const lines=[a,b,c];
  assert.deepEqual(timedCueSpans(lines).map(s=>[s.start,s.end,s.line.id]),[[2,4,'a'],[4,6,'b'],[6,10,'a'],[10,12,'c']]);
  assert.equal(timedCueAt(lines,4,0),b);
  assert.equal(timedCueAt(lines,6,0),a);
  assert.equal(timedCueAt(lines,10,0),c);
  assert.equal(timedCueAt(lines,12,0),undefined);
});

test('fallback ends wait for a real entrance or break, using the twelve-second upper bound',()=>{
  const lead=cue('lead',2,50,{endEstimated:true});
  const bg=cue('bg',4,9,{isBackground:true});
  const divider=cue('rest',11,14,{text:'♪ •'});
  const unknown=cue('unknown',6,8,{estimated:true});
  const lines=[lead,bg,unknown,divider];
  assert.equal(timedCueAt(lines,9,0),lead);
  assert.equal(timedCueAt(lines,11,0),undefined);
  assert.equal(timedCueAt([lead,bg],15,0),undefined);
  assert.equal(timedCueAt([cue('bad',NaN,2)],1,0),undefined);
  assert.equal(timedCueAt(lines,20,Infinity),undefined);
});
test('short words get an actual position notch, gaps stay quiet and resume is not a new onset',()=>{
  const short=cue('short',36.3,36.47);
  assert.match(lyricRail([short],0,120,300),/^M90\.8 2v20$/);
  const a=cue('one',2,8), b=cue('two',4,6), ignored=cue('not timed',10,15,{estimated:true});
  const path=lyricRail([a,b,ignored],0,12,240);
  assert.equal(path.match(/2v20/g)?.length,2);
  assert.match(path,/M40\.0 2v20/);
  assert.match(path,/M80\.0 2v20/);
  assert.doesNotMatch(path,/M120\.0 2v20/);
  assert.equal(lyricRail([short],-37,120,300),'');
});

test('an explicit unassigned rest stops a caption; a backing-only marker does not',()=>{
  const lead=cue('Chờ tiếng nhạc',2,22);
  const end=cue('rest',13,17,{text:'♪'});
  const harmonyRest={...end,isBackground:true,agent:'b'};
  assert.equal(timedCueAt([lead,harmonyRest],14,0),lead);
  assert.equal(timedCueAt([lead,end],13,0),undefined);
  assert.equal(timedCueAt([lead,end],12.9,0),lead);
  assert.match(lyricRail([lead,end],0,24,240),/^M20\.0 2v20/);
});
