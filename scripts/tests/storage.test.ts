// Tests for the durable storage layer, the data repairs and the migration runner.
//   npx tsx scripts/tests/storage.test.ts
// (pure modules only — no React Native needed)

import assert from 'node:assert/strict';
import {
  activePack,
  moveTab,
  normalizeTabOrder,
  THEME_PACKS,
} from '../../src/services/ui/appearance';
import { DEFAULT_PREFERENCES } from '../../src/constants/preferences';
import { movesBetween, nextSnap, pruneSnaps } from '../../src/services/discovery/chartMoves';
import { BAK, CORRUPT, createDurable, KV } from '../../src/services/storage/durable';
import { META_KEY, runBoot } from '../../src/services/storage/migrations';
import {
  mergeEarly,
  sanitizeDownloads,
  sanitizeHistory,
  sanitizeLiked,
  sanitizePlaylists,
  sanitizePrefs,
} from '../../src/services/storage/sanitize';
import {
  applyPreset,
  DEFAULT_HOME,
  homeFromLegacy,
  moveBlock,
  moveBlockTo,
  normalizeHome,
  pinDoor,
} from '../../src/services/home/homeLayout';
import {
  forgottenLiked,
  peakHourOf,
  primaryArtist,
  repeatsOf,
  resumeOf,
  revisitOf,
  tasteLine,
  tasteOf,
} from '../../src/services/home/tasteSignals';
import {
  chartPlaylistDue,
  chartSourceOf,
  detachChart,
  refreshChartPlaylist,
} from '../../src/services/discovery/chartPlaylist';
import { memoryFor, memoryLine } from '../../src/services/home/memories';
import {
  cleanLegacySeedPlaylist,
  isLegacyShowcaseTrack,
} from '../../src/services/library/legacyDemoContent';
import {
  restoreWebOfflineAudio,
  webOfflineAudioKey,
  WEB_OFFLINE_AUDIO_CACHE,
} from '../../src/services/storage/webOfflineAudio';
import {
  dateLine,
  greetingParts,
  insightLine,
  listeningFacts,
} from '../../src/services/home/insight';

class MemKV implements KV {
  m = new Map<string, string>();
  writes: [string, string][] = [];
  failNext = 0;
  delay = 0;
  async getItem(k: string) {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  async setItem(k: string, v: string) {
    if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('disk full');
    }
    this.writes.push([k, v]);
    this.m.set(k, v);
  }
  async removeItem(k: string) {
    this.m.delete(k);
  }
}

const tests: [string, () => Promise<void> | void][] = [];
const test = (n: string, f: () => Promise<void> | void) => tests.push([n, f]);
const T = (id: string, extra: object = {}) => ({
  id,
  title: 't' + id,
  artist: 'a',
  artworkUrl: '',
  ...extra,
});

test('web offline audio: restore a fresh playable URL from the persistent cache key', async () => {
  let opened = '';
  let matched = '';
  const cache = {
    match: async (key: string) => {
      matched = key;
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    },
  };
  const caches = { open: async (name: string) => ((opened = name), cache) };
  const restored = await restoreWebOfflineAudio(
    'track/id',
    caches as unknown as Pick<CacheStorage, 'open'>,
    (blob) => `blob:restored-${blob.size}`
  );
  assert.equal(opened, WEB_OFFLINE_AUDIO_CACHE);
  assert.equal(matched, webOfflineAudioKey('track/id'));
  assert.deepEqual(restored, { localUri: 'blob:restored-3', sizeBytes: 3 });

  const absentCache = { match: async () => undefined };
  assert.equal(
    await restoreWebOfflineAudio(
      'missing',
      { open: async () => absentCache } as unknown as Pick<CacheStorage, 'open'>,
      () => 'blob:unreachable'
    ),
    null
  );
});

test('removed demo content: old songs are filtered and the default playlist is deleted', () => {
  const demo = T('holysic-synth-midnight-hanoi') as any;
  const real = T('real-song') as any;
  const playlist: any = {
    id: 'user-mix',
    name: 'My mix',
    trackIds: [demo.id, real.id],
    tracks: [demo, real],
    createdAt: 1,
    updatedAt: 1,
  };
  const cleaned = cleanLegacySeedPlaylist(playlist)!;
  assert.equal(isLegacyShowcaseTrack(demo), true);
  assert.deepEqual(cleaned.trackIds, ['real-song']);
  assert.deepEqual(cleaned.tracks.map((t: any) => t.id), ['real-song']);
  assert.equal(cleanLegacySeedPlaylist({ ...playlist, id: 'pl-late-night' }), null);
  assert.equal(cleanLegacySeedPlaylist({ ...playlist, name: 'Đêm Hà Nội Chill >_<' }), null);
});

