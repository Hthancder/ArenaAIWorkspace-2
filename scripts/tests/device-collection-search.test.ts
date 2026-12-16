import test from 'node:test';
import assert from 'node:assert/strict';
import type {DownloadedTrackMeta,Track} from '../../src/types/music';
import {deviceIndex} from '../../src/services/search/deviceSearch';
import {deviceArtists} from '../../src/services/library/deviceArtists';
import {deviceCollectionIndex,matchDeviceCollections} from '../../src/services/library/deviceCollectionSearch';

const copy=(id:string,fields:Partial<Track>={},meta:Partial<DownloadedTrackMeta>={}):DownloadedTrackMeta=>({
  track:{id,title:'Gió qua đồi',artist:'An Nhiên',artistId:'81',album:'Cánh đồng',albumId:'10',
    source:'itunes',durationSec:60,artworkUrl:'https://img.invalid',streamUrl:'https://audio.invalid',
    releaseYear:2020,...fields},
  localUri:'blob:'+id,downloadedAt:100,qualityLabel:'AAC',sizeBytes:240,...meta,
});
function build(data:DownloadedTrackMeta[]) {
  const downloads=Object.fromEntries(data.map(m=>[m.track.id,m]));
  const verified=deviceIndex([],downloads,m=>m.track.id!=='missing',()=>undefined);
  return deviceCollectionIndex(deviceArtists(verified,downloads,t=>t.id==='blocked'),downloads);
}
test('accent-folded album titles and multiword credit find exact saved editions, not mixed IDs',()=>{
  const idx=build([
    copy('song2',{albumPosition:{disc:1,number:2,total:6}}),
    copy('song1',{albumPosition:{disc:1,number:1,total:6}},{artworkLocalUri:'blob:cached'}),
    copy('studio',{albumId:'11',releaseYear:2016}),
    copy('another',{artistId:'82',artist:'Vũ'}),
    copy('extra',{album:'Những cánh đồng dài',albumId:'12'}),
  ]);
  const result=matchDeviceCollections(idx,'CÁNH  ĐỒNG an nhien');
  assert.deepEqual(result.map(h=>h.kind==='album'&&h.albumId),['10','11','12']);
  assert.equal(new Set(result.map(h=>h.key)).size,result.length);
  const a=result[0];
  assert.equal(a.kind,'album');
  if(a.kind!=='album')return;
  assert.deepEqual([a.count,a.total,a.year,a.jacket.id,a.jacket.artworkUrl,a.jacket.streamUrl],
    [2,6,2020,'song1','blob:cached',undefined]);
  assert.deepEqual(matchDeviceCollections(idx,'an nhien').map(h=>h.kind),['artist']);
  assert.deepEqual(matchDeviceCollections(idx,'vu canh dong').map(h=>h.kind==='album'&&h.artist),['Vũ']);
  assert.equal(matchDeviceCollections(idx,'Cánh đồng')[0].title,'Cánh đồng');
});
test('missing, blocked, ambiguous and unsupported album IDs never advertise playable on-device albums',()=>{
  const idx=build([
    copy('missing',{album:'No copy',albumId:'20'}),
    copy('blocked',{album:'No copy',albumId:'21'}),
    copy('ambiguous',{album:'No copy',albumId:'22'},{ambiguousLegacy:true}),
    copy('guessed',{album:'No copy',albumId:undefined}),
    copy('remote-title',{album:'No copy',albumId:'24',source:'deezer'}),
    copy('confirmed',{album:'One on device',albumId:'25'}),
  ]);
  assert.deepEqual(matchDeviceCollections(idx,'no copy'),[]);
  assert.equal(matchDeviceCollections(idx,' ').length,0);
  assert.equal(matchDeviceCollections(idx,'one on device').length,1);
});
test('rank exact name ahead of longer credit names without hiding ambiguous alternatives',()=>{
  const idx=build(['An Hoa','An Chi','An Nhiên','An Trần','An'].map((artist,i)=>
    copy('a'+i,{artist,artistId:String(80+i),albumId:undefined})));
  assert.deepEqual(matchDeviceCollections(idx,'an').map(h=>h.title),['An','An Chi','An Hoa','An Nhiên','An Trần']);
});
