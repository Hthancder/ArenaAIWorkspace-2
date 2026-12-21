import assert from 'node:assert/strict';
import test from 'node:test';
import type { DownloadedTrackMeta } from '../../src/types/music';
import { currentDownloadCopies, mergeDownloadChanges, sameAudio } from '../../src/services/download/downloadRecord';
import { filterDownloaded, indexDownloadedSearch, projectDownloadSelection,
  toggleDownloadScope } from '../../src/services/download/downloadsScope';

const track = (id: string, title: string, artist: string, album: string, folder: string): DownloadedTrackMeta => ({
  track: { id, title, artist, album, artworkUrl: '', source: 'itunes', durationSec: 22 },
  localUri: 'blob:' + id, folder, downloadedAt: 123, sizeBytes: 100, qualityLabel: 'WAV',
});
const a = track('a', 'Đường về nhà', 'Khánh Hạ', 'Tháng tư', 'Mưa cuối hạ');
const b = track('b', 'Những ngày xưa', 'Lam Sương', 'Góc hiên', 'Mưa cuối hạ');
const c = track('c', 'Ở lại', 'Khánh Hạ', 'Góc hiên', 'Nghe đêm');
const rows = [a,b,c];
const index = indexDownloadedSearch(rows);

test('R47 local download search folds accents, covers compound terms, and preserves order', () => {
  assert.deepEqual(filterDownloaded(rows, index, ' DA\u0300Y   '), []);
  assert.deepEqual(filterDownloaded(rows, index, '  mưa cuối hạ '), [a,b]);
  assert.deepEqual(filterDownloaded(rows, index, 'duong ve nha'), [a]);
  assert.deepEqual(filterDownloaded(rows, index, 'goc hien KhaNh  hA'), [c]);
  assert.deepEqual(filterDownloaded(rows, index, 'lam mua'), [b]);
  assert.equal(filterDownloaded(rows, index, ''), rows);
});

test('R47 select/deselect results leaves hidden picks scoped to their exact copies', () => {
  const previouslyPicked = new Map([[c.track.id, c]]);
  const visible = filterDownloaded(rows, index, 'mua cuoi ha');
  assert.deepEqual(projectDownloadSelection(rows, visible, previouslyPicked), { matching: [], hidden: 1 });
  const selected = toggleDownloadScope(previouslyPicked, visible);
  assert.deepEqual(projectDownloadSelection(rows, visible, selected), { matching: [a,b], hidden: 1 });
  assert.deepEqual(toggleDownloadScope(selected, visible), previouslyPicked);
  const changed = { ...c, downloadedAt: c.downloadedAt + 1 };
  assert.ok(!sameAudio(c, changed));
  assert.deepEqual(projectDownloadSelection([a,b,changed], visible, selected), { matching: [a,b], hidden: 0 });
});

test('R47 commit retains the opening snapshot across exact repairs, but cannot retarget a replaced or moved copy', () => {
  const updated = { ...b, artworkLocalUri: 'blob:current-cover' };
  assert.deepEqual(currentDownloadCopies({ a, b: updated }, ['a', 'b'], rows.slice(0,2)), [a,updated]);
  const replaced = { ...b, downloadedAt: b.downloadedAt + 1 };
  assert.equal(currentDownloadCopies({ a, b: replaced }, ['a','b'], [a,b]), null);
  assert.equal(currentDownloadCopies({ a, b }, ['a','b'], [a]), null);
  const inDifferentFolder = { ...b, folder: c.folder };
  assert.ok(sameAudio(b, inDifferentFolder));
  assert.equal(currentDownloadCopies({ a, b: inDifferentFolder }, ['a','b'], [a,b], a.folder), null);
  const unchanged = { a, b: inDifferentFolder };
  assert.equal(mergeDownloadChanges(unchanged, [
    { kind: 'remove', expected: a, insideFolder: a.folder },
    { kind: 'remove', expected: b, insideFolder: a.folder },
  ]), null);
  assert.deepEqual(unchanged, { a, b: inDifferentFolder });
  assert.deepEqual(mergeDownloadChanges({ a, b: updated, c }, [
    { kind: 'remove', expected: b, insideFolder: a.folder },
  ]), { a, c });
});
