import assert from 'node:assert/strict';
import { aiDjTrackIdentity, curateAiDjCandidates } from '../../src/services/ai-dj/curate';
import type { AiDjCatalogCandidate } from '../../src/services/ai-dj/catalogSearch';
import type { Track } from '../../src/types/music';
import { mapItunesTrack } from '../../src/services/providers/itunesProvider';

const makeTrack = (id: string, title = `Song ${id}`, artist = `Artist ${id}`, explicit?: boolean, durationSec = 180): Track => ({
  id, title, artist, artworkUrl: '', durationSec, source: 'itunes', ...(explicit === undefined ? {} : { explicit }),
});
const candidate = (track: Track, rank = 1): AiDjCatalogCandidate => ({
  track,
  matches: [{ sourceId: 'itunes', query: 'indie', rank }],
});
const base = (candidates: AiDjCatalogCandidate[], overrides: Partial<Parameters<typeof curateAiDjCandidates>[0]> = {}) => ({
  candidates, target: 'auto' as const, explicitMode: 'default' as const, confirmedExclusions: [],
  useListeningTaste: false, tasteAvailable: false, avoidRecentlyPlayed: false, seed: 'test', ...overrides,
});

async function main() {
  const tests: Array<[string, () => void]> = [
    ['catalogue fallbacks are explicitly marked estimated and unknown explicitness stays unknown', () => {
      const unknown = mapItunesTrack({ trackId: 7, trackName: 'Unknown metadata', artistName: 'Artist' });
      assert.equal(unknown?.durationEstimated, true);
      assert.equal(unknown?.explicit, undefined);
      const knownClean = mapItunesTrack({ trackId: 8, trackName: 'Clean metadata', artistName: 'Artist', trackTimeMillis: 180_000, trackExplicitness: 'notExplicit' });
      assert.equal(knownClean?.durationEstimated, undefined);
      assert.equal(knownClean?.explicit, false);
    }],
    ['Auto selects at most twelve real catalogue tracks and retains the local reserve', () => {
      const candidates = Array.from({ length: 17 }, (_, i) => candidate(makeTrack(`t${i}`, `Song ${i}`, `Artist ${i}`)));
      const result = curateAiDjCandidates(base(candidates));
      assert.equal(result.tracks.length, 12);
      assert.equal(result.reserve.length, 5);
      assert.equal(result.targetMet, true);
      assert.equal(result.estimatedDurationSec, 12 * 180);
    }],
    ['confirmed exclusions use exact normalized artist/title matches; unconfirmed suggestions do nothing', () => {
      const artist = candidate(makeTrack('a', 'A song', 'Beyoncé'));
      const title = candidate(makeTrack('b', 'Other tune', 'Someone'));
      const untouched = curateAiDjCandidates(base([artist, title]));
      assert.equal(untouched.tracks.length, 2);
      const confirmed = curateAiDjCandidates(base([artist, title], { confirmedExclusions: ['Beyonce', 'OTHER TUNE'] }));
      assert.equal(confirmed.tracks.length, 0);
      assert.equal(confirmed.excludedCounts.confirmed, 2);
    }],
    ['explicit modes distinguish known explicit from metadata-confirmed clean', () => {
      const tracks = [candidate(makeTrack('true', 'Explicit', 'One', true)), candidate(makeTrack('false', 'Clean', 'Two', false)), candidate(makeTrack('unknown', 'Unknown', 'Three'))];
      const known = curateAiDjCandidates(base(tracks, { explicitMode: 'exclude_known_explicit' }));
      assert.deepEqual(known.tracks.map((track) => track.id).sort(), ['false', 'unknown']);
      const strict = curateAiDjCandidates(base(tracks, { explicitMode: 'metadata_confirmed_clean' }));
      assert.deepEqual(strict.tracks.map((track) => track.id), ['false']);
      assert.equal(strict.excludedCounts.explicit, 2);
    }],
    ['recent-repeat avoidance and blacklist are applied locally only when enabled', () => {
      const first = makeTrack('one', 'Same Song', 'Same Artist');
      const second = makeTrack('two', 'New Song', 'New Artist');
      const recent = new Set([aiDjTrackIdentity(first)]);
      const normal = curateAiDjCandidates(base([candidate(first), candidate(second)], {
        avoidRecentlyPlayed: false, recentlyPlayedIdentities: recent,
      }));
      assert.equal(normal.tracks.length, 2);
      const filtered = curateAiDjCandidates(base([candidate(first), candidate(second)], {
        avoidRecentlyPlayed: true, recentlyPlayedIdentities: recent, isBlocked: (track) => track.id === 'two',
      }));
      assert.deepEqual(filtered.tracks, []);
      assert.deepEqual(filtered.excludedCounts, { blacklist: 1, confirmed: 0, explicit: 0, recent: 1 });
    }],
    ['taste scores and likes affect ranking only when local personalization has enough evidence', () => {
      const loved = makeTrack('loved', 'Low relevance', 'Loved Artist');
      const relevant = makeTrack('relevant', 'Best indie song', 'New Artist');
      const candidates = [candidate(loved, 20), candidate(relevant, 1)];
      const tasteScores = new Map([[aiDjTrackIdentity(loved), 1]]);
      const taste = curateAiDjCandidates(base(candidates, {
        target: 15, useListeningTaste: true, tasteAvailable: true, tasteScores,
        likedIdentities: new Set([aiDjTrackIdentity(loved)]),
      }));
      assert.equal(taste.tracks[0].id, 'loved');
      assert.equal(taste.personalizationUsed, true);
      const insufficient = curateAiDjCandidates(base(candidates, {
        target: 15, useListeningTaste: true, tasteAvailable: false, tasteScores,
        likedIdentities: new Set([aiDjTrackIdentity(loved)]),
      }));
      assert.equal(insufficient.tracks[0].id, 'relevant');
      assert.equal(insufficient.personalizationUsed, false);
    }],
    ['duration target reports approximate known duration and does not claim unknown tracks are clean/full length', () => {
      const estimatedFallback = makeTrack('unknown', 'Unknown', 'Unknown Artist', false, 200);
      estimatedFallback.durationEstimated = true;
      const candidates = [candidate(makeTrack('known', 'Known', 'Known Artist', false, 400)), candidate(estimatedFallback)];
      const result = curateAiDjCandidates(base(candidates, { target: 15, explicitMode: 'metadata_confirmed_clean' }));
      assert.equal(result.tracks.length, 2);
      assert.equal(result.estimatedDurationSec, 400);
      assert.equal(result.unknownDurationCount, 1);
      assert.equal(result.targetMet, false);
      assert.equal(result.requestedDurationSec, 900);
    }],
    ['same seed is stable while another seed can change tie order', () => {
      const candidates = Array.from({ length: 20 }, (_, i) => candidate(makeTrack(`tie${i}`, `Song ${i}`, `Artist ${i}`), 5));
      const first = curateAiDjCandidates(base(candidates, { seed: 'alpha' })).tracks.map((track) => track.id);
      const again = curateAiDjCandidates(base(candidates, { seed: 'alpha' })).tracks.map((track) => track.id);
      const other = curateAiDjCandidates(base(candidates, { seed: 'beta' })).tracks.map((track) => track.id);
      assert.deepEqual(again, first);
      assert.notDeepEqual(other, first);
    }],
  ];

  let failed = 0;
  for (const [name, run] of tests) {
    try { run(); console.log(`✓ ${name}`); }
    catch (error) { failed++; console.error(`✗ ${name}`, error); }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exitCode = 1;
}

void main();
