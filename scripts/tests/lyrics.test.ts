// Pure tests for the lyrics timing workflow.
//   npx tsx scripts/tests/lyrics.test.ts

import assert from 'node:assert/strict';
import { applyTaps } from '../../src/services/lyrics/tapBatch';
import { lrcRows, nextUntimedRow, parseLrcLine } from '../../src/services/lyrics/lrcEdit';

const rows = lrcRows('[00:01.00]first\n[00:08.00]second\nthird\n[00:20.00]fourth\nfifth');
assert.equal(
  nextUntimedRow(rows, 1),
  2,
  'choose the next unfinished line after the current playhead'
);
assert.equal(nextUntimedRow(rows, 3), 4, 'choose a newly added line near the end');
assert.equal(nextUntimedRow(rows, 4), 2, 'wrap only after no unfinished lines remain ahead');
assert.equal(
  nextUntimedRow(lrcRows('[00:01.00]all timed'), 0),
  -1,
  'all-timed lyrics have no target'
);

const tapped = applyTaps(
  'Hold this note',
  [
    { k: 'word', line: 0, i: 0, t: 1 },
    { k: 'hold', line: 0, i: 0, t: 1.8 },
    { k: 'word', line: 0, i: 1, t: 2 },
  ],
  5
);
const parsed = parseLrcLine(tapped.text);
assert.equal(parsed.time, 1, 'the first tap sets the line start');
assert.equal(parsed.words?.[0]?.start, 1, 'the held word keeps its press-in time');
assert.equal(parsed.words?.[0]?.end, 1.8, 'release writes the long-note end');
assert.equal(parsed.words?.[1]?.start, 2, 'the next word retains its own tap time');

console.log('✓ sync resumes at the next unfinished lyric after the playhead and wraps when needed');
console.log('✓ holding the tap pad writes the word end without disturbing adjacent word timing');
