const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('bit-perfect unknown-rate track resets the previous track rate before waiting for measurement', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../../src/context/HolySicContext.tsx'),
    'utf8',
  );
  const effectStart = source.indexOf('// Bit-perfect: engine bypass + output sample rate follows the song');
  const effectEnd = source.indexOf('// MIDI sound settings', effectStart);
  assert.ok(effectStart >= 0 && effectEnd > effectStart, 'bit-perfect effect must be present');
  const effect = source.slice(effectStart, effectEnd);
  const fallbackStart = effect.indexOf('// rate not in the metadata: use the one measured from the PCM tap once audio flows');
  const timerStart = effect.indexOf('setTimeout(', fallbackStart);
  assert.ok(fallbackStart >= 0 && timerStart > fallbackStart, 'unknown-rate measurement fallback must be present');
  assert.match(
    effect.slice(fallbackStart, timerStart),
    /AudioOutput\.reset\(\)/,
    'reset the prior track rate before waiting for the new track measurement',
  );
});