// ── durable ──
test('corrupt value is quarantined and the backup restored', async () => {
  const kv = new MemKV();
  const events: string[] = [];
  const d = createDurable(kv, { onEvent: (e) => events.push(e.type) });
  kv.m.set('k', '[1,2,3]');
  assert.deepEqual((await d.read('k', { fallback: [], backup: true })).value, [1, 2, 3]);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(kv.m.get(BAK('k')), '[1,2,3]');
  kv.m.set('k', '[1,2,'); // torn write
  const r = await d.read('k', { fallback: [], backup: true, validate: Array.isArray });
  assert.equal(r.source, 'backup');
  assert.deepEqual(r.value, [1, 2, 3]);
  assert.equal(kv.m.get(CORRUPT('k')), '[1,2,');
  assert.equal(kv.m.get('k'), '[1,2,3]');
  assert.deepEqual(events, ['quarantined', 'restored']);
});

test('wrong shape counts as corrupt; no backup → fallback, bytes kept', async () => {
  const kv = new MemKV();
  const d = createDurable(kv);
  kv.m.set('k', '{"not":"a list"}');
  const r = await d.read('k', { fallback: [], validate: Array.isArray });
  assert.equal(r.source, 'fallback');
  assert.equal(kv.m.get(CORRUPT('k')), '{"not":"a list"}');
});

test('missing key comes back from its backup', async () => {
  const kv = new MemKV();
  const d = createDurable(kv);
  kv.m.set(BAK('k'), '{"a":1}');
  const r = await d.read('k', { fallback: {}, backup: true });
  assert.equal(r.source, 'backup');
  assert.deepEqual(r.value, { a: 1 });
});

test('writes are serialised and coalesced: newest wins, never out of order', async () => {
  const kv = new MemKV();
  kv.delay = 5;
  const d = createDurable(kv);
  const ps = [1, 2, 3, 4, 5].map((n) => d.write('k', n));
  await Promise.all(ps);
  await d.flush();
  assert.equal(kv.m.get('k'), '5');
  const seq = kv.writes.filter(([k]) => k === 'k').map(([, v]) => +v);
  assert.deepEqual(
    seq,
    [...seq].sort((a, b) => a - b),
    'monotonic'
  );
  assert.ok(seq.length <= 2, `coalesced (${seq.length} writes)`);
});

test('a failed write is retried once', async () => {
  const kv = new MemKV();
  kv.failNext = 1;
  const d = createDurable(kv, { retryDelayMs: 1 });
  await d.write('k', 'v');
  assert.equal(kv.m.get('k'), '"v"');
});

test('checked durable writes report an exhausted retry instead of pretending the data was saved', async () => {
  const kv = new MemKV();
  const d = createDurable(kv, { retryDelayMs: 1 });
  kv.failNext = 1;
  assert.equal(await d.writeChecked('ok', 'value'), true);
  kv.failNext = 2;
  assert.equal(await d.writeChecked('lost', 'value'), false);
  assert.equal(kv.m.has('lost'), false);
  d.gate(['gated']);
  assert.equal(await d.writeChecked('gated', 'value'), false);
});

test('gated keys hold saves until open(); writeNow passes the gate', async () => {
  const kv = new MemKV();
  const d = createDurable(kv);
  kv.m.set('lib', '[1,2,3]');
  d.gate(['lib']);
  await d.write('lib', []); // e.g. a like before the library loaded
  assert.equal(kv.m.get('lib'), '[1,2,3]', 'stored list untouched');
  await d.writeNow('lib', [1, 2, 3, 4]);
  assert.equal(kv.m.get('lib'), '[1,2,3,4]');
  d.open(['lib']);
  await d.write('lib', [9]);
  assert.equal(kv.m.get('lib'), '[9]');
});

