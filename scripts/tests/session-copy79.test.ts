import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sessionDownload,sessionCopyMissing} from '../../src/services/playback/sessionCopy';
import {artworkLookup} from '../../src/services/download/artworkLookup';
import type {DownloadedTrackMeta,Track} from '../../src/types/music';

const song:Track={id:'itunes-1',title:'Mưa',artist:'An',source:'itunes',album:'Đêm mùa hạ',
  albumId:'a24',isrc:'VN12324',durationSec:120,artworkUrl:'https://example.test/image'};
const row:DownloadedTrackMeta={track:song,localUri:'blob:correct',qualityLabel:'WAV',sizeBytes:2048,downloadedAt:100,artworkLocalUri:'blob:art24'};
const newer={...row,track:{...song,albumId:'a12',isrc:'VN12312'},localUri:'blob:wrong',downloadedAt:120,artworkLocalUri:'blob:art12'};
const map={'itunes-1':row}, replaced={'itunes-1':newer};
test('saved cues never adopt the replacement same-ID download, even with matching duration/title',()=>{
  const offline={...song,source:'offline' as const};
  assert.equal(sessionDownload(offline,map),row);
  assert.equal(sessionDownload(offline,replaced),undefined);
  assert.equal(sessionCopyMissing(offline,map),false);
  assert.equal(sessionCopyMissing(song,replaced),true);
  assert.equal(sessionCopyMissing(offline,replaced),true);
  assert.equal(sessionCopyMissing({...song,exactAppleRecording:true},map),false);
  assert.equal(sessionDownload({...song,exactAppleRecording:true},map),undefined);
  assert.equal(sessionCopyMissing({...song,savedAlbumAt:100},map),false);
  assert.equal(sessionCopyMissing({...song,savedAlbumAt:90},map),true);
  assert.equal(sessionCopyMissing({...song,savedAlbumAt:100},{'itunes-1':{...row,ambiguousLegacy:true}}),true);
});
test('safe track-bound artwork always respects own artwork and refuses a mismatched downloaded edition',()=>{
  const normalize=(s?:string)=>s??'';
  const own='data:image/png;base64,original';
  assert.equal(artworkLookup(map,false,normalize)(own,song.id,song),own);
  assert.equal(artworkLookup(map,false,normalize)(song.artworkUrl,song.id,song),'blob:art24');
  assert.equal(artworkLookup(replaced,false,normalize)(song.artworkUrl,song.id,song),'');
  assert.equal(artworkLookup(replaced,false,normalize)('blob:art12',song.id,song),'');
  assert.equal(artworkLookup(replaced,true,normalize)(song.artworkUrl,song.id,song),song.artworkUrl);
  assert.equal(artworkLookup(replaced,true,normalize)(song.artworkUrl,song.id,{...song,source:'offline'}),'');
});
