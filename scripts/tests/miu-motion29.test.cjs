// node --test scripts/tests/miu-motion29.test.cjs
// Driver/observer contracts. Actual animation samples live in dj_miu_smoke.py.
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const vm = require('node:vm');
const fs = require('node:fs');

function load(source, modules, now = 1000) {
  const code = ts.transpileModule(fs.readFileSync(require.resolve('../../src/components/screens/' + source), 'utf8'), {
    fileName: source, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: id => modules[id], performance: { now: () => now } });
  return exports;
}

function rig(os = 'ios') {
  const starts = [];
  const Animated = {
    Value: class {
      constructor(initial) { this.value = initial; }
      setValue(n) { this.value = n; }
      interpolate({ inputRange, outputRange }) { return { inputRange, outputRange }; }
    },
    timing: (value, options) => ({
      start() { starts.push(options); },
      stop() { value.setValue(1); },
    }),
  };
  const rn = { Platform: { OS: os }, Animated, Easing: { linear: t => t } };
  const react = { default: { memo: f => f } };
  const motion = load('miuMotion.tsx', { 'react-native': rn, react });
  return { rn, react, motion, starts };
}

test('Miu: a single non-blocking native playhead on iOS; bounded, continuous contact tracks', () => {
  for (const os of ['ios', 'web']) {
    const { rn, motion, starts } = rig(os);
    const value = new rn.Animated.Value(0);
    motion.playhead(value, 1370).start();
    assert.equal(starts[0].useNativeDriver, os === 'ios');
    assert.equal(starts[0].isInteraction, false);
    assert.equal(starts[0].easing(.125), .125);
    assert.equal(starts[0].duration, 1370);
    const track = motion.motionTrack(value, t => motion.ease(t, .1, .32) - motion.ease(t, .69, .83));
    assert.equal(track(() => 3), 3);
    const { inputRange: t, outputRange: y } = track(x => x);
    assert.equal(t[0], 0); assert.equal(t.at(-1), 1);
    assert.equal(y[0], 0); assert.equal(y.at(-1), 0);
    assert.ok(y.includes(1));
    assert.ok(t.every((n, i) => !i || n > t[i - 1]));
    assert.ok(y.every(n => Number.isFinite(n) && n >= 0 && n <= 1));
  }
});

test('Miu: iOS VoiceOver events win over late query, and rows share the observer', async () => {
  const { react, rn } = rig();
  let changed, resolve, queries = 0, removed = 0;
  rn.AccessibilityInfo = {
    addEventListener(_name, fn) { changed = fn; return { remove() { removed++; } }; },
    isScreenReaderEnabled() { queries++; return new Promise(done => { resolve = done; }); },
  };
  react.useSyncExternalStore = (subscribe, read) => ({ read, dispose: subscribe(() => {}) });
  const appearance = load('useDjAppearance.ts', { 'react-native': rn, react });
  const a = appearance.useDjReaderState(), b = appearance.useDjReaderState();
  assert.equal(queries, 1); assert.equal(a.read(), undefined);
  changed(true); resolve(false); await Promise.resolve();
  assert.equal(a.read(), true); assert.equal(b.read(), true);
  a.dispose(); assert.equal(removed, 0);
  changed(false); assert.equal(b.read(), false);
  b.dispose(); assert.equal(removed, 1);
  const c = appearance.useDjReaderState();
  assert.equal(c.read(), undefined); assert.equal(queries, 2);
  c.dispose();
});

test('Miu: first receipt survives pending reader check; no replay after offline, quiet or stale entry', () => {
  const { react, rn, starts, motion } = rig();
  const value = new rn.Animated.Value(1), ref = { current: null };
  let dispose, reader, online = true, epoch = 0;
  react.useState = () => [value];
  react.useRef = () => ref;
  react.useLayoutEffect = setup => { dispose?.(); dispose = setup(); };
  const { useMiuContact } = load('useMiuContact.ts', {
    react, 'react-native': rn, './miuMotion': motion,
    '../../services/ai-dj/entryVisibility': { useAiDjEntries: () => true },
    '../../services/net/aiAvailability': { useAiOnline: () => online, useAiOnlineEpoch: () => epoch },
    './useDjAppearance': {
      useDjAppearance: () => ({ ready: true, mascot: true }),
      useDjForeground: () => true, useDjReaderState: () => reader,
    },
  });
  function run(stamp, n, motion = true, time = 970) {
    useMiuContact(stamp, motion, time, value);
    assert.equal(starts.length, n);
  }
  run('A', 0); reader = false; run('A', 1); assert.equal(value.value, 0);
  online = false; epoch++; run('A', 1); assert.equal(value.value, 1);
  online = true; run('A', 1);
  run('B', 1, false); run('B', 1);
  reader = true; run('C', 1); reader = false; run('C', 1);
  run('D', 1, true, 100); run('E', 2);
  dispose(); assert.equal(value.value, 1);
});

test('Chat mascot phases are bounded, distinct and return exactly to the resting drawing',()=>{
  const {neutralDesk,roomCue,roomPose}=load('djRoomMotion.ts',{});
  assert.equal(roomCue('idle'),undefined);
  for(const action of ['preparing','waiting','search','read','mix','speaking','complete','interrupted']){
    const cue=roomCue(action);
    assert.ok(cue.ms>=450&&cue.ms<=800,action);
    assert.equal(roomPose(cue,0),neutralDesk);
    assert.equal(roomPose(cue,1),neutralDesk);
    const envelope=Array.from({length:36},(_,i)=>roomPose(cue,i/35));
    assert.ok(envelope.every(p=>p.eyes>=0&&p.eyes<=1&&p.lamp>=0&&p.lamp<=1),action);
    assert.ok(envelope.some(p=>Math.abs(p.turn)>2),action);
    assert.ok(envelope.every(p=>Object.values(p).every(Number.isFinite)),action);
  }
  assert.ok(roomCue('preparing').frames.some(f=>f.pose.disk>0&&f.pose.leftY!==0));
  assert.ok(roomCue('search').frames.some(f=>f.pose.propX>=10));
  assert.ok(roomCue('waiting').frames.every(f=>f.pose.disk===0));
  assert.ok(roomCue('interrupted').frames.every(f=>f.pose.disk===0));
});
