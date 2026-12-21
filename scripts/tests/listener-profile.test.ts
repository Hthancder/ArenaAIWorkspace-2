import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, graphemes, mergeProfile, readProfile, tidySignature } from '../../src/services/ui/listenerProfile';

test('D.4: graphemes include Vietnamese marks, emoji families, flags and skin tones', () => {
  const family = '👨‍👩‍👧‍👦';
  assert.equal(graphemes('Ha\u0300' + family + '🇻🇳💪🏾').length, 5);
  assert.equal(tidySignature('  Mèo\nnghe   '), 'Mèo nghe');
  assert.equal(readProfile(JSON.stringify({ ...blank, signature: family.repeat(60) })).signature, family.repeat(60));
  assert.throws(() => readProfile(JSON.stringify({ ...blank, signature: family.repeat(61) })));
});

test('D.4: refuse remote, non-JPEG, oversized or corrupt photo data', () => {
  for (const photo of ['https://invalid.test/p.jpg', 'file:///source.heic', 'data:image/svg+xml;base64,AAAA',
     'data:image/jpeg;base64,/9j/' + 'a'.repeat(786432), false]) {
    assert.throws(() => readProfile(JSON.stringify({ ...blank, photo })));
  }
});

test('D.4: keep latest signature when removing photo, detect same-field conflicts', () => {
  const prev = { ...blank, signature: 's', photo: 'data:image/jpeg;base64,/9j/AAA=', showHome: true };
  const current = { ...prev, signature: 'new', revision: 1 };
  const merged = mergeProfile(prev, current, { ...prev, photo: '' });
  assert.deepEqual(merged.next, { ...current, photo: '', revision: 2 });
  const conflict = mergeProfile(prev, current, { ...prev, signature: 'mine' });
  assert.equal(conflict.conflict, 'signature');
  assert.equal(mergeProfile(prev, prev, { ...blank, showHome: true }).next?.showHome, false);
});

test('D.4: older Hermes without Intl.Segmenter keeps marks and compound emoji intact', () => {
  const original = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
  if (original) Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true });
  try {
    assert.deepEqual(graphemes('Ha\u0300👨‍👩‍👧‍👦🇻🇳💪🏾'), ['H','à','👨‍👩‍👧‍👦','🇻🇳','💪🏾']);
  } finally {
    if (original) Object.defineProperty(Intl, 'Segmenter', original);
  }
});
