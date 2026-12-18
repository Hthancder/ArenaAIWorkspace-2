import assert from 'node:assert/strict';
import test from 'node:test';
import {
  downloadedView, isCopy, legacyName, matchingDownload, MAX_ART_BYTES, mergeDownloadChanges, newCopy,
  rasterType, safeCoverUrl, sameAudio, withFileDetails,
} from '../../src/services/download/downloadRecord';
import type {DownloadedTrackMeta, Track} from '../../src/types/music';
import {webOfflineArtworkKey} from '../../src/services/storage/webOfflineArtwork';
import {webOfflineAudioKey} from '../../src/services/storage/webOfflineAudio';

const t: Track={id:'ca/khúc',artist:'Ánh Mưa',title:'Mùa gió',source:'audius',durationSec:180,
  artworkUrl:'https://media.invalid/sleeve.png',isrc:'A',albumId:'original'};
const old: DownloadedTrackMeta={track:t,localUri:'blob:old',downloadedAt:200,qualityLabel:'MP3',sizeBytes:100};
const current={...old,audioCopy:newCopy(),localUri:'blob:current'};
const recovered={...current,artworkLocalUri:'blob:artwork',artworkCopy:newCopy(),artworkBytes:10000,
  track:{...t,album:'Bên hiên'}};

test('download ownership is a file generation, not a normalized song name or a stale URL',()=>{
  const other='ca:khúc';
  assert.equal(legacyName(other),legacyName(t.id));
  const copies=new Set(Array.from({length:250},()=>newCopy()));
  assert.equal(copies.size,250);
  assert.ok([...copies].every(isCopy));
  assert.ok(!isCopy('../my-photo.jpg'));
  assert.equal(webOfflineAudioKey(t.id),webOfflineAudioKey(other));
  assert.notEqual(webOfflineAudioKey(t.id,current.audioCopy),webOfflineAudioKey(other,newCopy()));
  assert.notEqual(webOfflineArtworkKey(t.id,recovered.artworkCopy),webOfflineArtworkKey(other,newCopy()));
  assert.ok(sameAudio(old,{...old,localUri:'blob:fresh'}));
  assert.ok(!sameAudio(current,{...current,audioCopy:newCopy()}));
});
test('repaired art and user folder changes commute; removal/replacement beats any late completion',()=>{
  const d={[t.id]:current};
  const changes=mergeDownloadChanges(d,[{kind:'folder',expected:current,folder:'Đọc sách'}])!;
  const request={kind:'details' as const,expected:current,row:recovered};
  const saved=mergeDownloadChanges(changes,[request])!;
  assert.equal(saved[t.id].folder,'Đọc sách');
  assert.equal(saved[t.id].artworkLocalUri,'blob:artwork');
  assert.equal(mergeDownloadChanges(saved,[request]),null);
  assert.equal(mergeDownloadChanges({},[request]),null);
  assert.equal(mergeDownloadChanges({[t.id]:{...current,audioCopy:newCopy()}},[request]),null);
  assert.equal(mergeDownloadChanges(d,[{kind:'add',row:current}]),null);
  assert.equal(mergeDownloadChanges(d,[{kind:'remove',expected:old}]),null);
  assert.deepEqual(mergeDownloadChanges(saved,[{kind:'remove',expected:recovered}]),{});
  assert.equal(mergeDownloadChanges(d,[{kind:'add',row:{...old,track:{...t,id:'__proto__'}}}]),null);
});
test('a late retry must not overwrite a newer definitive missing-cover result',()=>{
  const expected={...current,detailsPending:true};
  const later={kind:'details' as const,expected,row:expected};
  const resolved=mergeDownloadChanges({[t.id]:expected},[
    {kind:'details',expected,row:{...expected,detailsPending:false}},
  ])!;
  const folder=mergeDownloadChanges(resolved,[{kind:'folder',expected,folder:'Sách'}])!;
  assert.equal(folder[t.id].detailsPending,false);
  assert.equal(folder[t.id].folder,'Sách');
  assert.equal(mergeDownloadChanges(folder,[later]),null);
});
test('same spelling is not the same recording; do not cross an album, ISRC or provider boundary',()=>{
  const d={[t.id]:recovered};
  for(const wrong of [{source:'deezer' as const},{exactAppleRecording:true as const},{isrc:'B'},
    {id:'ca:khúc'},{albumId:'live'},{savedAlbumAt:199}])assert.ok(!matchingDownload({...t,...wrong},d));
  assert.equal(matchingDownload({...t,savedAlbumAt:200},d),recovered);
  const view=downloadedView({...t,artworkUrl:'blob:expired'},d,false);
  assert.equal(view.artworkUrl,'blob:artwork');
  assert.equal(view.album,'Bên hiên');
  const custom='file:///Documents/custom/user.png';
  assert.equal(downloadedView({...t,artworkUrl:custom},d,false).artworkUrl,custom);
  assert.equal(downloadedView(t,{},false).artworkUrl,'');
  assert.equal(downloadedView(t,{},true).artworkUrl,t.artworkUrl);
});
test('tag fill keeps Vietnamese edits and artwork, corrects an estimate, rejects invalid time/year',()=>{
  const input={...t,durationEstimated:true,genre:'Riêng'};
  const result=withFileDetails(input,{title:'Do not replace',artist:'Do not replace',durationSec:108.2,
    album:' Gió tháng Sáu ',year:2024,genre:'Other'});
  assert.deepEqual([result.title,result.artist,result.album,result.genre,result.artworkUrl,result.durationSec,
    result.releaseYear,result.durationEstimated],[t.title,t.artist,'Gió tháng Sáu','Riêng',t.artworkUrl,108.2,2024,undefined]);
  assert.deepEqual(withFileDetails(input,{year:-2,durationSec:Infinity}),input);
  assert.equal(withFileDetails(t,{durationSec:1}).durationSec,180);
});
test('reject malformed URLs and oversized, HTML, SVG or synthetic placeholder covers',()=>{
  for(const bad of ['javascript:x','file:///etc/file','blob:expired','http://user:p@media.invalid/',
    'bad','https://example.test/a\nb'])assert.equal(safeCoverUrl(bad),undefined);
  assert.equal(safeCoverUrl('//media.invalid/s.png'),'https://media.invalid/s.png');
  assert.equal(safeCoverUrl('http://img.mzstatic.com/s.png'),'https://img.mzstatic.com/s.png');
  for(const bad of ['<html>Not found</html>','<svg>hello</svg>','<!DOCTYPE html>'])assert.equal(rasterType(Buffer.from(bad)),undefined);
  const tooLarge=new Uint8Array(MAX_ART_BYTES+1);
  tooLarge.set([255,216,255]);assert.equal(rasterType(tooLarge),undefined);
  assert.equal(rasterType(tooLarge.subarray(0,12)),'image/jpeg');
});
