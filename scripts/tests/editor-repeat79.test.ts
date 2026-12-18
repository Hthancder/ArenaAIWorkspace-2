import assert from 'node:assert/strict';
import {test} from 'node:test';
import {lrcRows,lrcStamp,lrcStampTimes,splitEveryRepeat,splitRepeats} from '../../src/services/lyrics/lrcEdit';

function old(text:string){
  for(;;){
    const row=lrcRows(text).find(r=>r.stamps>1);
    if(!row)return text;
    text=splitRepeats(text,row.line);
  }
}

test('batch split preserves old exact output even with out-of-order starts, notes, tied times and word ends',()=>{
  const raw=['[ar:Ai đó]','[x-opaque:đừng sửa]',
    '[00:08][00:02]<00:08.10>Mưa <00:08.8>đêm<00:09.2>',
    'chưa đặt giờ','[00:02][00:06][00:23]{agent:b}{bg}<00:02.10>Ừ<00:03.1>',
    '[00:04]Trước ở dòng sau','','[00:04][00:07]Một câu',
    '[00:05][00:06]Dòng kề','[offset:-250]'].join('\n');
  assert.equal(splitEveryRepeat(raw),old(raw));
  assert.deepEqual(lrcStampTimes('[00:02.30][01:06.270]Có lời <01:07.1>chữ'),[2.3,66.27]);
});

test('splitting a session with many repeats is one edit and untouched text remains byte-for-byte',()=>{
  const raw='[ar:Tập hát]\n'+Array.from({length:125},(_,i)=>
    lrcStamp(i*.25)+lrcStamp(51+i*.25)+'{agent:a}Câu '+i+'\n   Chưa đặt '+i).join('\n')+'\n[x-note: giữ nguyên ]';
  const output=splitEveryRepeat(raw);
  assert.equal(output,old(raw));
  assert.equal(splitEveryRepeat(output),output);
  assert.equal(lrcRows(output).length,375);
  assert.equal(output.split('\n').filter(row=>row.startsWith('[x-note:')).join(''), '[x-note: giữ nguyên ]');
});


test('many authored positions with millisecond ties do not change original relative order',()=>{
  let seed=7939;
  const rand=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(let batch=0;batch<24;batch++){
    const stamp=()=>lrcStamp(rand(9002)/1000);
    const fixture=Array.from({length:20},(_,i)=>i%5===0?'[hs-note_'+i+': không đổi ]':
      i%7===0?' Chưa đặt '+i:stamp()+(i%3?stamp():'')+(i%4?stamp():'')+' Câu '+i).join('\n');
    assert.equal(splitEveryRepeat(fixture),old(fixture),'fixture '+batch);
  }
});
