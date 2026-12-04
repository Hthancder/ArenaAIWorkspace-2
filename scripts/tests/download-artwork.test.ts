import assert from 'node:assert/strict';
import { restoreWebOfflineArtwork, webOfflineArtworkKey } from '../../src/services/storage/webOfflineArtwork';

async function main() {
  assert.equal(webOfflineArtworkKey('artist/track 01'), '/__holysic_offline_art__/artist_track_01');
  let requested = '';
  const storage = {
    async open(name: string) {
      assert.equal(name, 'holysic-offline-art-v1');
      return {
        async match(key: string) {
          requested = key;
          return new Response(new Blob(['cover'], { type: 'image/jpeg' }), { status: 200 });
        },
      } as unknown as Cache;
    },
  } as Pick<CacheStorage, 'open'>;
  const restored = await restoreWebOfflineArtwork('cover-id', storage, () => 'blob:restored-cover');
  assert.equal(restored, 'blob:restored-cover');
  assert.equal(requested, webOfflineArtworkKey('cover-id'));

  const missing = await restoreWebOfflineArtwork('missing', {
    async open() { return { async match() { return undefined; } } as unknown as Cache; },
  }, () => 'never');
  assert.equal(missing, undefined);
  console.log('✓ offline cover cache keys are safe and artwork object URLs are restored from Cache Storage');
}

void main();
