import test from 'node:test';
import assert from 'node:assert/strict';
import {shiftAllTimes, shiftLrcTimes} from '../../src/services/lyrics/lrcEdit';
test('global shifts preserve raw framing, metadata, repeated and word timestamps and signed clamps', () => {
 const raw='[x-opaque:keep]\r\n  [00:01.235][01:59:990]   <00:01.235>Xin <00:01.777>chào  \r\n[00:10.345]x';
 assert.equal(shiftAllTimes(raw,.1),'[x-opaque:keep]\r\n  [00:01.335][02:00:090]   <00:01.335>Xin <00:01.877>chào  \r\n[00:10.445]x');
 assert.equal(shiftAllTimes('[00:00.050]a',-.1),'[00:00.000]a');
 assert.equal(shiftAllTimes('[00:02]a',.05),'[00:02.05]a');
});
test('selected row shifts in milliseconds without rewriting neighbouring rows',()=>{
 assert.equal(shiftLrcTimes('[00:01.235]<00:01.777>one\n[00:10.345]two',0,.1,false),'[00:01.335]<00:01.877>one\n[00:10.345]two');
});
