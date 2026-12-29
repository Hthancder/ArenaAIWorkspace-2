import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTopSongs } from '../../src/services/discovery/chartsService';

test('retry an empty chart immediately; reuse successful results only for the same country', async () => {
  const original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    const entry = requests === 1 ? [] : [{
      id: { attributes: { 'im:id': String(requests) } },
      'im:name': { label: 'Example' },
      'im:artist': { label: 'Artist' },
    }];
    return new Response(JSON.stringify({ feed: { entry } }));
  };
  try {
    assert.deepEqual(await fetchTopSongs('vn', null, 7), []);
    assert.equal((await fetchTopSongs('vn', null, 7))[0]?.id, 'itunes-2');
    assert.equal((await fetchTopSongs('vn', null, 7))[0]?.id, 'itunes-2');
    assert.equal((await fetchTopSongs('jp', null, 7))[0]?.id, 'itunes-3');
    assert.equal(requests, 3);
  } finally {
    globalThis.fetch = original;
  }
});
