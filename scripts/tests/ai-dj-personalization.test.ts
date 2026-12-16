import assert from 'node:assert/strict';
import { buildAiDjTasteSnapshot } from '../../src/services/ai-dj/personalization';
import type { ListeningEvent, Track } from '../../src/types/music';

const now = Date.UTC(2026, 10, 25, 12);
const track = (id: string, title: string, artist: string, genre?: string): Track => ({
  id, title, artist, ...(genre ? { genre } : {}), artworkUrl: 'private-artwork-url',
  streamUrl: 'private-stream-url', durationSec: 200, source: 'itunes',
});
const history: ListeningEvent[] = [
  { id: 'event-1', track: track('one', 'Bài Một', 'Nghệ sĩ A', 'Indie'), playedAt: now - 1_000, listenedSec: 100 },
  { id: 'event-2', track: track('two', 'Bài Hai', 'Nghệ sĩ A', 'Indie'), playedAt: now - 2_000, listenedSec: 100 },
  { id: 'event-3', track: track('three', 'Bài Ba', 'Nghệ sĩ B', 'Pop'), playedAt: now - 3_000, listenedSec: 100 },
  { id: 'event-old', track: track('old', 'Bài Cũ', 'Nghệ sĩ C'), playedAt: now - 100 * 24 * 60 * 60 * 1_000, listenedSec: 100 },
  { id: 'event-future', track: track('future', 'Bài Tương Lai', 'Nghệ sĩ D'), playedAt: now + 1_000, listenedSec: 100 },
  { id: 'event-live', track: { ...track('live', 'Radio', 'Station'), isLive: true }, playedAt: now, listenedSec: 30 },
];
const liked = [track('liked-id', 'Bài Yêu Thích', 'Nghệ sĩ Y')];
const profile = buildAiDjTasteSnapshot(history, liked, now);
assert.equal(profile.playCount, 3);
assert.deepEqual(profile.topArtists, ['Nghệ sĩ A', 'Nghệ sĩ B']);
assert.deepEqual(profile.topGenres, ['Indie', 'Pop']);
assert.deepEqual(profile.recentlyPlayed[0], { title: 'Bài Một', artist: 'Nghệ sĩ A' });
assert.deepEqual(profile.likedTracks, [{ title: 'Bài Yêu Thích', artist: 'Nghệ sĩ Y' }]);
const serialized = JSON.stringify(profile);
assert.ok(!serialized.includes('private-artwork-url'));
assert.ok(!serialized.includes('private-stream-url'));
// Nothing outside the six allowed fields: an artist's name is fine, the flag saying a track is
// explicit is a label about the person's taste that the consent screen never offered.
const allowedKeys = new Set(['windowDays', 'playCount', 'topArtists', 'topGenres', 'favoriteTracks', 'recentlyPlayed', 'likedTracks']);
assert.deepEqual(Object.keys(profile).filter((key) => !allowedKeys.has(key)), []);
for (const list of [profile.favoriteTracks, profile.recentlyPlayed, profile.likedTracks]) {
  for (const entry of list) assert.deepEqual(Object.keys(entry).sort(), ['artist', 'title']);
}
assert.ok(!serialized.includes('event-1'));
assert.ok(!serialized.includes('event-old'));
console.log('✓ AI DJ shares a concise, on-device taste snapshot without IDs, timestamps, artwork, or stream URLs');

const hidden=buildAiDjTasteSnapshot([{id:'b',track:{...liked[0],title:'hidden-title',artist:'hidden-artist',genre:'hidden-genre'},playedAt:Date.now(),listenedSec:50}],
 [{...liked[0],title:'hidden-title',artist:'hidden-artist'}],Date.now(),t=>t.artist==='hidden-artist');
assert.equal(hidden.playCount,0);assert.ok(!JSON.stringify(hidden).includes('hidden-'));
