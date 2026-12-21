// Tests for the AI DJ preview additions: per-track reasons, play-from-here, mix summary.
//   npx tsx scripts/tests/ai-dj-insight.test.ts

import assert from 'node:assert/strict';
import { aiDjMixSummary, aiDjReasonFor, aiDjWantedArtistNames, countAiDjArtists, queueStartingAt } from '../../src/services/ai-dj/insight';
import type { Track } from '../../src/types/music';

const track = (title: string, artist: string, extra: Partial<Track> = {}): Track =>
  ({ id: `${title}-${artist}`, title, artist, artists: [artist], durationSec: 200, source: 'itunes', ...extra }) as Track;

const pass: string[] = [];
const fail: string[] = [];
const test = (name: string, run: () => void) => {
  try { run(); pass.push(name); console.log(`[OK  ] ${name}`); }
  catch (e) { fail.push(name); console.log(`[FAIL] ${name}\n        ${e instanceof Error ? e.message : e}`); }
};

const m = (sourceId: string, rank: number) => ({ sourceId: sourceId as any, query: 'q', rank });

test('a track is only explained by names the person asked for, not names they excluded', () => {
  // This is the bug, at the level it happened: the composer fed the *exclusion* list into
  // `wantedArtists`, so a track could read "you asked for X" while X was the artist to avoid.
  assert.deepEqual(aiDjWantedArtistNames(['Ngọt, Vũ']), ['Ngọt', 'Vũ']);
  assert.deepEqual(aiDjWantedArtistNames(['indie việt; acoustic']), ['indie việt', 'acoustic']);
  assert.deepEqual(aiDjWantedArtistNames(['  ']), ['  '], 'blank terms are passed through, not invented');
  assert.deepEqual(aiDjWantedArtistNames([]), []);
  // The signature takes search terms only; an exclusion list has no way in.
  assert.equal(aiDjWantedArtistNames.length, 1);
});

// ── reasons ──────────────────────────────────────────────────────────────
test('a liked track says so, before any other evidence', () => {
  const r = aiDjReasonFor({ track: track('A', 'B'), matches: [m('itunes', 1)], liked: true, heardBefore: true });
  assert.equal(r.kind, 'liked');
});

test('a recently played track is labelled heard, not new', () => {
  assert.equal(aiDjReasonFor({ track: track('A', 'B'), matches: [m('itunes', 1)], heardBefore: true }).kind, 'heard');
});

test('two catalogues agreeing on the same song is the strongest catalogue evidence', () => {
  const r = aiDjReasonFor({ track: track('A', 'B'), matches: [m('itunes', 3), m('jiosaavn', 9)] });
  assert.equal(r.kind, 'matched_two_sources');
  assert.equal(r.sources?.length, 2);
});

test('an artist the user named is credited, ignoring accents and case', () => {
  const r = aiDjReasonFor({
    track: track('Chuyến xe', 'Ngọt'),
    matches: [m('itunes', 4)],
    wantedArtists: ['ngot'],
  });
  assert.equal(r.kind, 'artist_you_asked_for');
  assert.equal(r.artist, 'Ngọt');
});

test('rank 1 is reported as the best match, 2-5 as a close match, lower as a catalogue pick', () => {
  assert.equal(aiDjReasonFor({ track: track('A', 'B'), matches: [m('itunes', 1)] }).kind, 'first_result');
  assert.equal(aiDjReasonFor({ track: track('A', 'B'), matches: [m('itunes', 4)] }).kind, 'closest_match');
  assert.equal(aiDjReasonFor({ track: track('A', 'B'), matches: [m('itunes', 40)] }).kind, 'catalogue_pick');
});

test('a track with no provenance at all still gets a truthful reason', () => {
  assert.equal(aiDjReasonFor({ track: track('A', 'B'), matches: [] }).kind, 'catalogue_pick');
});

// ── play from here ───────────────────────────────────────────────────────
test('playing track 3 puts it first and keeps the rest of the order', () => {
  const q = queueStartingAt(['a', 'b', 'c', 'd'], 2);
  assert.deepEqual(q, ['c', 'd', 'a', 'b']);
});

test('playing the first track keeps the whole mix unchanged', () => {
  assert.deepEqual(queueStartingAt(['a', 'b', 'c'], 0), ['a', 'b', 'c']);
});

test('an out-of-range index is clamped, never crashes and never drops a track', () => {
  assert.deepEqual(queueStartingAt(['a', 'b'], 99), ['b', 'a']);
  assert.deepEqual(queueStartingAt(['a', 'b'], -5), ['a', 'b']);
  assert.deepEqual(queueStartingAt([], 3), []);
});

test('every track appears exactly once in the rotated queue', () => {
  const q = queueStartingAt(['a', 'b', 'c', 'd', 'e'], 3);
  assert.equal(q.length, 5);
  assert.equal(new Set(q).size, 5);
});

// ── summary ──────────────────────────────────────────────────────────────
test('the summary counts artists without double counting', () => {
  const tracks = [track('1', 'A'), track('2', 'A'), track('3', 'B')];
  assert.equal(countAiDjArtists(tracks), 2);
});

test('the summary reports minutes, artists and how much of the pool survived', () => {
  const s = aiDjMixSummary({
    trackCount: 12, durationSec: 12 * 200, unknownDurationCount: 0,
    consideredCount: 40, artistCount: 7, personalizationUsed: true,
  });
  assert.equal(s.minutes, 40);
  assert.equal(s.artistsLine, '7 artists');
  assert.equal(s.filteredLine, '12 of 40 found');
});

test('a single-artist mix says so instead of "1 artists"', () => {
  const s = aiDjMixSummary({ trackCount: 4, durationSec: 800, unknownDurationCount: 0, consideredCount: 4, artistCount: 1, personalizationUsed: false });
  assert.equal(s.artistsLine, '1 artist');
  assert.equal(s.filteredLine, '4 found');
});

test('unknown durations are disclosed rather than folded into the minutes', () => {
  const s = aiDjMixSummary({ trackCount: 10, durationSec: 600, unknownDurationCount: 3, consideredCount: 10, artistCount: 5, personalizationUsed: false });
  assert.equal(s.songsLine, '10 min · 3 of unknown length');
});

test('a zeroed mix does not divide by zero or claim results', () => {
  const s = aiDjMixSummary({ trackCount: 0, durationSec: 0, unknownDurationCount: 0, consideredCount: 0, artistCount: 0, personalizationUsed: false });
  assert.equal(s.minutes, 0);
});

console.log(`\n${pass.length}/${pass.length + fail.length} checks passed`);
process.exit(fail.length ? 1 : 0);
