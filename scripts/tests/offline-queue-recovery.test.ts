import { strict as assert } from 'node:assert';
import { recordOfflineAdvance, restoreOfflineOccurrences } from '../../src/services/playback/offlineQueueRecovery';

const current = {id:'a', local:true};
const online = {id:'same', local:false};
const device = {id:'b', local:true};
const tail = {id:'c', local:true};
const queue = [current,online,online,device,tail];
const waiting = (track:typeof current) => !track.local;
const skipped = recordOfflineAdvance(undefined,queue,0,3,waiting);
assert.ok(skipped);
assert.deepEqual(skipped.skipped,[1,2]);
const next = restoreOfflineOccurrences(queue,3,skipped,()=>true);
assert.deepEqual(next,{queue:[current,device,online,online,tail],index:1});
assert.equal(next?.queue[next.index],device);
assert.equal(restoreOfflineOccurrences([...queue],3,skipped,()=>true),undefined);
assert.equal(restoreOfflineOccurrences(queue,2,skipped,()=>true),undefined);
assert.equal(restoreOfflineOccurrences(queue,3,skipped,track=>track!==online),undefined);
assert.deepEqual(recordOfflineAdvance(skipped,queue,3,4,waiting)?.skipped,[1,2]);
assert.equal(recordOfflineAdvance(undefined,queue,0,1,waiting),undefined);
const missingPinned = {...online,savedAlbumAt:123};
const mixedQueue = [current,missingPinned,online,device,tail];
const recoverable = recordOfflineAdvance(undefined,mixedQueue,0,3,waiting);
assert.ok(recoverable);
assert.deepEqual(restoreOfflineOccurrences(mixedQueue,3,recoverable,()=>true),
  {queue:[current,missingPinned,device,online,tail],index:2},
  'Reconnect must only requeue the network track, without moving the missing pinned download');
assert.equal(recordOfflineAdvance(undefined,mixedQueue,0,2,waiting),undefined);
console.log('PASS duplicate occurrences, stable cursor, stale snapshot, blocked tracks and missing pinned downloads.');
