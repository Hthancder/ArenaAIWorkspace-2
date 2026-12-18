const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const {holdPassage,repeatingPassage} = require('../../src/services/playback/passageRepeat.ts');
const policy = require('../../src/services/playback/repeatPolicy.ts');
const selection = require('../../src/services/search/sourceSelection.ts');
const { searchDeviceIndex } = require('../../src/services/search/deviceSearch.ts');
const { newYearReplayDate, replayHistory, buildListeningReplayStats } = require('../../src/services/home/listeningReplay.ts');

// Exercise the provider's actual event subscription without mounting Expo or starting audio.
const source = fs.readFileSync('src/context/HolySicContext.tsx', 'utf8');
function callback(start, end, globals) {
  const i = source.indexOf(start);
  const j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  const js = ts.transpileModule(source.slice(i, j) + ');', {
    compilerOptions: {target: ts.ScriptTarget.ES2022}
  }).outputText;
  return vm.runInNewContext(js, globals);
}
const ref = current => ({current});
const noop = () => {};
function simulate(mode, shuffle, status, editing = false, scheduledToken = -1, journey = undefined, jukeboxOpts = {}) {
  const calls = [];
  const engine = {onStatus: fn => fn, pause: () => calls.push('pause'), play: () => calls.push('play'),
    seekTo: at => calls.push(at), beginCrossfade: () => calls.push('fade'),
    isJukebox:()=>!!jukeboxOpts.run};
  const fn = callback('audioEngine.onStatus((st) => {', ');\n    return unsub;', {
    ...policy, repeatingPassage, audioEngine:engine, MvCache:{progress:()=>undefined}, setIsPlaying:noop, setIsBuffering:noop, setPositionSec:noop,
    originalBoundary:ref(jukeboxOpts.veto?{token:7}:undefined),
    jukebox:ref(undefined),jukeboxEnabled:()=>!!jukeboxOpts.enabled,localForJukebox:()=>!!jukeboxOpts.local,
    setDurationSec:noop, trackListeningRef:ref(null), prefsRef:ref({crossfadeSec:5,jukeboxFallback:jukeboxOpts.fallback}),
    currentTrackRef:ref({id:'A'}), isLyricsEditorActive:()=>editing, repeatRef:ref(mode),
    shuffleRef:ref(shuffle), sleepEndTrackRef:ref(false), playTokenRef:ref(7),
    onlyScheduled:ref(scheduledToken), playbackStartedTokenRef:ref(7), handledPlaybackErrorTokenRef:ref(-1), crossfadeFiredRef:ref(-1),
    pendingPlaybackFailureRef:ref(null), setResolvedStream:noop, resumeAtRef:ref(0),
    showToast:noop, frameRef:ref({journey}), advance:reason=>{
      assert.equal(reason, status.error?'error':'finish');
      calls.push('next');
    }, queueRef:ref([{},{}]), queueIndexRef:ref(0),
    nextForFade:ref(jukeboxOpts.empty?undefined:1),
    playableNow:()=>!jukeboxOpts.missing,isBlacklisted:()=>!!jukeboxOpts.blocked,
    continuesAlbum:()=>false, lyricsEndHoldTokenRef:ref(-1)
  });
  fn({durationSec:180,currentTimeSec:179,...status});
  return calls;
}
test('No fade into an exhausted deck, missing download, or blocked successor',()=>{
  for(const shuffle of [true,false]){
    for(const opts of [{empty:true},{missing:true},{blocked:true}]){
      assert.deepEqual(simulate('OFF',shuffle,{isPlaying:true},false,-1,undefined,opts),[]);
    }
    assert.deepEqual(simulate('OFF',shuffle,{isPlaying:true}),['fade','next']);
  }
});
test('A–B shields only its active passage, leaving the original crossfade intact',()=>{
  let current=true;
  const release=holdPassage(()=>current);
  try {
    assert.deepEqual(simulate('OFF',false,{isPlaying:true}),[]);
    current=false;
    assert.deepEqual(simulate('OFF',false,{isPlaying:true}),['fade','next']);
  } finally {release();}
  assert.deepEqual(simulate('OFF',false,{isPlaying:true}),['fade','next']);
});
test('a finite set cannot fade into the preserved tail or an absent successor; an ordinary return can fade',()=>{
  const sample = (end,tail,remaining=[])=>simulate('OFF',false,{isPlaying:true},false,-1,{end,tail,remaining});
  assert.deepEqual(sample('stop',[{}]),[]);
  assert.deepEqual(sample('return',[]),[]);
  assert.deepEqual(sample('return',[{}]),['fade','next']);
  assert.deepEqual(sample('stop',[{}],[{}]),['fade','next']);
});
for (const shuffle of [false,true]) {
  test('repeat one holds across fade, end and error with shuffle '+shuffle, () => {
    assert.deepEqual(simulate('ONE',shuffle,{isPlaying:true}),[]);
    assert.deepEqual(simulate('ONE',shuffle,{didJustFinish:true}),[0,'play']);
    assert.deepEqual(simulate('ONE',shuffle,{error:'failed',didJustFinish:true}),['pause']);
    assert.deepEqual(simulate('ONE',shuffle,{didJustFinish:true},true),['pause']);
    assert.deepEqual(simulate('ALL',shuffle,{didJustFinish:true}),['next']);
    assert.deepEqual(simulate('OFF',shuffle,{error:'failed'}),['next']);
  });
  test('one scheduled recording never crossfades, repeats or auto-steps; fresh manual token restores settings '+shuffle, () => {
    for (const mode of ['OFF','ALL','ONE']) {
      assert.deepEqual(simulate(mode,shuffle,{isPlaying:true},false,7),[]);
      assert.deepEqual(simulate(mode,shuffle,{didJustFinish:true},false,7),['pause',0]);
      assert.deepEqual(simulate(mode,shuffle,{error:'failed',didJustFinish:true},false,7),['pause']);
      assert.deepEqual(simulate(mode,shuffle,{didJustFinish:true},false,6),mode==='ONE'?[0,'play']:['next']);
    }
  });
}
test('Jukebox preserves stream and disabled-mode fades, and never double-fades an owned PCM run',()=>{
  const sample=opts=>simulate('OFF',false,{isPlaying:true},false,-1,undefined,opts);
  const local={enabled:true,local:true};
  assert.deepEqual(sample({...local,enabled:false}),['fade','next']);
  assert.deepEqual(sample({...local,local:false}),['fade','next']);
  assert.deepEqual(sample({...local,fallback:'crossfade'}),['fade','next']);
  assert.deepEqual(sample(local),[]);
  assert.deepEqual(sample({...local,run:true,fallback:'crossfade'}),[]);
  assert.deepEqual(sample({...local,veto:true,fallback:'crossfade'}),[]);
});
test('two source choices limit both catalog requests and device copies', async () => {
  const filter = selection.toggleSource(['itunes'],'radio');
  const search = callback('useCallback(\n    async (query: string, sourceFilter:', ', [monochromeServers, prefs.enabledModules, prefs.preferredJioSaavnQuality]', {
    ...selection, useCallback:fn=>fn, prefsRef:ref({enabledModules:{}}), isOnlineRef:ref(true),
    deviceQueryMode:()=> 'normal', looksLikeLink:()=>false, Platform:{OS:'web'},
    searchSourceAccess:()=>({itunes:true,radio:true,innertube:true}),
    collectSearch:lanes=>({tracks:[],lanes:lanes.map(l=>l.id)}), filterBlacklisted:tracks=>tracks
  });
  const result = await search('music',filter);
  assert.deepEqual([...result.lanes],['itunes','itunes-albums','radio']);
  const index=['itunes','radio','innertube'].map(id=>({track:{source:id,id},hay:'music'}));
  assert.deepEqual(searchDeviceIndex(index,'music',filter,()=>false).map(row=>row.track.id),filter);
  assert.deepEqual(selection.toggleSource(filter,'radio'),['itunes']);
});
test('New Year uses local calendar boundaries, excludes radio and does not alter history',()=>{
  const jan = new Date(2027,0,1);
  assert.equal(newYearReplayDate(jan),2026);
  assert.equal(newYearReplayDate(new Date(2027,0,2)),undefined);
  assert.equal(newYearReplayDate(new Date(+jan-1)),undefined);
  const rows=[+new Date(2026,0,1)-1,+new Date(2026,0,1),+jan-1,+jan,+jan-2].map((playedAt,i)=>({
    playedAt,track:{id:String(i),isLive:i===4},listenedSec:30}));
  const stats=buildListeningReplayStats(replayHistory(rows,2026));
  assert.equal(stats.totalSeconds,60);
  assert.deepEqual(stats.events.map(e=>e.track.id),['1','2']);
  assert.equal(replayHistory(rows),rows);
  assert.deepEqual(replayHistory(rows,2028),[]);
});
