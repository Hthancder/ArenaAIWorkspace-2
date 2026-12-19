import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track} from '../../src/types/music';
import {entry} from '../../src/services/playback/playerLook';
import {addDraftBatch,draftKey,draftStatus,draftTrack,roundWithDraft,sameDraftAnchor,undoDraftBatch,type DraftAnchor} from '../../src/services/playback/queueDraft';

const song=(id:string,albumId=id):Track=>({id,albumId,title:'Bến sương',album:albumId,artist:'An Lâm',
   durationSec:60,source:'audius',artworkUrl:''});
const a=entry(song('current')),old=entry(song('existing'));
const stage={queue:[a,old],index:0,token:3,shuffle:false,repeat:'OFF'} satisfies DraftAnchor;
const live=entry(song('shared','2012')),studio=entry(song('shared','2024'));
const saved={track:studio,downloadedAt:87,localUri:'blob:exact',sizeBytes:452,qualityLabel:'WAV'};
const status=(t:Track,index={},online=false)=>draftStatus(t,index,online,{},true,false,false);

test('Draft preserves different editions; an exact downloaded copy cannot drift to a new cache generation or source',()=>{
  assert.notEqual(draftKey(live),draftKey(studio));
  const copy=draftTrack(studio,{shared:saved});
  assert.equal(copy.savedAlbumAt,87);
  assert.equal(status(copy,{shared:saved}),'saved');
  assert.equal(status(copy,{shared:{...saved,downloadedAt:88}},true),'missing');
  assert.equal(draftTrack(live,{shared:saved}).savedAlbumAt,undefined);
  assert.equal(status(draftTrack(live,{shared:saved}),{shared:saved}),'unsupported');
  assert.equal(draftTrack({...song('itunes-83'),source:'itunes'},{}).exactAppleRecording,true);
  assert.equal(status({...song('zing-exact'),source:'zing'}, {},true),'unsupported');
});

test('Applying preserves the exact active occurrence, Undo removes only untouched future rows and keeps unrelated edits',()=>{
  assert.equal(sameDraftAnchor(stage,{...stage,token:4}),false);
  assert.equal(sameDraftAnchor(stage,{...stage,queue:[...stage.queue]}),false);
  const later=entry(song('new'));
  const result=addDraftBatch(stage,[live,studio],'next')!;
  assert.deepEqual(result,[a,live,studio,old]);
  const reread={...stage,queue:[...result,later]};
  assert.deepEqual(undoDraftBatch(reread,[live,studio]),[a,old,later]);
  assert.equal(undoDraftBatch({...reread,index:1},[live,studio]),undefined);
  assert.equal(undoDraftBatch({...reread,queue:[a,studio,old]},[live,studio]),undefined);
});

test('Shuffle inserts the batch ahead or behind the live order, and refuses Undo after a drafted occurrence has played',()=>{
  const third=entry(song('third')),anchor={...stage,queue:[a,old,third],shuffle:true};
  const round={queue:anchor.queue,at:0,past:[],pending:[2,1]};
  const tail=addDraftBatch(anchor,[live,studio],'end')!;
  const next=addDraftBatch(anchor,[live,studio],'next')!;
  assert.deepEqual(roundWithDraft(round,tail,[live,studio],'end').pending,[2,1,3,4]);
  assert.deepEqual(roundWithDraft(round,next,[live,studio],'next').pending,[1,2,4,3]);
  assert.deepEqual(undoDraftBatch({...anchor,queue:next,index:4},[live,studio],[1,2,3]),[a,old,third]);
  assert.equal(undoDraftBatch({...anchor,queue:next,index:4},[live,studio],[2,3]),undefined);
});
