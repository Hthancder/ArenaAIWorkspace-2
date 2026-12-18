// Exercise the real MV writer/queue across isolated storage and transport
// boundaries. Structural MP4 bytes here test integrity, not playback; the
// companion browser smoke exercises the actual decoder with H.264.
const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const {setTimeout: wait} = require('node:timers/promises');

const key = '@holysic/mv_saved_v1';
const track = (id, mvId = 'mv_' + id) => ({id, mvId, title:'Same song', artist:'Same artist', source:'itunes'});
const script = '../../src/services/video/mvCache';
const media = Buffer.alloc(120_000);
for (const [offset, tag, size] of [[0, 'ftyp', 16], [16, 'moov', 16], [32, 'mdat', media.length-32]]) {
  media.writeUInt32BE(size, offset);
  media.write(tag, offset+4);
}
const response = (data = media) => new Response(data, {
  headers: {'Content-Type':'video/mp4', 'Content-Length':String(data.byteLength)},
});
const nextTick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(ok => {resolve = ok;});
  return {promise, resolve};
}

function fixture(t, native = false) {
  const store = new Map(), picks = new Map(), hooks = new Set(), files = new Map();
  const state = {files, store, streams: [], requests: [],
    serve: () => response(), stream: {}, put: () => {}};
  const localStorage = {
    getItem: k => store.get(k) ?? null,
    setItem(k, v) { if (state.full) throw Error('full'); store.set(k, v); },
  };
  const href = 'https://test.invalid/path';
  const cache = {
    keys: async () => Array.from(files.keys(), file => new Request(new URL(file, href))),
    match: async file => files.get(file),
    put: async (file, value) => { files.set(file, value); await state.put(); },
    delete: async file => files.delete(file),
  };
  const oldWindow = global.window;
  global.window = {location: {href}, localStorage, caches: {open: async () => cache}};
  t.after(() => { if (oldWindow === undefined) delete global.window; else global.window = oldWindow; });
  t.mock.method(global, 'fetch', async (url, opts) => {
    state.requests.push({url, signal: opts.signal});
    return state.serve(opts.signal);
  });
  const service = {
    warmVideoCache: async () => {},
    MvPicks: {forVideo: id=>[...picks].filter(([,p])=>p.id===id).map(([k])=>k),subscribe(fn) { hooks.add(fn); return () => hooks.delete(fn); }},
    mvChoiceOf: t => picks.get(t.id),
    peekMusicVideo: t => picks.has(t.id) ? picks.get(t.id).id : t.mvId,
    findMusicVideo: t => state.find ? state.find(t) : Promise.resolve(null),
    resolveVideoStream: async (id, height, fresh) => {
      state.streams.push({id, height, fresh});
      return {url:'https://stream.invalid/' + id, height, label:'480p', ...state.stream};
    },
  };
  class Directory {
    constructor(parent, name) { this.uri = parent.uri + name + '/'; this.exists = true; }
    list() { return Array.from(files.keys(), uri => new File(uri)); }
  }
  class File {
    constructor(dir, name) { this.uri = name ? dir.uri + name : dir; }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri)?.length ?? 0; }
    create() { files.set(this.uri, Buffer.alloc(0)); }
    async bytes() { return files.get(this.uri); }
    open() {
      const uri = this.uri;
      return {
        offset: 0, close() {},
        readBytes(n) { return files.get(uri).subarray(this.offset, this.offset+n); },
        writeBytes(b) { files.set(uri, Buffer.concat([files.get(uri), b])); },
      };
    }
    delete() { files.delete(this.uri); }
  }
  const modules = {
    '@react-native-async-storage/async-storage': {
      getItem: async k => localStorage.getItem(k), setItem: async (k, v) => localStorage.setItem(k, v),
    },
    'react-native': {Platform: {OS: native ? 'ios' : 'web'}, AppState: {currentState: 'active'}},
    'expo-file-system': {Directory, File, Paths: {document: {uri:'file:///new/Documents/'}, cache: {uri:'file:///new/cache/'}}},
    'expo-file-system/legacy': {createDownloadResumable: (...args) => state.task(...args)},
    '../../../modules/holysic-mv-optimize': {hasMvOptimize: () => false},
    '../library/libraryTools': {rebaseDocumentUri:s => s},
    './videoService': service,
  };
  state.pick = (id, videoId) => {
    if (videoId === undefined) picks.delete(id); else picks.set(id, {id:videoId});
    hooks.forEach(fn => fn());
  };
  state.open = () => {
    delete require.cache[require.resolve(script)];
    delete require.cache[require.resolve('../../src/services/video/mvDownload')];
    const original = Module._load;
    Module._load = function(name, ...args) {
      return Object.hasOwn(modules, name) ? modules[name] : original.call(this, name, ...args);
    };
    try { return require(script).MvCache; } finally { Module._load = original; }
  };
  state.disk = () => JSON.parse(store.get(key) || '{}');
  state.mv = state.open();
  return state;
}

