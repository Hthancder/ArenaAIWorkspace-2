const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('followed-chart sync does not latch after a failed launch fetch', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../../src/context/HolySicContext.tsx'),
    'utf8'
  );
  const start = source.indexOf('// on launch (and when the connection comes back)');
  const end = source.indexOf('// Similar songs can extend', start);
  const effect = source.slice(start, end);

  assert.ok(start >= 0 && end > start, 'chart sync effect should remain identifiable');
  assert.match(effect, /if\s*\(!due\.length\)\s*return;\s*chartSyncRan\.current\s*=\s*true/);
  assert.match(effect, /if\s*\(!list\.length\)\s*failed\s*=\s*true/);
  assert.match(effect, /if\s*\(!cancelled && failed\)\s*chartSyncRan\.current\s*=\s*false/);
});
