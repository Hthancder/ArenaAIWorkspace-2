import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { m3uLocationForTrack, restoreM3uTrack } from '../../src/services/import/m3uLiveStation';
import type { Track } from '../../src/types/music';

const station = {
  id: 'station-1',
  title: 'Jazz FM',
  artist: 'Jazz FM',
  artworkUrl: '',
  durationSec: 0,
  source: 'radio',
  isLive: true,
  streamUrl: 'https://stream.example.org/jazz.mp3',
} satisfies Track;

test('M3U live station round-trip keeps its playable stream URL', () => {
  const exporter = readFileSync('src/services/import/m3u.ts', 'utf8');
  const importer = readFileSync('src/services/import/playlistFiles.ts', 'utf8');
  assert.match(exporter, /m3uLocationForTrack\(t,\s*trackShareUrl\(t\)\)/);
  assert.match(importer, /restoreM3uTrack\(e\.track,\s*e\.location\)/);

  const location = m3uLocationForTrack(station, 'https://music.youtube.com/search?q=Jazz%20FM');
  assert.equal(location, station.streamUrl, 'export should keep the station stream as the M3U location');

  const compact = { ...station, streamUrl: undefined };
  const restored = restoreM3uTrack(compact, location);
  assert.equal(restored.streamUrl, station.streamUrl, 'import should restore the stream URL from the location');
  assert.equal(restored.id, station.id);

  const song: Track = { ...station, isLive: false, source: 'innertube', streamUrl: undefined };
  assert.equal(restoreM3uTrack(song, location).streamUrl, undefined, 'ordinary tracks must not adopt the M3U URL');
});
