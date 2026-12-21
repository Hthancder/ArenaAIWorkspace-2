// Run with node --test scripts/tests/tilt-motion.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const vm = require('node:vm');
const code = ts.transpileModule(
  require('node:fs').readFileSync(require.resolve('../../src/services/motion/tilt.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
).outputText;

async function setup(os) {
  const events = {};
  const frames = new Map();
  let id = 0, clock = 0, writes = 0;
  const dom = {
    innerWidth: 400, innerHeight: 800,
    addEventListener: (name, fn) => { events[name] = fn; },
    removeEventListener: name => { delete events[name]; },
  };
  const sub = (key, fn) => {
    events[key] = fn;
    return { remove: () => { delete events[key]; } };
  };
  const modules = {
    'react-native': {
      Platform: { OS: os },
      AppState: { currentState: 'active', addEventListener: sub },
      Animated: {
        Value: class {
          constructor(v) { this.value = v; }
          setValue(v) { assert.ok(Number.isFinite(v)); this.value = v; writes++; }
        },
        spring: v => ({ start() { v.setValue(0); } }),
      },
    },
    '../perfProbe': { perfCount() {} },
    'expo-sensors': { DeviceMotion: {
      isAvailableAsync: async () => true,
      setUpdateInterval: ms => { events.interval = ms; },
      addListener: fn => sub('sample', fn),
    }},
    'expo-screen-orientation': {
      getOrientationAsync: async () => 1,
      addOrientationChangeListener: fn => sub('orientation', fn),
    },
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports, require: name => modules[name], window: dom, document: dom,
    performance: { now: () => 500 }, // entire burst delivered in one JS tick
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(key) { frames.delete(key); },
  });
  const t = exports.Tilt;
  const stop = t.acquire();
  await new Promise(resolve => setImmediate(resolve));
  function settle() {
    for (let i = 0; i < 90 && frames.size; i++) {
      const batch = Array.from(frames.values());
      frames.clear();
      clock += 16;
      batch.forEach(fn => fn(clock));
    }
    assert.equal(frames.size, 0);
  }
  return { t, events, stop, settle, frames, writes: () => writes };
}

test('same physical motion across platforms, rates and burst delivery', async () => {
  const xs = [];
  for (const os of ['ios','android']) {
    for (const hz of [30,60]) {
      const { t, events, stop } = await setup(os);
      if (hz === 30) t.setRate('eco');
      assert.equal(events.interval, hz === 30 ? 33 : 16);
      const axes = os === 'ios' ? { gamma: 5, beta: 10, alpha: 90 } : { alpha: 5, beta: 10, gamma: 90 };
      for (let i = 0; i <= hz; i++) events.sample({ rotationRate: { ...axes, timestamp: 1+i/hz } });
      assert.ok(t.x.value < -0.4 && t.y.value > 0.15 && t.y.value < 0.4);
      xs.push(t.x.value);
      const before = t.x.value;
      for (const timestamp of [2,1.99]) events.sample({ rotationRate: { ...axes, timestamp } });
      assert.equal(t.x.value, before);
      stop();
    }
  }
  assert.ok(Math.max(...xs) - Math.min(...xs) < 0.01);
});

test('quiet at rest, landscape axes, background stop and shared shake subscription', async () => {
  const { t, events, stop, writes } = await setup('android');
  const release = t.acquire({visual:false});
  let samples = 0;
  t.onSample(() => samples++);
  const sample = (timestamp, alpha) => events.sample({
    rotationRate: { timestamp, alpha, beta: 0, gamma: 60 }, acceleration: {x:1,y:0,z:0}
  });
  for (let i=0; i<60; i++) sample(i/60, 0.2);
  assert.equal(writes(),0);
  events.orientation({ orientationInfo:{ orientation:3 } });
  sample(1, 50);
  assert.ok(t.x.value > 0 && t.y.value === 0);
  events.change('background');
  assert.equal(t.running,false);
  assert.equal(t.x.value,0);
  events.change('active');
  stop();
  const n = writes();
  sample(12,40); sample(12.05,40);
  assert.equal(samples,63);
  assert.equal(writes(),n);
  release();
  assert.equal(t.running,false);
});

test('web is idle until hover, ignores touch and dragging and stops after settling', async () => {
  const { t, events, frames, stop, settle } = await setup('web');
  assert.ok(t.running);
  events.pointermove({pointerType:'touch'});
  events.pointermove({buttons:1});
  assert.equal(frames.size,0);
  for (let i=0;i<30;i++) events.pointermove({clientX:400,clientY:0});
  assert.equal(frames.size,1);
  settle();
  assert.ok(t.x.value > 0.99 && t.y.value < -0.99);
  events.pointerleave();
  settle();
  assert.equal(t.x.value,0);
  assert.equal(t.y.value,0);
  stop();
  assert.equal(t.running,false);
  assert.equal(events.pointermove,undefined);
});
