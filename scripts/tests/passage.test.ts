import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {foldLyric,indexPassages,lyricAt,lyricTarget,matchingPassages,parsePassageTime} from '../../src/services/lyrics/passage';
const lines=[
  {id:'a',text:'Đoạn đầu',startSec:1,endSec:5},
  {id:'b',text:'Đường về, bên hiên',startSec:8,romanization:'way back'},
  {id:'c',text:'Đêm mưa',startSec:12,romanization:'rainy evening'},
  {id:'d',text:'Đường về bên hiên',startSec:15},
];

test('accept explicit clock only, no accidental end seek or lyric-number conversion',()=>{
  for(const [q,v] of [['0:00',0],[' 1:03 ',63],['60:09',3609],['1:02:03',3723]] as const)
    assert.equal(parsePassageTime(q,3800),v);
  for(const q of ['1:','0:1','0:60','01:60:01','0:12:3','1:02:03','09:00'])
    assert.equal(parsePassageTime(q,540),'invalid');
  for(const q of ['1979','01','Lúc 12:30'])assert.equal(parsePassageTime(q,3800),undefined);
});
test('two lines can form one search result, repeated lines and romanization stay distinct',()=>{
  const index=indexPassages(lines);
  const hits=(s:string)=>matchingPassages(index,foldLyric(s)).map(m=>m.i);
  assert.deepEqual(hits('DUONG ve,  BEN   HIEN'),[1,3]);
  assert.deepEqual(hits('bên Hiên, Đêm'),[1]);
  assert.deepEqual(hits('back rainy'),[1]);
  assert.deepEqual(hits('đêm mưa'),[2]);
  assert.deepEqual(hits(''),[]);
});
test('drag and lyric picker agree across offsets, rests, estimated timings and duets',()=>{
  assert.equal(lyricAt(lines,.2,1.5),undefined);
  assert.equal(lyricAt(lines,9.5,1.5),lines[1]);
  assert.equal(lyricAt(lines,5,0),undefined);
  assert.equal(lyricAt(lines,10,-2),lines[2]);
  assert.equal(lyricAt(lines,55,0),undefined);
  assert.equal(lyricTarget(lines[0],true,-1.5,18),0);
  assert.equal(lyricTarget(lines[1],true,1.5,18),9.5);
  assert.equal(lyricTarget(lines[1],true,1.5,9),undefined);
  assert.equal(lyricTarget(lines[2],false,0,30),undefined);
  const backing={...lines[3],isBackground:true};
  assert.equal(lyricAt([...lines,backing],15,0),lines[3]);
  const partial={...lines[3],estimated:true};
  assert.equal(lyricAt([partial],15,0),undefined);
  assert.equal(lyricTarget(partial,true,0,100),undefined);
});