test('serial writer: coalesce duplicate failure, keep next edition, refresh URL only for explicit retry', async t => {
  const s = fixture(t), {mv} = s;
  const release = deferred();
  s.serve = () => s.requests.length === 1 ? release.promise : response();
  const a = mv.save(track('studio'), 480);
  const dup = mv.save(track('studio'), 480);
  const b = mv.save(track('live'), 360);
  await nextTick();
  assert.equal(a, dup);
  assert.equal(mv.transfer('live').phase, 'queued');
  assert.equal(s.requests.length, 1);
  release.resolve(new Response('down', {status:503}));
  assert.deepEqual(await Promise.all([a, dup, b]), ['failed','failed','saved']);
  assert.equal(mv.byTrack('studio'), undefined);
  assert.equal(mv.byTrack('live').height, 360);
  assert.equal(await mv.save(track('studio'), 480), 'saved');
  assert.deepEqual(s.streams.map(r => r.fresh), [false, false, true]);
  assert.equal(mv.pending(), 0);
  assert.equal(s.files.size, 2);
  assert(!s.store.get(key).includes('stream.invalid'));
});

test('coalesced progress reaches the last stalled chunk; cancellation aborts and leaves no timers or files', async t => {
  const s = fixture(t), {mv} = s;
  s.serve = signal => new Response(new ReadableStream({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(Error('stopped')));
      controller.enqueue(media.subarray(0, 1500));
      controller.enqueue(media.subarray(1500, 60000));
    },
  }), {headers:{'Content-Length':String(media.length)}});
  const first = mv.save(track('A'), 480);
  const next = mv.save(track('B'), 480);
  await nextTick();
  const playerVersion = mv.version();
  await wait(180);
  assert.equal(mv.transfer('A').received, 60_000);
  assert.equal(mv.transfer('A').total, 120_000);
  assert.equal(mv.version(), playerVersion);
  assert(mv.cancelSave('B'));
  assert(mv.cancelSave('A'));
  assert.deepEqual(await Promise.all([first, next]), ['cancelled', 'cancelled']);
  assert.equal(s.requests.length, 1);
  assert(s.requests[0].signal.aborted);
  assert.equal(s.files.size, 0);
  assert.equal(mv.count(), 0);
  const terminal = mv.transfers();
  await wait(140);
  assert.equal(mv.transfers(), terminal);
});

test('ambiguous, opted out, stale owner, unsupported and higher-than-requested streams fetch no body', async t => {
  const s = fixture(t), {mv} = s;
  assert.equal(await mv.save(track('A', null), 480), 'none');
  s.pick('A', null);
  assert.equal(await mv.save(track('A'), 480), 'none');
  assert.equal(await mv.save(track('B'), 480, () => false), 'cancelled');
  s.stream = {isHls:true};
  assert.equal(await mv.save(track('C'), 480), 'hls');
  s.stream = {height:1080};
  assert.equal(await mv.save(track('D'), 480), 'quality');
  assert.equal(s.requests.length, 0);
  assert.equal(mv.count(), 0);
});

