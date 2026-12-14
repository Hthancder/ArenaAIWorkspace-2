// Exercise the real schedule effects with React Native's window alias and no browser DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function scheduleEffect(root, screen) {
  const filename = path.join(root, 'src/components/screens', screen + '.tsx');
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  const callbacks = [];
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect') {
      const callback = node.arguments[0];
      if (callback && /watchMusicSchedules\(/.test(callback.getText(source))) callbacks.push(callback);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(callbacks.length, 1, screen);
  return ts.transpileModule('(' + callbacks[0].getText(source) + ')', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

async function exercise(effect, os, expectedEvents) {
  let refreshed = 0;
  let subscriptions = 0;
  let onAppState;
  const registered = new Map();
  const eventTarget = (prefix) => ({
    addEventListener(name, fn) { registered.set(prefix + name, fn); },
    removeEventListener(name, fn) {
      assert.equal(registered.get(prefix + name), fn);
      registered.delete(prefix + name);
    },
  });
  const subscribe = () => {
    subscriptions++;
    return () => { subscriptions--; };
  };
  const scope = {
    Platform: { OS: os },
    activeTab: 'home', djEntries: true, opened: undefined,
    setScheduleRows() {}, setScheduleOpen() {}, setScheduleReadAt() {},
    setRows() {}, setDetail() {}, setUnavailable() {}, setReadable() {}, setLoadFailed() {},
    setDraftViews() {}, setSourceNames() {},
    mounted: {}, reload: {},
    AppState: {
      addEventListener(name, fn) {
        assert.equal(name, 'change');
        onAppState = fn;
        return { remove: subscribe() };
      },
    },
    watchMusicSchedules: subscribe,
    aiSettingsRepository: { subscribe },
    musicSchedulingEnabled: async () => { refreshed++; return false; },
    clearTimeout,
  };
  if (os === 'web') {
    scope.window = eventTarget('window:');
    scope.document = { hidden: false, ...eventTarget('document:') };
  } else {
    scope.window = scope;
  }
  const cleanup = vm.runInNewContext(effect, scope)();
  assert.equal(refreshed, 1);
  assert.equal(subscriptions, 3);
  onAppState('active');
  assert.equal(refreshed, 2);
  assert.deepEqual([...registered.keys()].sort(), expectedEvents);
  if (os === 'web') {
    registered.get('window:storage')({ key: null });
    assert.equal(refreshed, 3);
  }
  cleanup();
  assert.equal(subscriptions, 0);
  assert.equal(registered.size, 0);
}

async function main() {
  const root = process.argv[2] || path.join(__dirname, '..', '..');
  const screens = {
    HomeScreen: ['document:visibilitychange', 'window:storage'],
    MusicSchedulePanel: ['document:visibilitychange', 'window:focus', 'window:storage'],
    MusicScheduleHistory: ['window:storage'],
  };
  const failures = [];
  for (const [screen, events] of Object.entries(screens)) {
    const effect = scheduleEffect(root, screen);
    for (const os of ['ios', 'web']) {
      try {
        await exercise(effect, os, os === 'web' ? events : []);
        console.log('PASS', screen, os);
      } catch (error) {
        failures.push([screen, os, error.message].join(' '));
      }
    }
  }
  assert.deepEqual(failures, []);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
