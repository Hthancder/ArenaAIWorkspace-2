import assert from 'node:assert/strict';
import test from 'node:test';

const { mock } = require('bun:test') as {
  mock: { module(path: string, factory: () => object): void; restore(): void };
};

test('a small saturated violet detail cannot recolor a pastel pink sleeve', async () => {
  mock.module('react-native', () => ({ Platform: { OS: 'ios' }, Image: {} }));
  mock.module('../../src/components/ArtworkImage', () => ({ normalizeArtworkUrl: String, decodeSvgDataUri: String }));
  try {
    const { analysePixels } = await import('../../src/services/artwork/artworkColors');
    for (const pink of [[231, 181, 206], [255, 220, 238]]) {
      const colors = analysePixels(Array.from({ length: 100 }, (_, i) =>
        i % 5 === 0 ? [128, 0, 255] : [...pink] as [number, number, number]), 10)!;
      assert.ok(colors.hue > 320 && colors.hue < 345, `got ${colors.primary}`);
      assert.equal(colors.secondary, '#8000ff');
      assert.equal(colors.mono, false);
    }
    assert.equal(analysePixels([[245, 245, 245], [32, 32, 32]])?.mono, true);
  } finally { mock.restore(); }
});
