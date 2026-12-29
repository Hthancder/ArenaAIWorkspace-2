import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTapLive } from '../../src/services/lyrics/tapBatch';

test('rapid taps advance immediately but only redraw the latest state once per frame', () => {
  const frames: Array<() => void> = [];
  const live = createTapLive(fn => frames.push(fn));
  const paints: number[] = [];
  const off = live.subscribe(() => paints.push(live.get().next));
  for (let n = 1; n <= 24; n++) {
    live.set({ next: n, times: [...live.get().times, n / 10] });
    assert.equal(live.get().next, n);
  }
  assert.equal(paints.length, 0);
  assert.equal(frames.length, 1);
  frames.shift()!();
  assert.deepEqual(paints, [24]);
  assert.equal(live.get().times.length, 24);
  live.set({ next: 25 });
  off();
  frames.shift()!();
  assert.deepEqual(paints, [24]);
});
