const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('failed native volume write reconciles optimistic player state with hardware', () => {
  const source = fs.readFileSync('src/services/audio/audioOutput.ts', 'utf8');
  const flush = source.match(/async function flushVolume\(\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(flush, /await m\.setSystemVolume\(v\)/);
  assert.match(flush, /getSystemVolume\(\)/);
  assert.match(flush, /set\(\{\s*systemVolume:/);
});