test('an unreadable key is never overwritten this session', async () => {
  const kv = new MemKV();
  kv.m.set('k', '"precious"');
  kv.getItem = async () => {
    throw new Error('io');
  };
  const d = createDurable(kv);
  const r = await d.read('k', { fallback: '' });
  assert.equal(r.source, 'unreadable');
  await d.write('k', 'empty');
  assert.equal(kv.m.get('k'), '"precious"');
});

// ── sanitize ──
test('prefs: wrong types and retired options fall back, unknown keys survive', () => {
  const defaults = {
    a: 1,
    b: 'x',
    c: true,
    mode: 'dark',
    list: [] as string[],
    obj: { m: true, n: 2 },
    opt: null as any,
  };
  const saved = {
    a: '7',
    b: 'y',
    c: 1,
    mode: 'neon',
    list: 'oops',
    obj: { m: 'no', extra: 1 },
    opt: 5,
    future: 'keep me',
  };
  const r = sanitizePrefs(saved, defaults, { mode: ['dark', 'light'] });
  assert.deepEqual(r.value, {
    a: 1,
    b: 'y',
    c: true,
    mode: 'dark',
    list: [],
    obj: { m: true, n: 2, extra: 1 },
    opt: 5,
    future: 'keep me',
  });
  assert.deepEqual(new Set(r.fixed), new Set(['a', 'c', 'mode', 'list', 'obj.m']));
  assert.deepEqual(sanitizePrefs(null, defaults).fixed, []);
  assert.equal(sanitizePrefs({ a: NaN }, defaults).value.a, 1);
});

test('liked: broken entries dropped, duplicate ids once', () => {
  const r = sanitizeLiked([T('1'), T('1'), { id: 2 }, null, T('3')]);
  assert.deepEqual(
    r.value.map((t) => t.id),
    ['1', '3']
  );
  assert.deepEqual(r.fixed, ['liked:3']);
});

test('playlists: duplicate ids renamed (not dropped), trackIds rebuilt', () => {
  const r = sanitizePlaylists(
    [
      {
        id: 'p',
        name: 'A',
        tracks: [T('1'), T('2'), T('2')],
        trackIds: ['1', 'x'],
        createdAt: 1,
        updatedAt: 1,
      },
      { id: 'p', name: '', tracks: 'nope', trackIds: [], createdAt: 1, updatedAt: 1 },
      { id: 'ok', name: 'C', tracks: [T('5')], trackIds: ['5'], createdAt: 1, updatedAt: 2 },
      7,
    ],
    100
  );
  assert.deepEqual(
    r.value.map((p) => p.id),
    ['p', 'p-2', 'ok']
  );
  assert.deepEqual(r.value[0].trackIds, ['1', '2']);
  assert.equal(r.value[1].name, 'Playlist');
  assert.ok(!r.fixed.includes('playlist:ok'), 'clean playlist not reported');
});

test('history + downloads repairs', () => {
  const h = sanitizeHistory([
    { id: 'e', track: T('1') },
    { id: 'e', track: T('2') },
    { track: T('3'), playedAt: 9 },
    { id: 'z' },
  ]);
  assert.equal(new Set(h.value.map((e) => e.id)).size, 3);
  const d = sanitizeDownloads({
    a: { track: T('a'), localUri: 'file:///x' },
    b: { track: T('b') },
    c: 3,
  });
  assert.deepEqual(Object.keys(d.value), ['a']);
  assert.deepEqual(d.fixed, ['downloads:2']);
});

test('mergeEarly keeps the saved list and puts early additions first', () => {
  const saved = [T('1'), T('2')];
  assert.equal(
    mergeEarly(saved, [], (t) => t.id),
    saved
  );
  assert.deepEqual(
    mergeEarly(saved, [T('9'), T('2')], (t) => t.id).map((t) => t.id),
    ['9', '1', '2']
  );
});

// ── migrations ──
const boot = (
  kv: MemKV,
  build: string,
  schema: number,
  log: string[],
  legacy = false,
  fail = false
) =>
  runBoot(createDurable(kv), {
    schema,
    build,
    version: '1.0',
    hasLegacyData: async () => legacy,
    critical: [{ key: 'lib' }],
    migrations: [
      { to: 1, name: 'one', run: async () => void log.push('one') },
      {
        to: 2,
        name: 'two',
        run: async () => {
          if (fail) throw new Error('boom');
          log.push('two');
        },
      },
    ],
    afterUpdate: [{ name: 'chore', run: async () => void log.push('chore') }],
  });

