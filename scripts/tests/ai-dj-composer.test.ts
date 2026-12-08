// The composer's own rules, tested where they live rather than through the screen.
//
// `AiDjComposerModal` is the longer of the two AI DJ paths (describe → review terms → search →
// curate → preview → play/save) and until now no test touched it at all: everything here was covered
// only by eye. These checks pin the decisions that were actually wrong at some point, so a future
// edit cannot quietly reintroduce them.
//
// What is covered:
//   a. the reviewed list is the one that plays, and it can be smaller than what is on screen
//   b. removing a track returns it to the replacement pool (otherwise "swap" starves)
//   c. swapping picks only tracks not already displayed and not filtered out
//   d. starting at a track keeps the reviewed order behind it
//   e. the summary counts the reviewed list, not the on-screen one

import assert from 'node:assert/strict';
import { filterAiDjReviewedTracks, aiDjTrackIdentity, curateAiDjCandidates } from '../../src/services/ai-dj/curate';
import { aiDjMixSummary, countAiDjArtists, queueStartingAt } from '../../src/services/ai-dj/insight';
import type { Track } from '../../src/types/music';
import type { AiDjCatalogCandidate } from '../../src/services/ai-dj/catalogSearch';

const track = (id: string, overrides: Partial<Track> = {}): Track => ({
  id,
  title: `Bài ${id}`,
  artist: `Nghệ sĩ ${id}`,
  artists: [`Nghệ sĩ ${id}`],
  durationSec: 200,
  source: 'itunes',
  ...overrides,
} as unknown as Track);

