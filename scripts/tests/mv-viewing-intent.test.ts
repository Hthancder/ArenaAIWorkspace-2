import assert from 'node:assert/strict';
import test from 'node:test';
import { VideoStore } from '../../src/services/video/videoStore';

test('a manual camera request records its exact occurrence and publishes once', () => {
  let updates = 0;
  const unsubscribe = VideoStore.subscribe(() => { updates++; });
  try {
    VideoStore.request('studio', 0);
    VideoStore.request('studio', 0);
    assert.deepEqual(VideoStore.get().requested, { trackId: 'studio', owner: 0 });
    assert.equal(updates, 1);
    VideoStore.request('studio', 1);
    assert.equal(VideoStore.get().requested?.owner, 1);
    assert.equal(updates, 2);
  } finally {
    unsubscribe();
  }
});

test('a decoder handoff only transfers the manual request of its own old occurrence', () => {
  VideoStore.request('studio', 20);
  VideoStore.transferRequest('live', 20, 21);
  VideoStore.transferRequest('studio', 19, 21);
  assert.deepEqual(VideoStore.get().requested, { trackId: 'studio', owner: 20 });
  VideoStore.transferRequest('studio', 20, 21);
  assert.deepEqual(VideoStore.get().requested, { trackId: 'studio', owner: 21 });
  VideoStore.retry('live', 22);
  assert.deepEqual(VideoStore.get().requested, { trackId: 'live', owner: 22 });
  assert.equal(VideoStore.get().attempt, 1);
});