test('fresh install: no migrations, no "updated"', async () => {
  const kv = new MemKV();
  const log: string[] = [];
  const r = await boot(kv, 'b1', 2, log);
  assert.equal(r.firstRun, true);
  assert.equal(r.updated, false);
  assert.deepEqual(log, []);
  assert.equal(JSON.parse(kv.m.get(META_KEY) as string).schema, 2);
});

test('legacy data (before app_meta): every step runs, then the update chores', async () => {
  const kv = new MemKV();
  kv.m.set('lib', '[1]');
  const log: string[] = [];
  const r = await boot(kv, 'b2', 2, log, true);
  assert.equal(r.updated, true);
  assert.deepEqual(log, ['one', 'two', 'chore']);
  assert.equal(kv.m.get(BAK('lib')), '[1]', 'snapshot before migrating');
});

test('relaunch of the same build does nothing', async () => {
  const kv = new MemKV();
  const log: string[] = [];
  await boot(kv, 'b1', 2, log);
  const r = await boot(kv, 'b1', 2, log);
  assert.equal(r.updated, false);
  assert.deepEqual(log, []);
  assert.equal(r.meta.launches, 2);
});

test('update runs only the new steps', async () => {
  const kv = new MemKV();
  const log: string[] = [];
  await boot(kv, 'b1', 1, log);
  const r = await boot(kv, 'b2', 2, log);
  assert.deepEqual(log, ['two', 'chore']);
  assert.equal(r.fromBuild, 'b1');
  assert.equal(r.meta.prevBuild, 'b1');
});

test('a failing step stops the chain and is retried next launch', async () => {
  const kv = new MemKV();
  const log: string[] = [];
  await boot(kv, 'b1', 1, log);
  const r = await boot(kv, 'b2', 2, log, false, true);
  assert.equal(r.errors.length, 1);
  assert.equal(r.meta.schema, 1);
  const r2 = await boot(kv, 'b2', 2, log);
  assert.deepEqual(r2.migrated, ['two']);
  assert.equal(r2.meta.schema, 2);
});

test('installing an older build over a newer one: nothing runs, schema kept', async () => {
  const kv = new MemKV();
  const log: string[] = [];
  await boot(kv, 'b3', 2, log);
  const r = await boot(kv, 'b-old', 1, log);
  assert.equal(r.downgraded, true);
  assert.deepEqual(log, ['chore']);
  assert.equal(r.meta.schema, 2);
  // and back to the newer build: no step is redone
  log.length = 0;
  await boot(kv, 'b3', 2, log);
  assert.deepEqual(log, ['chore']);
});

// ── Home layout ──
test('home layout: garbage / nothing → the default layout', () => {
  assert.deepEqual(normalizeHome(undefined), DEFAULT_HOME);
  assert.deepEqual(normalizeHome('x'), DEFAULT_HOME);
  assert.deepEqual(normalizeHome({ order: 5, hero: 'neon', insight: 'yes' }), DEFAULT_HOME);
});

test('home layout: unknown ids dropped, duplicates removed, new blocks slot in after their neighbour', () => {
  const l = normalizeHome({
    order: ['charts', 'resume', 'resume', 'podcasts', 'picks'],
    hidden: ['albums', 'nope', 'albums'],
    doors: ['liked', 'liked', 'teleport', 'radio', 'lab', 'local', 'charts'],
  });
  // every block present exactly once
  assert.equal(l.order.length, DEFAULT_HOME.order.length);
  assert.equal(new Set(l.order).size, l.order.length);
  // the saved order is kept for what was there
  const saved = l.order.filter((x) => ['charts', 'resume', 'picks'].includes(x));
  assert.deepEqual(saved, ['charts', 'resume', 'picks']);
  // a missing block follows its default predecessor: library after picks, albums after charts
  assert.equal(l.order[l.order.indexOf('picks') + 1], 'library');
  assert.equal(l.order[l.order.indexOf('charts') + 1], 'albums');
  assert.deepEqual(l.hidden, ['albums']);
  assert.deepEqual(l.doors, ['liked', 'radio', 'lab', 'local']);
  assert.equal(l.motion, true);
});

