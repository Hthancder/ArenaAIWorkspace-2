import assert from 'node:assert/strict';
import test from 'node:test';
import {forgetPlaybackSession} from '../../src/services/storage/forgetPlaybackSession';

test('failed durable session clear preserves the playback recovery receipt',()=>{
  let receiptsForgotten=0;
  const result=forgetPlaybackSession(async()=>false,async()=>{receiptsForgotten++});
  return result.then(value=>{
    assert.equal(value,false);
    assert.equal(receiptsForgotten,0,'failed clear must preserve recovery evidence');
  });
});

test('successful clear removes the receipt; receipt failure is reported',async()=>{
  let receiptsForgotten=0;
  assert.equal(await forgetPlaybackSession(async()=>true,async()=>{receiptsForgotten++}),true);
  assert.equal(receiptsForgotten,1);
  assert.equal(await forgetPlaybackSession(async()=>true,async()=>{throw Error('disk')}),false);
});