test('cancel shared discovery promptly; a late discovery never starts a fetch', async t => {
  const s = fixture(t), {mv} = s;
  const delayed = deferred();
  s.find = () => delayed.promise;
  const waiting = mv.save(track('A',null), 480);
  const second = mv.save(track('B'), 480);
  await nextTick();
  assert.equal(mv.transfer('A').phase, 'finding');
  assert(mv.cancelSave('A'));
  assert.deepEqual(await Promise.all([waiting,second]), ['cancelled','saved']);
  delayed.resolve('mv_old');
  await nextTick();
  assert.deepEqual(s.streams.map(r => r.id), ['mv_B']);
});

test('reject prefixes, wrong lengths, range replies, disk failures, disguised HTML and interrupted bodies', async t => {
  const s = fixture(t), {mv} = s;
  const prefix = media.subarray(0, 70_000);
  for (const body of [
    () => new Response(media, {status:206}),
    () => new Response(media, {headers:{'Content-Range':'bytes 0-119999/220000'}}),
    () => new Response(prefix, {headers:{'Content-Length':String(media.length)}}),
    () => response(prefix), () => new Response(prefix),
    () => response(Buffer.alloc(100_000, 60)),
    () => new Response(new ReadableStream({start(ctrl) {ctrl.enqueue(prefix); ctrl.error(Error('cut'));}})),
  ]) {
    s.serve = body;
    assert.equal(await mv.save(track('A'), 480), 'failed');
    assert.equal(s.files.size, 0);
    assert.deepEqual(s.disk(), {});
  }
  s.serve = () => response();
  s.stream = {bytes:media.length + 1};
  assert.equal(await mv.save(track('A'), 480), 'failed');
  s.stream = {};
  s.full = true;
  assert.equal(await mv.save(track('A'), 480), 'failed');
  assert.equal(s.files.size, 0);
  assert.equal(mv.count(), 0);
  s.full = false;
  s.serve = () => new Response(media);
  assert.equal(await mv.save(track('A'), 480), 'saved');
  assert.equal(mv.transfer('A').received, media.length);
  assert.equal(mv.transfer('A').total, 0);
});

test('guard invalidation during cache write and pick changes in queued jobs cannot publish stale owners', async t => {
  const s = fixture(t), {mv} = s;
  let current = true;
  s.put = () => { current = false; s.pick('B', 'replacement'); };
  const first = mv.save(track('A'), 480, () => current);
  const second = mv.save(track('B'), 480);
  assert.deepEqual(await Promise.all([first,second]), ['cancelled','cancelled']);
  assert.equal(s.files.size, 0);
  assert.equal(mv.count(), 0);
  assert.deepEqual(s.disk(), {});
  s.put = () => s.pick('B','next');
  assert.equal(await mv.save(track('B'),480), 'cancelled');
  assert.equal(s.files.size, 0);
  s.put = () => {};
  assert.equal(await mv.save(track('B'),480), 'saved');
  assert(s.streams.at(-1).fresh, 'an interrupted transfer must resolve a new stream on retry');
  assert.equal(mv.byTrack('B').videoId, 'next');
  s.pick('B', null);
  assert.equal(mv.byTrack('B'), undefined);
  s.pick('B', 'other');
  assert.equal(mv.byTrack('B'), undefined);
  assert.equal(mv.byVideo('next').trackId, 'B');
});

test('one physical MV can belong to multiple exact IDs, surviving restart and removal of just one', async t => {
  const s = fixture(t), {mv} = s;
  assert.equal(await mv.save(track('A', 'shared'), 480), 'saved');
  assert.equal(await mv.save(track('B', 'shared'), 480), 'exists');
  assert.equal(mv.byTrack('A'), mv.byTrack('B'));
  assert.equal(mv.byTrack('A').trackId, 'A');
  assert.equal(s.requests.length, 1);
  const cold = s.open();
  await cold.ready();
  await cold.removeForTracks(['A']);
  assert.equal(cold.byTrack('A'), undefined);
  assert.equal(cold.byTrack('B').videoId, 'shared');
  assert.equal(s.files.size, 1);
  await cold.removeForTracks(['B']);
  assert.equal(s.files.size, 0);
  assert.deepEqual(s.disk(), {});
});