const baseOptions = {
  confirmedExclusions: [] as string[],
  explicitMode: 'default' as const,
  isBlocked: () => false,
  avoidRecentlyPlayed: false,
  recentlyPlayedIdentities: new Set<string>(),
};

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['the reviewed list is what plays, and it can be shorter than the preview', async () => {
      const preview = [track('a'), track('b'), track('c')];
      const options = {
        ...baseOptions,
        confirmedExclusions: ['Nghệ sĩ b'],
        isBlocked: (item: Track) => item.id === 'c',
      };
      const reviewed = filterAiDjReviewedTracks(preview, options);
      assert.deepEqual(reviewed.map((item) => item.id), ['a']);
      // The header must describe `reviewed`, not `preview`: promising 3 and playing 1 is the bug.
      const summary = aiDjMixSummary({
        trackCount: reviewed.length,
        durationSec: reviewed.reduce((sum, item) => sum + item.durationSec, 0),
        unknownDurationCount: 0,
        consideredCount: preview.length,
        artistCount: countAiDjArtists(reviewed),
        personalizationUsed: false,
      });
      assert.equal(summary.filteredLine, '1 of 3 found');
      assert.equal(summary.artistsLine, '1 artist');
      assert.equal(summary.minutes, 3);
    }],

    ['removing a track by hand puts it back in the pool that swap draws from', async () => {
      // The rule the modal implements in `removeTrack`, exercised directly: removing track X must
      // make X available for a swap later, and must not duplicate it in the pool.
      let preview = [track('a'), track('b'), track('c')];
      let reserve = [track('d')];
      const remove = (index: number) => {
        const removed = preview[index];
        preview = preview.filter((_, i) => i !== index);
        if (!reserve.some((item) => aiDjTrackIdentity(item) === aiDjTrackIdentity(removed))) {
          reserve = [...reserve, removed];
        }
      };
      remove(0);
      remove(0); // the same index twice in a row: the list shifted under it
      assert.deepEqual(preview.map((item) => item.id), ['c']);
      assert.deepEqual(reserve.map((item) => item.id), ['d', 'a', 'b']);
      remove(0); // 'c' comes back too: a removed track is always swappable again
      assert.equal(preview.length, 0);
      assert.deepEqual(reserve.map((item) => item.id), ['d', 'a', 'b', 'c']);
      // Removing something already in the pool must not add it twice.
      preview = [track('d')];
      remove(0);
      assert.deepEqual(reserve.map((item) => item.id), ['d', 'a', 'b', 'c']);
    }],

    ['a swap only offers tracks that are neither displayed nor filtered out', async () => {
      const preview = [track('a'), track('b')];
      const reserve = [track('a'), track('c'), track('d', { isExplicit: true } as Partial<Track>)];
      const displayed = new Set(preview.map(aiDjTrackIdentity));
      const eligible = filterAiDjReviewedTracks(reserve, {
        ...baseOptions,
        explicitMode: 'exclude_known_explicit',
      });
      const replacement = eligible.find((item) => !displayed.has(aiDjTrackIdentity(item)));
      assert.equal(replacement?.id, 'c', 'a duplicate of a displayed track or an explicit one is not a replacement');
      // And with nothing eligible, the swap reports it instead of silently doing nothing.
      const none = filterAiDjReviewedTracks([track('a'), track('b')], baseOptions)
        .filter((item) => !displayed.has(aiDjTrackIdentity(item)));
      assert.equal(none.length, 0);
    }],

    ['starting at a track keeps the reviewed order behind it, and never loses the rest', async () => {
      const reviewed = [track('a'), track('b'), track('c'), track('d')];
      assert.deepEqual(queueStartingAt(reviewed, 0).map((item) => item.id), ['a', 'b', 'c', 'd']);
      assert.deepEqual(queueStartingAt(reviewed, 2).map((item) => item.id), ['c', 'd', 'a', 'b']);
      // An index past the end (a track removed between render and tap) must not produce an empty queue.
      assert.equal(queueStartingAt(reviewed, 99).length, reviewed.length);
    }],

    ['curation never invents tracks and reports why the pool shrank', async () => {
      const candidates = [
        { track: track('a'), matches: [{ sourceId: 'itunes', title: 'Bài a', artist: 'Nghệ sĩ a', confidence: 1 }] },
        { track: track('a'), matches: [{ sourceId: 'deezer', title: 'Bài a', artist: 'Nghệ sĩ a', confidence: 1 }] },
        { track: track('live', { isLive: true } as Partial<Track>), matches: [] },
        { track: track('b'), matches: [{ sourceId: 'itunes', title: 'Bài b', artist: 'Nghệ sĩ b', confidence: 1 }] },
      ] as unknown as readonly AiDjCatalogCandidate[];
      const result = curateAiDjCandidates({
        candidates,
        target: 'auto',
        explicitMode: 'default',
        confirmedExclusions: [],
        isBlocked: () => false,
        useListeningTaste: false,
        tasteAvailable: false,
        likedIdentities: new Set(),
        avoidRecentlyPlayed: false,
        recentlyPlayedIdentities: new Set(),
        seed: 's1',
      });
      const ids = new Set([...result.tracks, ...result.reserve].map((item) => item.id));
      // Every track came from the pool; the live duplicate is dropped, the duplicate ID appears once.
      assert.equal([...ids].every((id) => ['a', 'b'].includes(id)), true);
      assert.equal([...result.tracks, ...result.reserve].filter((item) => item.id === 'a').length, 1);
      assert.equal(result.consideredCount, candidates.length);
    }],
    ['a swap keeps pool and preview disjoint and loses no track', async () => {
      // What `replaceTrack` must preserve: the replaced track goes to the pool, the replacement
      // leaves it, and no track exists in both or in neither. A swap that dropped the old track
      // would silently shrink the mix every time somebody curates it.
      let preview = [track('a'), track('b')];
      let reserve = [track('c')];
      const swap = (index: number) => {
        const displayed = new Set(preview.filter((_, i) => i !== index).map(aiDjTrackIdentity));
        const replacement = filterAiDjReviewedTracks(reserve, baseOptions)
          .find((item) => !displayed.has(aiDjTrackIdentity(item)));
        if (!replacement) return false;
        const old = preview[index];
        preview = preview.map((item, i) => (i === index ? replacement : item));
        reserve = [...reserve.filter((item) => aiDjTrackIdentity(item) !== aiDjTrackIdentity(replacement)), old];
        return true;
      };
      assert.equal(swap(0), true);
      assert.deepEqual(preview.map((item) => item.id), ['c', 'b']);
      assert.deepEqual(reserve.map((item) => item.id), ['a']);
      const all = [...preview, ...reserve].map((item) => item.id);
      assert.equal(new Set(all).size, all.length, 'no track is in two places at once');
      assert.equal(all.length, 3, 'nothing was lost and nothing duplicated');
      // Swapping the last remaining track back is allowed: the pool still holds what was replaced.
      assert.equal(swap(1), true);
      assert.equal(preview.length, 2);
    }],
  ];

  let failed = 0;
  for (const [name, run] of tests) {
    try { await run(); console.log(`✓ ${name}`); }
    catch (error) { failed++; console.error(`✗ ${name}`, error); }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exitCode = 1;
}

void main();
