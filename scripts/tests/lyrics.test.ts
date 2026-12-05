// Pure tests for the lyrics timing workflow.
//   npx tsx scripts/tests/lyrics.test.ts

import assert from 'node:assert/strict';
import { applyTaps } from '../../src/services/lyrics/tapBatch';
import { createLyricsDraftStore } from '../../src/services/lyrics/lyricsDrafts';
import { beginLyricsEditSession, isLyricsEditorActive } from '../../src/services/lyrics/editingSession';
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

async function testDraftPersistence() {
  const data = new Map<string, string>();
  const store = createLyricsDraftStore({
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => { data.set(key, value); },
    removeItem: async (key) => { data.delete(key); },
  });
  await Promise.all([store.save('song/one', '[00:01.00]early edit'), store.save('song/one', '[00:02.00]latest edit')]);
  assert.equal(await store.load('song/one'), '[00:02.00]latest edit', 'serialized writes retain the latest timing draft');
  await store.save('song/two', 'separate song');
  assert.equal(await store.load('song/two'), 'separate song', 'drafts are isolated per track');
  await store.clear('song/one');
  assert.equal(await store.load('song/one'), null, 'saving lyrics clears their draft');
}

function testEditorSession() {
  const endOne = beginLyricsEditSession('track-1');
  const endTwo = beginLyricsEditSession('track-1');
  assert.equal(isLyricsEditorActive('track-1'), true);
  endOne();
  endOne();
  assert.equal(isLyricsEditorActive('track-1'), true, 'one pane cannot clear a second active owner');
  endTwo();
  assert.equal(isLyricsEditorActive('track-1'), false);
}

void (async () => {
  await testDraftPersistence();
  testEditorSession();
  console.log('✓ lyrics drafts survive editor remounts and persist the latest edit per track');
  console.log('✓ open lyrics editors hold end-of-track auto-advance until they close');
  console.log('✓ sync resumes at the next unfinished lyric after the playhead and wraps when needed');
  console.log('✓ holding the tap pad writes the word end without disturbing adjacent words');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
