import {test} from 'node:test';
import assert from 'node:assert/strict';
import {beginRail,moveRail,railTime} from '../../src/components/player/precisionRail';

test('horizontal drag stays direct and off-axis changes preserve the current anchor',()=>{
  let state=beginRail(.25);
  const at=(x:number,y:number)=>state=moveRail(state,x,y,200,120);
  assert.equal(at(50,9).ratio,.5);
  assert.equal(at(50,51).fine,false);
  assert.equal(at(50,58).ratio,.5);
  assert.equal(at(50,58).fine,true);
  assert.equal(at(90,44).ratio*120,64);
  assert.equal(at(10,50).ratio*120,56);
  assert.equal(at(10,28).ratio*120,56);
  assert.equal(at(10,28).fine,false);
  assert.ok(Math.abs(at(50,12).ratio*120-80)<1e-6);
});

test('short tracks, recordings longer than an hour, track ends and invalid samples',()=>{
  for(const duration of [20,120,4620,7200]){
    const held=moveRail(beginRail(.5),0,-58,320,duration);
    assert.equal(held.fine,true);
    const moved=moveRail(held,-40,-61,320,duration);
    assert.ok(Math.abs((.5-moved.ratio)*duration - Math.min(duration/32,4))<1e-6);
    assert.equal(moveRail(moved,NaN,0,320,duration),moved);
    assert.equal(moveRail(moved,12,0,0,duration),moved);
    assert.equal(moveRail(moved,12,0,320,Infinity),moved);
    const start=moveRail(held,-100000,-58,320,duration);
    assert.equal(start.ratio,0);
    assert.ok(moveRail(start,-99999,-58,320,duration).ratio>0);
    const end=moveRail(held,100000,-58,320,duration);
    assert.equal(end.ratio,1);
    assert.ok(moveRail(end,99999,-58,320,duration).ratio<1);
  }
  assert.equal(railTime(72,false,true),'01:12');
  assert.equal(railTime(3600),'1:00:00');
  assert.equal(railTime(3599.5,true),'59:59.5');
  assert.equal(railTime(7291.75,true),'2:01:31.7');
  assert.equal(railTime(-1),'0:00');
  assert.equal(railTime(NaN),'0:00');
});
