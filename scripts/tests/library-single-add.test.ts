import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Playlist, Track } from '../../src/types/music';
import {
  applyPlaylistAdd, existingPlaylistTarget, newPlaylistTarget, playlistAddMessage,
} from '../../src/services/library/playlistSingleAdd';
import { cleanLegacySeedPlaylist } from '../../src/services/library/legacyDemoContent';
import { createPlaylistOwner } from '../../src/services/storage/playlistMutations';

const studio: Track = { id: 'itunes-1', source: 'itunes', title: 'Chiều trên hồ', artist: 'Hạ Lam',
  artworkUrl: 'studio.jpg', album: 'Bản thu', albumId: 'a', durationSec: 210 };
const live: Track = { ...studio, id: 'itunes-2', albumId: 'b', album: 'Live' };
const third: Track = { ...studio, id: 'itunes-3' };
const base: Playlist = { id: 'pl-1', name: 'Mở nắng', createdAt: 25, updatedAt: 100,
  trackIds: [studio.id], tracks: [studio], coverUrl: 'custom.png', creator: 'Hạ' };
const chart = { ...base, chartSource: { cc: 'VN', genre: null, syncedAt: 98 } };
function fixture(rows: Playlist[] = [base]) {
  const db = { rows: structuredClone(rows), writes: [] as Playlist[][], changes: 0,
    fault: 'none' as 'none' | 'before' | 'after' | 'lost' | 'changed' };
  const owner = createPlaylistOwner(async run => run(), async () => {
    if (db.writes.length && db.fault === 'lost') throw Error('read failed');
    return structuredClone(db.rows);
  }, async next => {
    db.writes.push(structuredClone(next));
    if (db.fault === 'before') return false;
    db.rows = structuredClone(next);
    if (db.fault === 'changed') db.rows[0].createdAt++;
    if (db.fault !== 'none') throw Error('write failed or acknowledgement lost');
    return true;
  });
  owner.subscribe(() => { db.changes++; });
  return { db, owner };
}

test('membership is the exact recording, not title, duration, source or stale index', async () => {
  const { db, owner } = fixture([{ ...base, trackIds: [live.id] }]);
  const target = existingPlaylistTarget(base);
  assert.equal((await applyPlaylistAdd(owner, target, studio)).kind, 'duplicate');
  assert.equal(db.writes.length, 0);
  const result = await applyPlaylistAdd(owner, target, [live, studio, live]);
  assert.equal(result.kind, 'added');
  assert.ok(result.kind === 'added' && result.count === 1);
  assert.deepEqual(db.rows[0].tracks, [studio, live]);
  assert.deepEqual(db.rows[0].trackIds, [studio.id, live.id]);
  assert.equal(db.rows[0].coverUrl, 'custom.png');
  assert.equal(db.changes, 1);
});

test('serialized simultaneous adds preserve fresh title, ordering, repeats and other playlists', async () => {
  const fresh = { ...base, name: 'Đã đổi tên', tracks: [studio, studio], trackIds: [studio.id, studio.id] };
  const untouched = { ...base, id: 'another' };
  const { db, owner } = fixture([untouched, fresh]);
  const target = existingPlaylistTarget(base);
  const results = await Promise.all([live, live, third].map(t => applyPlaylistAdd(owner, target, t)));
  assert.deepEqual(results.map(r => r.kind), ['added', 'duplicate', 'added']);
  assert.equal(db.writes.length, 2);
  assert.deepEqual(db.rows[0], untouched);
  assert.equal(db.rows[1].name, fresh.name);
  assert.deepEqual(db.rows[1].tracks, [studio, studio, live, third]);
  assert.match(playlistAddMessage(results[0], true), /Đã đổi tên/);
});

test('deleted, replaced, system and newly followed playlists cannot receive a stale action', async () => {
  const target = existingPlaylistTarget(base);
  for (const rows of [[], [{ ...base, id: 'different' }], [{ ...base, createdAt: 26 }],
    [{ ...base, isSystem: true }], [chart], [{ ...base, tracks: [null as unknown as Track] }]]) {
    const { db, owner } = fixture(rows);
    const result = await applyPlaylistAdd(owner, target, live);
    assert.equal(result.kind, rows[0]?.id === base.id ? 'changed' : 'missing');
    assert.equal(db.writes.length, 0);
    assert.deepEqual(db.rows, rows);
  }
});

test('chart follows until a real append commits; failed and duplicate receipts never claim detachment', async () => {
  const { db, owner } = fixture([chart]);
  const target = existingPlaylistTarget(chart);
  const dup = await applyPlaylistAdd(owner, target, studio);
  assert.equal(dup.kind, 'duplicate');
  assert.equal(db.writes.length, 0);
  db.fault = 'before';
  const failed = await applyPlaylistAdd(owner, target, live);
  assert.equal(failed.kind, 'failed');
  for (const result of [dup, failed]) assert.doesNotMatch(playlistAddMessage(result, true), /Đã thêm|dừng tự cập nhật/);
  assert.deepEqual(db.rows, [chart]);
  assert.equal(db.changes, 0);
  db.fault = 'none';
  const added = await applyPlaylistAdd(owner, target, live);
  assert.ok(added.kind === 'added' && added.detached);
  assert.match(playlistAddMessage(added, true), /dừng tự cập nhật/);
  assert.equal(db.rows[0].chartSource, undefined);
  assert.equal(db.changes, 1);
});