test('home layout: a layout from before build 52 is upgraded', () => {
  const l = normalizeHome({
    order: [
      'resume',
      'doors',
      'curated',
      'quick',
      'memories',
      'library',
      'charts',
      'albums',
      'discover',
    ],
    hidden: ['discover', 'curated'],
    folded: ['quick', 'discover'],
    doors: ['liked', 'search'],
    hero: 'accent',
  });
  assert.equal(l.order.length, DEFAULT_HOME.order.length);
  assert.ok(!(l.order as string[]).includes('doors'));
  // curated → picks, in its old place; discover → radio + explore
  assert.deepEqual(l.order.slice(0, 3), ['resume', 'picks', 'quick']);
  assert.deepEqual(l.order.slice(-2), ['radio', 'explore']);
  assert.deepEqual([...l.hidden].sort(), ['explore', 'picks', 'radio']);
  assert.deepEqual(l.folded, ['quick', 'radio', 'explore']);
  assert.deepEqual(l.doors, ['liked', 'search']);
  assert.equal(l.hero, 'accent');
  // the new block (mixes) slots in after quick, its default predecessor
  assert.equal(l.order[l.order.indexOf('quick') + 1], 'mixes');
  // a hidden shortcut row = nothing pinned
  const off = normalizeHome({ order: ['doors', 'resume'], hidden: ['doors'], doors: ['liked'] });
  assert.deepEqual(off.doors, []);
  assert.deepEqual(off.hidden, []);
});

test('home layout: an emptied shortcut row stays empty', () => {
  assert.deepEqual(normalizeHome({ ...DEFAULT_HOME, doors: [] }).doors, []);
});

test('home layout: a fifth shortcut needs a target', () => {
  const full = { ...DEFAULT_HOME, doors: ['liked', 'downloads', 'mixit', 'radio'] as any };
  assert.equal(pinDoor(full, 'search').layout, full);
  const r = pinDoor(full, 'search', 'radio');
  assert.deepEqual(r.layout.doors, ['liked', 'downloads', 'mixit', 'search']);
  assert.equal(r.replaced, 'radio');
  assert.deepEqual(pinDoor(full, 'mixit').layout.doors, ['liked', 'downloads', 'radio']);
  assert.deepEqual(pinDoor({ ...full, doors: [] }, 'lab').layout.doors, ['lab']);
});

test('home layout: old on/off switches carry over', () => {
  assert.deepEqual(homeFromLegacy(undefined).hidden, []);
  const l = homeFromLegacy(['quickActions', 'charts', 'global', 'radio', 'audius']);
  assert.deepEqual(l.doors, []);
  assert.ok(l.hidden.includes('charts'));
  assert.ok(l.hidden.includes('radio'));
  // genres still on → explore stays
  assert.ok(!l.hidden.includes('explore'));
  // only the local chart off → charts stay (the global one is still wanted)
  assert.ok(!homeFromLegacy(['charts']).hidden.includes('charts'));
});

test('home layout: move and presets', () => {
  const up = moveBlock(DEFAULT_HOME, 'picks', -1);
  assert.deepEqual(up.order.slice(0, 2), ['picks', 'resume']);
  assert.equal(moveBlock(DEFAULT_HOME, 'resume', -1), DEFAULT_HOME);
  const last = DEFAULT_HOME.order[DEFAULT_HOME.order.length - 1];
  assert.equal(moveBlock(DEFAULT_HOME, last, 1), DEFAULT_HOME);
  const calm = applyPreset({ ...DEFAULT_HOME, insight: false }, 'calm');
  assert.equal(calm.hero, 'calm');
  assert.equal(calm.motion, false);
  assert.equal(calm.insight, false, 'a preset keeps what it does not set');
  assert.ok(calm.hidden.includes('charts'));
  assert.equal(applyPreset(DEFAULT_HOME, 'nope'), DEFAULT_HOME);
  assert.equal(moveBlockTo(DEFAULT_HOME, 0, 0), DEFAULT_HOME);
});

