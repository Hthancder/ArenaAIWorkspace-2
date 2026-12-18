import assert from 'node:assert/strict';
import test from 'node:test';
import {previewLyricRange as p} from '../../src/services/lyrics/lyricRangeShift';
const data='[ar:Hello]\r\n[00:00.15] first\r\n[foo: [00:02.1]]\n [01:59.950][02:59:999]  <01:59.951>Xin  👋  \runtimed\n[02:01.001] last\n[02:03.33]outside\r\n';
test('one bounded operation preserves mixed endings, metadata, precision, repeated tags and private text',()=>{
 const r=p(data,'2','3','+0,100');assert.ok(r.ok);assert.equal(r.value.count,2);
 assert.equal(r.value.next,data.replace('01:59.950','02:00.050').replace('02:59:999','03:00:099').replace('01:59.951','02:00.051').replace('02:01.001','02:01.101'));assert.equal(r.value.source,data);
});
test('invalid bounds/offset/word underflow/overflow never return a partial mutation',()=>{
 for(const [a,b,d] of [['0','2','.5'],['1','8','1'],['3','2','1'],['1','2','0'],['1','2','2.0009'],['1','2','-600']])assert.equal(p(data,a,b,d).ok,false);
 assert.deepEqual(p('[00:09.2]<00:00.001>hi','1','1','-.01'),{ok:false,reason:'underflow'});
 assert.deepEqual(p('[999:59.999]hi','1','1','.001'),{ok:false,reason:'overflow'});
});
test('2,000 timed lines: edit last two only',()=>{
 const text=Array.from({length:2000},(_,i)=>`[01:01.123]L${i+1}`).join('\r\n');const r=p(text,'1999','2000','-.021');assert.ok(r.ok);
 assert.equal(r.value.next,text.replace('[01:01.123]L1999','[01:01.102]L1999').replace('[01:01.123]L2000','[01:01.102]L2000'));
});