test('cold boot forgets an evicted Cache entry; a stale tab cannot resurrect a removed MV', async t => {
  const s = fixture(t), {mv} = s;
  assert.equal(await mv.save(track('A'), 480), 'saved');
  s.files.clear();
  const cold = s.open();
  await cold.ready();
  assert.equal(cold.byTrack('A'), undefined);
  assert.equal(await cold.save(track('B'), 480), 'saved');
  assert.equal(await mv.save(track('C'), 480), 'failed');
  assert.deepEqual(Object.keys(s.disk()), ['mv_B']);
  assert.equal(s.files.size, 1);
});

test('native bridge simulation: progress, short body rejection, abort and distinct attempt path', async t => {
  const s = fixture(t, true), {mv} = s;
  const paths = new Set();
  let canceled = false;
  const gate = deferred();
  s.task = (url, path, options, progress) => ({
    async downloadAsync() {
      paths.add(path);
      s.files.set(path, media.subarray(0, 60000));
      progress({totalBytesWritten:60000, totalBytesExpectedToWrite:media.length});
      if (url.endsWith('mv_A')) return gate.promise;
      if (url.endsWith('mv_C')) s.files.set(path, media);
      return {status:200};
    },
    async cancelAsync() { if (url.endsWith('mv_A')) { canceled = true; gate.resolve(null); } },
  });
  const active = mv.save(track('A'), 480);
  await nextTick();
  assert.equal(mv.transfer('A').received, 60000);
  assert(mv.cancelSave('A'));
  assert.equal(await active, 'cancelled');
  assert(canceled);
  assert.equal(await mv.save(track('B'), 480), 'failed');
  assert.equal(s.files.size, 0);
  assert.equal(await mv.save(track('C'), 480), 'saved');
  assert.equal(s.files.size, 1);
  assert.equal(paths.size, 3);
  assert.equal(s.disk().mv_C.bytes, media.length);
  assert.equal(s.requests.length, 0);
});

test('native adaptive fallback simulation: exact pieces only, clean up both attempt and part on a short second range', async t => {
  const s = fixture(t, true), {mv} = s;
  const chunk = 8 * 1024 * 1024;
  const complete = Buffer.alloc(chunk + 1024);
  media.copy(complete);
  complete.writeUInt32BE(complete.length-32, 32);
  s.stream = {url:'https://r1.googlevideo.com/fixture?unpublished=true', bytes:complete.length};
  const ranges = [];
  let shorten = true;
  s.task = (url, path, opts, progress) => ({
    async downloadAsync() {
      const range = new URL(url).searchParams.get('range');
      const [a,b] = range ? range.split('-').map(Number) : [0, 32767];
      ranges.push(range);
      const data = complete.subarray(a, b+1-(shorten && a > 0 ? 1 : 0));
      s.files.set(path, data);
      progress({totalBytesWritten:data.length, totalBytesExpectedToWrite:data.length});
      return {status:206};
    },
    async cancelAsync() {},
  });
  assert.equal(await mv.save(track('A'), 480), 'failed');
  assert.equal(s.files.size, 0);
  assert.equal(mv.count(), 0);
  assert.deepEqual(ranges, [null, '0-8388607', '8388608-8389631']);
  shorten = false;
  assert.equal(await mv.save(track('A'), 480), 'saved');
  assert.equal(s.files.size, 1);
  assert(s.files.get(mv.byTrack('A').file).equals(complete));
  assert.equal(mv.transfer('A').received, complete.length);
  assert.equal(mv.transfer('A').total, complete.length);
  assert.equal(s.requests.length, 0);
});

test('choosing an already saved picture does not require a duplicate save to protect the second recording',async t=>{
  const s=fixture(t), {mv}=s;
  assert.equal(await mv.save(track('A','common'),480),'saved');
  s.pick('B','common');
  assert.equal(mv.byTrack('B').videoId,'common');
  await mv.removeForTracks(['A']);
  const reboot=s.open();await reboot.ready();
  assert.equal(reboot.byTrack('B').trackId,'B');
  assert.equal(s.requests.length,1);
  assert.equal(s.files.size,1);
  await reboot.removeForTracks(['B']);
  assert.equal(s.files.size,0);
});