// ── what Home may say about you ──
{
  const NOW = new Date(2026, 10, 25, 21, 30).getTime();
  const D = 86400000;
  let n = 0;
  const T = (id: string, artist: string, dur = 200) => ({
    id,
    title: id,
    artist,
    durationSec: dur,
    artworkUrl: '',
    source: 'youtube' as any,
  });
  const E = (t: any, ago: number, sec = t.durationSec) => ({
    id: String(++n),
    track: t,
    playedAt: NOW - ago,
    listenedSec: sec,
  });
  const a1 = T('a1', 'Vũ.');
  const a2 = T('a2', 'Vũ., Hoàng Dũng');
  const b1 = T('b1', 'Ngọt');
  const c1 = T('c1', 'tlinh & MCK');

  test('taste: nothing below 20 plays or 3 artists, a week when it is enough, else 30 days', () => {
    assert.equal(tasteOf([], NOW), null);
    const few = Array.from({ length: 19 }, (_, i) => E([a1, b1, c1][i % 3], i * 3600e3));
    assert.equal(tasteOf(few, NOW), null);
    assert.equal(tasteLine(null, true)[0], 'Hôm nay bạn muốn nghe gì?');
    // 20 plays but two artists only → still nothing
    const two = Array.from({ length: 24 }, (_, i) => E([a1, b1][i % 2], i * 3600e3));
    assert.equal(tasteOf(two, NOW), null);
    const week = Array.from({ length: 24 }, (_, i) => E([a1, a2, b1, c1][i % 4], i * 3600e3));
    const t = tasteOf(week, NOW)!;
    assert.equal(t.windowDays, 7);
    // "Vũ., Hoàng Dũng" counts for Vũ. — ranked by seconds
    assert.equal(t.artists[0].name, 'Vũ.');
    assert.equal(t.artists[0].tracks.length, 2);
    assert.equal(t.plays, 24);
    assert.deepEqual(tasteLine(t, true).slice(0, 2), ['Tuần này bạn nghe ', 'Vũ.']);
    // spread over a month → the 30-day window
    const month = Array.from({ length: 24 }, (_, i) => E([a1, b1, c1][i % 3], i * D));
    assert.equal(tasteOf(month, NOW)!.windowDays, 30);
    assert.equal(primaryArtist(c1 as any), 'tlinh');
  });

  test('repeat, peak hour, forgotten, resume and revisit need real evidence', () => {
    // repeat: 3 plays of at least half the song; short skips don't count
    const rep = [E(a1, 1e6), E(a1, 2e6), E(a1, 3e6, 120), E(b1, 1e6), E(b1, 2e6), E(b1, 3e6, 30)];
    assert.deepEqual(
      repeatsOf(rep, NOW).map((r) => [r.track.id, r.count]),
      [['a1', 3]]
    );
    // peak: 40 plays over 7+ days, mostly 22–24h
    const late: any[] = [];
    for (let d = 0; d < 10; d++)
      for (let k = 0; k < 5; k++) {
        const at = new Date(NOW - d * D);
        at.setHours(k < 4 ? 22 : 9, 10 + k, 0, 0);
        late.push({ ...E(b1, 0), playedAt: at.getTime() - (at.getTime() > NOW ? D : 0) });
      }
    const p = peakHourOf(late, NOW)!;
    assert.equal(p.hour, 22);
    assert.ok(p.share >= 0.25);
    assert.equal(peakHourOf(late.slice(0, 39), NOW), null);
    // only the last 60 days count: the same habit four months ago says nothing about now
    assert.equal(
      peakHourOf(
        late.map((e) => ({ ...e, playedAt: e.playedAt - 120 * D })),
        NOW
      ),
      null
    );
    // forgotten: liked, 3+ plays, quiet for 30+ days
    const old = [E(a1, 40 * D), E(a1, 41 * D), E(a1, 42 * D), E(b1, 40 * D), E(b1, 41 * D)];
    assert.deepEqual(
      forgottenLiked(old, [a1, b1] as any, NOW).map((f) => f.track.id),
      ['a1']
    );
    assert.deepEqual(forgottenLiked(old, [b1] as any, NOW), []);
    assert.deepEqual(forgottenLiked([E(a1, 1e5), ...old], [a1] as any, NOW), []);
    // resume: stopped part-way only
    assert.equal(resumeOf([E(a1, 1e5, 96)])!.track.id, 'a1');
    assert.equal(resumeOf([E(a1, 1e5, 10)]), null);
    assert.equal(resumeOf([E(a1, 1e5, 190)]), null);
    assert.equal(resumeOf([]), null);
    // revisit: loved 1–6 months ago, quiet for 3 weeks
    assert.deepEqual(
      revisitOf(old, NOW).map((t) => t.id),
      ['a1']
    );
    assert.deepEqual(revisitOf([E(a1, 2 * D), ...old], NOW), []);
  });
}

