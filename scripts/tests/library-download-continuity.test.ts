import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectionCursor, occurrenceForPlayback, shuffledTracks } from '../../src/services/library/listeningQueue';
import { coverBytes, downloadBytes, missingCoverBatch } from '../../src/services/download/downloadLibrary';
import type { DownloadedTrackMeta, Track } from '../../src/types/music';

const song = (id: string) => ({ id, source: 'itunes', title: 'Same title' } as Track);
const a = song('a'), b = song('b');
const rows = [a, b, a];

test('A, B, A: only one active occurrence, no guess after filtering, reorder or source change', () => {
  const queue = rows.map(t => ({ ...t }));
  assert.equal(collectionCursor(rows, queue, 0), 0);
  assert.equal(collectionCursor(rows, queue, 2), 2);
  assert.equal(collectionCursor([a, a, b], queue, 0), -1);
  assert.equal(collectionCursor([a], queue, 2), -1);
  assert.equal(collectionCursor(rows, [a], 0), -1);
  assert.equal(collectionCursor([b], queue, 1), 0);
  assert.equal(collectionCursor(rows, [{ ...b, source: 'local' }], 0), -1);
  assert.equal(collectionCursor(rows, [], 0), -1);
});

test('Tapping a repeated reference points exactly to that index, without mutating the playlist', () => {
  const second = occurrenceForPlayback(rows, 2);
  assert.equal(second.list.indexOf(second.track), 2);
  assert.equal(rows[0], rows[2]);
  assert.deepEqual(second.list, rows);
  assert.equal(occurrenceForPlayback(rows, 0).list, rows);
  const shuffled = shuffledTracks(Object.freeze(rows));
  assert.notEqual(shuffled, rows);
  assert.deepEqual(shuffled.map(t => t.id).sort(), ['a', 'a', 'b']);
});

const item = (n: number): DownloadedTrackMeta => ({
  track: song('t' + n), qualityLabel: 'WAV', sizeBytes: 100, localUri: 'file:///a.wav', downloadedAt: n,
});

test('Storage, selected size and deletion use the same count including only existing artwork', () => {
  const old = { ...item(1), artworkBytes: 15 };
  assert.equal(coverBytes(old), 0);
  assert.equal(downloadBytes(old), 100);
  assert.equal(downloadBytes({ ...old, artworkLocalUri: 'blob:reloaded' }), 115);
  assert.equal(downloadBytes({ ...old, artworkLocalUri: 'file:///a.png', artworkBytes: -1 }), 100);
  assert.equal(downloadBytes({ ...old, sizeBytes: NaN }), 0);
  assert.equal(downloadBytes(undefined), 0);
});

test('Repairs remain scoped, bounded and retryable, even if an entire first batch lacks artwork', () => {
  const candidates = Array.from({ length: 25 }, (_, i) => item(i));
  const attempts = new Map<string, number>();
  const first = missingCoverBatch(candidates, attempts);
  assert.equal(first.length, 12);
  first.forEach((d, i) => attempts.set(d.track.id, i + 1));
  const second = missingCoverBatch(candidates, attempts);
  assert.deepEqual(second, candidates.slice(12, 24));
  assert.deepEqual(missingCoverBatch(first.slice(2, 3), attempts), [first[2]]);
  assert.deepEqual(missingCoverBatch([{ ...item(3), artworkLocalUri: 'blob:local' }], attempts), []);
  assert.deepEqual(missingCoverBatch([], attempts), []);
});
