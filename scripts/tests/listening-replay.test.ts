import assert from 'node:assert/strict';
import { buildListeningReplayStats } from '../../src/services/home/listeningReplay';
import type { ListeningEvent, Track } from '../../src/types/music';

const track = (id: string, artist: string, isLive = false): Track => ({
  id, title: `Track ${id}`, artist, artworkUrl: `https://${id}.example/art.jpg`, source: 'itunes', durationSec: 180, isLive,
});
const event = (id: string, artist: string, playedAt: number, listenedSec: number, isLive = false): ListeningEvent => ({
  id: `${id}-${playedAt}`, track: track(id, artist, isLive), playedAt, listenedSec,
});

const history = [
  event('a', 'Artist One', new Date(2025, 0, 5, 20).getTime(), 120),
  event('b', 'Artist Two', new Date(2025, 0, 6, 8).getTime(), 45),
  event('a', 'Artist One', new Date(2025, 0, 6, 20).getTime(), 90),
  event('live', 'Live Act', new Date(2025, 0, 7, 12).getTime(), 600, true),
  { ...event('invalid', 'Invalid', 0, 50), playedAt: Number.NaN },
] as ListeningEvent[];

function main() {
  const stats = buildListeningReplayStats(history);
  assert.equal(stats.events.length, 3);
  assert.equal(stats.totalSeconds, 255);
  assert.equal(stats.activeDays, 2);
  assert.equal(stats.uniqueSongs, 2);
  assert.equal(stats.topSongs[0]?.track.id, 'a');
  assert.equal(stats.topSongs[0]?.plays, 2);
  assert.equal(stats.topSongs[0]?.seconds, 210);
  assert.equal(stats.topArtists[0]?.name, 'Artist One');
  assert.equal(stats.topArtists[0]?.plays, 2);
  assert.equal(stats.peakHour, 20);
  assert.equal(stats.first, new Date(2025, 0, 5, 20).getTime());
  assert.equal(stats.last, new Date(2025, 0, 6, 20).getTime());
  assert.equal(stats.weekdays[0], 1);
  assert.equal(stats.weekdays[1], 2);
  console.log('✓ replay stats count saved device history exactly; exclude invalid timestamps and live streams');
}

main();