// ── the line under the greeting ──
test('greeting, date and the personal line', () => {
  assert.deepEqual(greetingParts(true, 8), ['Chào buổi', 'sáng']);
  assert.deepEqual(greetingParts(false, 20), ['Good', 'evening']);
  assert.equal(dateLine(true, new Date(2026, 11, 1)), 'THỨ BA · 1 THÁNG 12');
  const now = new Date(2026, 10, 25, 9).getTime();
  const tr = (artist: string) => ({
    id: artist + Math.random(),
    title: 't',
    artist,
    durationSec: 200,
  });
  const ev = (d: number, artist: string) => ({
    id: String(Math.random()),
    track: tr(artist) as any,
    playedAt: now - d * 86400000 - 60000,
    listenedSec: 200,
  });
  const hist = [0, 0, 0, 1, 1, 2, 3, 3].map((d) => ev(d, 'Sơn Tùng M-TP'));
  const f = listeningFacts(hist, now);
  assert.equal(f.streak, 4);
  assert.equal(f.topArtist, 'Sơn Tùng M-TP');
  assert.equal(f.todaySec, 600);
  // the same line all day, another one with a new seed
  const a = insightLine(hist, true, { now });
  assert.equal(insightLine(hist, true, { now: now + 3600000 }), a);
  const lines = new Set([0, 1, 2, 3, 4].map((seed) => insightLine(hist, true, { now, seed })));
  assert.ok(lines.size > 1);
  // nothing played yet: a line for the hour
  assert.match(insightLine([], true, { now }), /buổi sáng/);
});

// ── chart up / down ──
test('chart moves: first look shows none, a change shows up / down / new, and they stay all day', () => {
  const a = ['x', 'y', 'z'];
  const first = nextSnap(null, a, 1);
  assert.equal(first.moves, null);
  // same list again: still nothing to compare with
  assert.equal(nextSnap(first.snap, a, 2).moves, null);
  const b = ['z', 'x', 'w'];
  const second = nextSnap(first.snap, b, 3);
  assert.deepEqual(
    [...second.moves!.entries()],
    [
      ['z', 2],
      ['x', -1],
      ['w', 'new'],
    ]
  );
  // reopening the same chart keeps the arrows (base doesn't move until the chart does)
  const again = nextSnap(second.snap, b, 4);
  assert.equal(again.moves!.get('z'), 2);
  assert.equal(again.snap, second.snap);
  // an empty fetch changes nothing
  assert.equal(nextSnap(second.snap, [], 5).snap, second.snap);
  assert.equal(movesBetween(['a'], ['a']).get('a'), 0);
});

test('chart moves: the store keeps the most recently seen charts', () => {
  const all: any = {};
  for (let i = 0; i < 50; i++) all['k' + i] = { at: i, ids: ['a'], base: null };
  all.k0.seen = 999;
  const kept = pruneSnaps(all, 40);
  assert.equal(Object.keys(kept).length, 40);
  assert.ok(kept.k0, 'opened recently → kept');
  assert.ok(!kept.k1);
});

// ── theme packs & tab order ──
test('theme packs: a pack is recognised after applying it, and lost when you change one part', () => {
  for (const pk of THEME_PACKS) {
    const p: any = { ...DEFAULT_PREFERENCES, ...pk.patch };
    assert.equal(activePack(p)?.id, pk.id, pk.id);
  }
  const halo: any = { ...DEFAULT_PREFERENCES, ...THEME_PACKS[0].patch, accentColor: '#000000' };
  assert.equal(activePack(halo), null);
  // ids are unique
  assert.equal(new Set(THEME_PACKS.map((p) => p.id)).size, THEME_PACKS.length);
});

test('tab order: repaired from anything, moves stay inside the bar', () => {
  assert.deepEqual(normalizeTabOrder(undefined), ['home', 'search', 'library']);
  assert.deepEqual(normalizeTabOrder(['library', 'library', 'settings', 7, 'home']), [
    'library',
    'home',
    'search',
  ]);
  assert.deepEqual(moveTab(['home', 'search', 'library'], 'library', -1), [
    'home',
    'library',
    'search',
  ]);
  assert.deepEqual(moveTab(['home', 'search', 'library'], 'home', -1), [
    'home',
    'search',
    'library',
  ]);
});

