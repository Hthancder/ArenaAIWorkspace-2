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

import {batchWordTiming, lineEndOf, lrcRows, parseLrcLine, editWords, distributeWords, setLineWords, lrcStamp} from '../../src/services/lyrics/lrcEdit';
import {fileOffsetSec, lrcTime} from '../../src/services/lyrics/lyricWords';
import {lyricsFromText} from '../../src/services/lyrics/lyricsService';

test('raw file offset, millisecond minute boundary, repeated cues and timed words agree', () => {
  assert.equal(fileOffsetSec('\uFEFF[offset:-1700]'), -1.7);
  assert.equal(fileOffsetSec('a line about [offset:+1999]'), 0);
  assert.equal(lrcStamp(59.999), '[00:59.999]');
  assert.equal(lrcTime(59.9998), '01:00.00');
  const text = '[offset:+100]\r\n[00:59.999][01:30.111]{agent:v2}<00:59.999>Về <01:00.765>nhà<01:01.246>';
  const lines = lyricsFromText(text, 120)!.lines;
  assert.deepEqual(lines.map(line => Math.round(line.startSec*1000)), [59899,90011]);
  assert.deepEqual(lines[0].words?.map(w => Math.round(w.startSec*1000)), [59899,60665]);
  assert.equal(lines[0].agent, 'v2');
});

test('whole-song word tools use the next distinct start without altering hand-timed lines', () => {
  const manual = '[00:16.998]<00:16.998>Dòng <00:17.235>tay';
  const words = ['[ar:Ca sĩ]', '[00:08.235]Lên đồi', '[00:04.000]Dưới biển', '[00:04.005]Nhớ nhung', manual, 'chưa đặt giờ', ''];
  const input = words.join('\n');
  const rows = lrcRows(input);
  let expected = input;
  rows.forEach((row,i) => {
    if (row.time === null || row.wordTimed || row.wordCount < 2) return;
    const end = lineEndOf(rows,i,54);
    const computed = distributeWords(editWords(parseLrcLine(words[row.line])), row.time, end, 'length');
    expected = setLineWords(expected,row.line,computed,end);
  });
  const result = batchWordTiming(input,54,'estimate');
  assert.equal(result.count,3);
  assert.equal(result.text,expected);
  assert.equal(result.text.split('\n')[4],manual);
  const crlf = batchWordTiming(words.join('\r\n'),54,'estimate');
  assert.equal(crlf.text,expected.replace(/\n/g,'\r\n'));
  assert.equal(batchWordTiming(crlf.text,54,'estimate').count,0);
  assert.equal(batchWordTiming(crlf.text,54,'clear').count,4);
});
