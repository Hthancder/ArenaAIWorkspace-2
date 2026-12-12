// node --test scripts/tests/launch-motion.test.cjs
// Exercise the production controller with a suspended animation driver and a fake AppState.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const source = readFileSync(require.resolve('../../src/components/brand/launchMotion.ts'), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText;

function run(style = 'full', reduce = false, low = false, initial = 'active') {
  const app = { currentState: initial, addEventListener(key, cb) {
    assert.equal(key, 'change');
    app.send = cb;
    return { remove: () => { app.send = null; } };
  }};
  const calls = [], playing = [], running = [], skip = { current: null };
  const driver = () => ({
    start(cb) { playing.push(cb); },
    stop() { this.stopped = true; },
  });
  const Animated = {
    timing(value, config) { calls.push(config); return driver(); },
    parallel: driver,
  };
  const api = {};
  let timer, ends = 0;
  const linear = t => t;
  const deps = { AppState: app, Animated, Easing: { linear, bezier: () => linear } };
  new Function('exports', 'require', 'setTimeout', 'clearTimeout', js)(
    api, name => { assert.equal(name, 'react-native'); return deps; },
    (fn, ms) => (timer = { fn, ms }), () => { timer = null; }
  );
  const val = () => ({ setValue(n) { this.n = n; } });
  const phase = val(), reveal = val();
  const mode = api.launchMode(style, reduce, low);
  const cleanup = api.playLaunch(mode, phase, reveal, skip, on => running.push(on), () => ends++);
  const landed = () => {
    assert.equal(ends, 1);
    assert.equal(reveal.n, 1);
    assert.equal(running.at(-1), false);
    assert.equal(skip.current, null);
    assert.ok(!timer);
    cleanup?.();
    assert.ok(!app.send);
  };
  return { mode, calls, playing, app, skip, cleanup, timer, landed, ends: () => ends };
}

test('full starts one native timeline and reveals home after the greeting', () => {
  const a = run();
  assert.equal(a.calls.length, 2);
  assert.ok(a.calls.every(c => c.useNativeDriver && !c.isInteraction && c.duration === 1260));
  assert.equal(a.calls[0].easing(0.6), 0);
  assert.equal(a.calls[0].easing(1), 1);
  a.playing[0]({ finished: true });
  a.landed();
});
test('reduced motion is fade only, including under power saving', () => {
  const a = run('quick', true, true);
  assert.deepEqual(a.calls.map(c => c.duration), [180]);
  a.playing[0]({ finished: true });
  a.landed();
});
test('quick and power saver omit the long intro', () => {
  for (const a of [run('quick'), run('full', false, true)]) {
    assert.equal(a.mode, 'quick');
    assert.equal(a.calls[0].duration, 360);
    a.cleanup();
  }
});
test('off and background wake skip all animation', () => {
  for (const a of [run('off', true, true), run('full', false, false, 'background')]) {
    assert.deepEqual(a.calls, []);
    a.landed();
  }
});
test('skip ends once, even with delayed completion of a stopped driver', () => {
  const a = run();
  a.skip.current();
  assert.equal(a.skip.current, null);
  assert.equal(a.calls.at(-1).duration, 110);
  a.playing[0]({ finished: false });
  a.playing[1]({ finished: true });
  a.playing[0]({ finished: true });
  a.landed();
});
test('background or return from interruption releases the veil', () => {
  for (const path of [['background'], ['inactive', 'active']]) {
    const a = run();
    for (const state of path) a.app.send(state);
    a.landed();
  }
});
test('a missing animation callback cannot trap the user', () => {
  const a = run();
  assert.equal(a.timer.ms, 1660);
  a.timer.fn();
  a.landed();
});
test('stale callbacks after cleanup cannot close the next replay', () => {
  const a = run();
  a.cleanup();
  a.playing[0]({ finished: true });
  a.timer.fn();
  assert.equal(a.ends(), 0);
  assert.equal(a.skip.current, null);
  assert.equal(a.app.send, null);
});