test('home blocks: drag moves one block, the rest close up', () => {
  const L = DEFAULT_HOME;
  const n = L.order.length;
  const a = moveBlockTo(L, 0, 2);
  assert.equal(a.order[2], L.order[0]);
  assert.equal(a.order[0], L.order[1]);
  assert.equal(a.order.length, n);
  assert.deepEqual([...a.order].sort(), [...L.order].sort());
  assert.equal(moveBlockTo(L, 1, 1), L);
  assert.equal(moveBlockTo(L, -1, 2), L);
  assert.equal(moveBlockTo(L, 0, n), L);
});

test('chart playlist: refreshes when due, never empties, rejects bad shapes', () => {
  const mk = (id: string) => ({ id, title: id, artist: 'a', artworkUrl: `https://x/${id}` }) as any;
  const base: any = {
    id: 'pl-chart-1',
    name: 'Top 50',
    trackIds: ['a'],
    tracks: [mk('a')],
    createdAt: 1,
    updatedAt: 1,
    chartSource: { cc: 'vn', genre: null, syncedAt: 0 },
  };
  assert.ok(chartSourceOf(base));
  assert.equal(chartSourceOf({ ...base, chartSource: { cc: 5 } }), null);
  assert.equal(chartSourceOf({ ...base, chartSource: undefined }), null);
  assert.equal(chartPlaylistDue(base, 13 * 3600_000), true);
  const now = 50 * 3600_000;
  const r = refreshChartPlaylist(base, [mk('b'), mk('c')], now, true);
  assert.deepEqual(r.trackIds, ['b', 'c']);
  assert.equal(r.chartSource?.syncedAt, now);
  assert.equal(chartPlaylistDue(r, now + 3600_000), false);
  assert.equal(refreshChartPlaylist(base, [], now, true), base);
  const plain = { ...base, chartSource: undefined };
  assert.equal(refreshChartPlaylist(plain, [mk('z')], now, true), plain);
});

test('chart playlist: a hand edit detaches it', () => {
  const pl: any = {
    id: 'p',
    name: 'x',
    trackIds: [],
    tracks: [],
    createdAt: 1,
    updatedAt: 1,
    chartSource: { cc: 'vn', genre: null, syncedAt: 1 },
  };
  const d = detachChart(pl);
  assert.equal(chartSourceOf(d), null);
  assert.equal('chartSource' in d, false);
  assert.equal(detachChart(d), d);
});

test('memories: a year ago wins, then a month, then a week; needs 3 songs', () => {
  const DAY = 86400000;
  const now = 1000 * DAY;
  const ev = (id: string, daysAgo: number, artist = 'A', sec = 120) => ({
    id: id + daysAgo,
    track: { id, title: id, artist } as any,
    playedAt: now - daysAgo * DAY,
    listenedSec: sec,
  });
  assert.equal(memoryFor([], now), null);
  // only two songs a week ago → nothing
  assert.equal(memoryFor([ev('a', 7), ev('b', 7)], now), null);
  const week = [ev('a', 7), ev('b', 7.2), ev('c', 6.9), ev('a', 7.1)];
  const w = memoryFor(week, now)!;
  assert.equal(w.kind, 'week');
  assert.equal(w.tracks[0].id, 'a'); // played twice
  assert.equal(w.minutes, 8);
  assert.equal(w.topArtist, 'A');
  const month = [ev('m1', 30), ev('m2', 31), ev('m3', 29, 'B')];
  assert.equal(memoryFor([...week, ...month], now)!.kind, 'month');
  const year = [ev('y1', 365), ev('y2', 366), ev('y3', 363)];
  assert.equal(memoryFor([...week, ...month, ...year], now)!.kind, 'year');
  // outside every window
  assert.equal(memoryFor([ev('a', 20), ev('b', 20), ev('c', 20)], now), null);
  assert.match(memoryLine(w, true), /Nhiều nhất là A · 8 phút/);
});

(async () => {
  let fail = 0;
  for (const [n, f] of tests) {
    try {
      await f();
      console.log('✓', n);
    } catch (e: any) {
      fail++;
      console.log('✗', n, '\n   ', e?.message || e);
    }
  }
  console.log(`\n${tests.length - fail}/${tests.length} passed`);
  process.exit(fail ? 1 : 0);
})();