test('new + selected recordings = one write; never an empty intermediate, including lost acknowledgments', async () => {
  for (const mode of ['none', 'before', 'after', 'lost', 'changed'] as const) {
    const { db, owner } = fixture();
    db.fault = mode;
    const target = newPlaylistTarget('  Một mình ');
    const first = await applyPlaylistAdd(owner, target, [studio, live, studio]);
    const expected = { none: 'added', before: 'failed', after: 'added', lost: 'unknown', changed: 'unknown' }[mode];
    assert.equal(first.kind, expected);
    assert.equal(db.writes.length, 1);
    assert.deepEqual(db.writes[0][0].tracks, [studio, live]);
    assert.equal(db.writes[0][0].name, 'Một mình');
    assert.equal(db.changes, expected === 'added' ? 1 : 0);
    db.fault = 'none';
    const next = await applyPlaylistAdd(owner, target, [studio, live]);
    assert.equal(next.kind, mode === 'before' ? 'added' : mode === 'changed' ? 'changed' : 'duplicate');
    assert.equal(db.rows.length, 2);
    assert.deepEqual(db.rows[1], base);
  }
});

test('explicit empty creation keeps metadata and stable identity across retries, never from empty Add', async () => {
  const { db, owner } = fixture([]);
  const target = newPlaylistTarget('Nhạc học bài');
  const details = { description: 'Mỗi sáng', creator: 'Hạ Lam' };
  assert.equal((await applyPlaylistAdd(owner, target, [])).kind, 'failed');
  assert.equal((await applyPlaylistAdd(owner, newPlaylistTarget('  '), studio)).kind, 'failed');
  assert.equal((await applyPlaylistAdd(owner, existingPlaylistTarget(base), null)).kind, 'failed');
  assert.equal(db.writes.length, 0);
  db.fault = 'before';
  assert.equal((await applyPlaylistAdd(owner, target, null, details)).kind, 'failed');
  assert.equal(db.rows.length, 0);
  db.fault = 'none';
  assert.equal((await applyPlaylistAdd(owner, target, null, details)).kind, 'added');
  assert.equal((await applyPlaylistAdd(owner, target, null, details)).kind, 'duplicate');
  assert.equal((await applyPlaylistAdd(owner, target, null, { creator: 'Someone else' })).kind, 'changed');
  assert.equal(db.rows.length, 1);
  assert.deepEqual(db.rows[0].tracks, []);
  assert.equal(db.rows[0].creator, details.creator);
  assert.equal(db.rows[0].description, details.description);
});

test('a human title is not proof of demo content on restart', async () => {
  const { db, owner } = fixture([]);
  const target = newPlaylistTarget('Đêm Hà Nội Chill · tháng Mười');
  await applyPlaylistAdd(owner, target, studio);
  const playlist = db.rows[0];
  assert.equal(cleanLegacySeedPlaylist(playlist), playlist);
  assert.equal(cleanLegacySeedPlaylist({ ...playlist, tracks: [], trackIds: [] })?.name, target.name);
  const demo = { ...studio, id: 'holysic-synth-midnight-hanoi' };
  assert.equal(cleanLegacySeedPlaylist({ ...playlist, id: 'pl-late-night' }), null);
  assert.equal(cleanLegacySeedPlaylist({ ...playlist, tracks: [demo], trackIds: [demo.id] }), null);
  const mixed = cleanLegacySeedPlaylist({
    ...playlist, tracks: [demo, studio, live], trackIds: [demo.id, studio.id, live.id],
  });
  assert.deepEqual(mixed?.tracks, [studio, live]);
  assert.deepEqual(mixed?.trackIds, [studio.id, live.id]);
});

test('unavailable lock or invalid primary never reports success', async () => {
  const owner = createPlaylistOwner(async () => { throw Error('no lock'); }, async () => [], async () => true);
  assert.equal((await applyPlaylistAdd(owner, existingPlaylistTarget(base), studio)).kind, 'failed');
  const unreadable = createPlaylistOwner(async run => run(), async () => { throw Error('unreadable'); }, async () => true);
  assert.equal((await applyPlaylistAdd(unreadable, newPlaylistTarget('New'), studio)).kind, 'failed');
});

test('new collection saves its own cover and caption; appending never changes someone else’s metadata', async () => {
  const { db, owner } = fixture([base]);
  const meta = { description: 'Bản diễn tháng 5', coverUrl: 'album.jpg' };
  await applyPlaylistAdd(owner, newPlaylistTarget('Buổi diễn'), [live, studio], meta);
  assert.equal(db.rows[0].description, meta.description);
  assert.equal(db.rows[0].coverUrl, meta.coverUrl);
  assert.deepEqual(db.rows[0].tracks, [live, studio]);
  await applyPlaylistAdd(owner, existingPlaylistTarget(base), [live], meta);
  assert.equal(db.rows[1].description, undefined);
  assert.equal(db.rows[1].coverUrl, base.coverUrl);
});

test('a detached chart no longer claims automatic updates; a handwritten caption survives', async () => {
  for (const description of ['Tự cập nhật theo bảng xếp hạng · 14/10', 'Follows the chart · updated 14/10', 'Ghi chú']) {
    const { db, owner } = fixture([{ ...chart, description }]);
    await applyPlaylistAdd(owner, existingPlaylistTarget(chart), studio);
    assert.equal(db.rows[0].description, description);
    await applyPlaylistAdd(owner, existingPlaylistTarget(chart), live);
    assert.equal(db.rows[0].description, description === 'Ghi chú' ? description : undefined);
  }
});
