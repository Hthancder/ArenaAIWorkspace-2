import {test} from 'node:test';
import assert from 'node:assert/strict';
import {savedAlbums,sameDownload,readableRows,type Downloads} from '../../src/services/home/savedAlbum';
import {mapItunesTrack} from '../../src/services/providers/itunesProvider';
import {confirmed,plan,undoPlan,matches, type Review} from '../../src/services/home/homeQueue';
import {homeFeature} from '../../src/services/home/homeFeature';
import {DEFAULT_HOME} from '../../src/services/home/homeLayout';
import {devicePlaybackOnly} from '../../src/services/audio/devicePlayback';
function copies(){
  const index:Downloads={};
  for(const i of [6,2,5]){
    const track=mapItunesTrack({trackId:i,collectionId:700,collectionName:'Test',trackName:'Same title',
      artistName:'A',trackNumber:i,discNumber:1,discCount:1,trackCount:8,
      artworkUrl100:'https://remote.test/art.jpg',previewUrl:'https://remote.test/preview'})!;
    index[track.id]={track,downloadedAt:123,sizeBytes:440,localUri:'blob:'+i,qualityLabel:'AAC'};
  }
  return index;
}
const all=(index:Downloads)=>savedAlbums(index,()=>false)[0];
test('verified order, partial counts and no remote album art or preview',()=>{
  const index=copies(),a=all(index);
  assert.equal(a.trackCount,8);
  assert.deepEqual(a.tracks.map(t=>t.id),['itunes-2','itunes-5','itunes-6']);
  assert.ok(a.tracks.every(t=>devicePlaybackOnly(t,true)&& !t.streamUrl && !t.artworkUrl));
  assert.ok(index['itunes-2'].track.streamUrl);
  assert.ok(homeFeature(DEFAULT_HOME,null,undefined,[a],false,()=>false));
  assert.equal(homeFeature(DEFAULT_HOME,a.tracks[0],undefined,[a],false,()=>false),null);
  assert.equal(homeFeature({...DEFAULT_HOME,doors:['album:700']},null,undefined,[a],false,()=>false),null);
});
test('two discs sort by disc then number without claiming a per-disc total',()=>{
  const index=copies();
  index['itunes-2'].track.albumPosition={disc:2,number:1};
  assert.deepEqual(all(index).tracks.map(t=>t.id),['itunes-5','itunes-6','itunes-2']);
  assert.equal(all(index).trackCount,undefined);
});
test('unusable, untrusted and blocked entries never join the album',()=>{
  const index=copies();
  index['itunes-2'].localUri='https://remote.test/2';
  index['itunes-6'].track.exactAppleRecording=true;
  assert.equal(savedAlbums(index,t=>t.id==='itunes-5').length,0);
  const copy=all(index).tracks[0];
  assert.equal(sameDownload(copy,{...index[copy.id],downloadedAt:456}),false);
  assert.equal(sameDownload(copy,{...index[copy.id],track:{...copy,albumId:'900'}}),false);
});
test('probe drops a missing file, a read error and a cancelled batch',async()=>{
  const index=copies(),a=all(index);
  const rows=await readableRows(a.tracks,index,async uri=>{
    if(uri==='blob:2')throw Error();
    return uri==='blob:6';
  });
  assert.deepEqual(rows.map(t=>t.id),['itunes-6']);
  let active=true;
  assert.deepEqual(await readableRows(a.tracks,index,async()=>{active=false;return true},()=>active),[]);
});
test('old downloads and ambiguous slots use explicit tap order, never guess',()=>{
  const index=copies();
  index['itunes-5'].track.albumPosition=undefined;
  assert.equal(all(index).ordered,false);
  index['itunes-5'].track.albumPosition=index['itunes-2'].track.albumPosition;
  const a=all(index);
  assert.equal(a.ordered,false);
  const current=a.tracks[0];
  const review:Review={queue:[current,current],current,index:0,repeat:'ONE',shuffle:false,online:false,downloads:index,token:1};
  const change=plan(review,a.tracks,[2,0],'next',true)!;
  assert.deepEqual(change.rows.map(t=>t.id),[a.tracks[2].id,current.id]);
  const after={...review,queue:change.after};
  assert.ok(confirmed(change,after));
  assert.deepEqual(undoPlan(change,after)?.after,review.queue);
  assert.equal(matches(review,{...review,downloads:{...index}}),false);
  assert.equal(plan({...review,downloads:{}},a.tracks,[1],'end'),null);
});
