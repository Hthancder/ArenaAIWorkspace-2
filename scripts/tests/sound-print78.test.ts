import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mixPrint,printFor} from '../../src/services/artwork/soundPrint';
import {lyricRail} from '../../src/services/lyrics/lyricRail';
import type {LyricLine} from '../../src/types/music';

test('recording sleeves are deterministic, bounded and independent of list ordering',()=>{
  const ids=Array.from({length:400},(_,i)=>'Bên kia hồ 🎧 '+i);
  const set=ids.map(printFor);
  assert.deepEqual(ids.reverse().map(printFor),set.slice().reverse());
  assert.equal(new Set(set.map(s=>s.colors[0])).size,8);
  assert.equal(new Set(set.map(s=>s.scene)).size,3);
  for(const p of set){
    assert.ok(p.sun>p.radius&&p.horizon>p.radius);
    assert.ok(p.colors.every(c=>/^#[0-9A-F]{6}$/i.test(c)));
  }
  assert.equal(new Set(Object.values(mixPrint).map(k=>printFor(k).colors[0])).size,5);
});
const sample:LyricLine={id:'a',text:'Nắng',startSec:2,endSec:4};
test('lyric marks follow a delay, clear at line ends and exclude estimated entries',()=>{
  const delayed=lyricRail([sample],1,10,360);
  assert.equal(delayed,lyricRail([{...sample,startSec:3,endSec:5}],0,10,360));
  assert.ok(delayed.startsWith('M108.0 2v20M113.4 7v10'));
  assert.equal(delayed.split('M').length-1,20);
  assert.equal(lyricRail([{...sample,estimated:true}],0,10,360),'');
  assert.equal(lyricRail([{...sample,text:'  '}],0,10,360),'');
  assert.equal(lyricRail([sample],-5,10,360),'');
});
test('duets, intro, outro and malformed dimensions do not create bogus strokes',()=>{
  assert.equal(lyricRail([sample,{...sample,isBackground:true}],0,20,400),lyricRail([sample],0,20,400));
  for(const n of [NaN,Infinity,0,-1]){
    assert.equal(lyricRail([sample],0,n,300),'');
    assert.equal(lyricRail([sample],0,10,n),'');
  }
  assert.equal(lyricRail([sample],0,10,90),'');
  assert.equal(lyricRail([{...sample,endEstimated:true}],0,20,360).split('M').length-1,60);
  assert.ok(lyricRail([sample],0,4,8000).split('M').length<=161);
});
