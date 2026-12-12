import assert from 'node:assert/strict';
import type { Track } from '../../src/types/music';
import { createQueueAppendOwner } from '../../src/services/playback/queueAppendReceipt';

async function run() {
  const repeated = {id:'same'} as Track;
  const existing = [repeated,repeated];
  const expected = {queue:existing,index:1,token:4};
  const owner = createQueueAppendOwner();
  assert.equal(owner.begin('new-play',expected,{...expected,token:5},[repeated]),undefined);
  assert.equal(owner.read('new-play'),'not_applied');
  assert.equal(owner.begin('new-index',expected,{...expected,index:0},[repeated]),undefined);
  assert.equal(owner.begin('replacement',expected,{...expected,queue:[...existing]},[repeated]),undefined);

  const next = owner.begin('confirmed',expected,expected,[repeated])!;
  assert.equal(next.length,3);
  assert.equal(next[1],repeated);
  const awaiting = owner.wait('confirmed');
  owner.observe([...existing,repeated]);
  assert.equal(owner.read('confirmed'),'unknown','the same track ID is not proof');
  owner.observe(next);
  assert.equal(await awaiting,'applied');
  assert.equal(owner.begin('confirmed',expected,expected,[repeated]),undefined);
  owner.observe([]);
  assert.equal(owner.read('confirmed'),'applied','the receipt records the succeeded action, not the current queue');
  assert.equal(createQueueAppendOwner().read('confirmed'),'unknown','after restart the in-process owner cannot infer a receipt');
  console.log('PASS exact append receipts, duplicate occurrences, changed snapshot and restart without evidence');
}
void run();
