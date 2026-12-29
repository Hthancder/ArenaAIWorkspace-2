const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('src/components/audio/EqControls.tsx', 'utf8');

test('EQ fader only marks a held edit after the finger actually moves', () => {
  const between = (start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + start.length);
    return from < 0 || to < 0 ? undefined : source.slice(from, to);
  };
  const grant = between('onPanResponderGrant:', 'onPanResponderMove:');
  const move = between('onPanResponderMove:', 'onPanResponderRelease:');

  assert.ok(grant, 'fader grant handler exists');
  assert.ok(move, 'fader move handler exists');
  assert.match(move, /if\s*\(v\s*===\s*live\.current\.last\)\s*return/);
  assert.match(move, /if\s*\(!grabbed\.current\)\s*\{\s*grabbed\.current\s*=\s*true;\s*cb\.current\.onGrab\?\.\(\)/);
});
