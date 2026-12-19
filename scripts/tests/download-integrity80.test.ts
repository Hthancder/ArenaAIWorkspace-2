import test from 'node:test';
import assert from 'node:assert/strict';
import {repairDownloadMetadata,wrongAudioLength} from '../../src/services/download/downloadRecord';
import type {DownloadedTrackMeta} from '../../src/types/music';

const original:DownloadedTrackMeta={
  track:{id:'old-audio',title:'Phố mưa',artist:'An Vũ',source:'audius',durationSec:9,
    artworkUrl:'',albumId:'studio',isrc:'VNA012400001'},
  audioCopy:'hs2-r80aud-1-truncatedaudio',
  localUri:'blob:old',sizeBytes:72306,qualityLabel:'MP3',downloadedAt:20,folder:'Tháng mưa',
  artworkCopy:'hs2-r80aud-3-originalartwork',artworkLocalUri:'blob:old-sleeve',artworkBytes:6000,
  withLyrics:true,withMv:true,
};
const fresh:DownloadedTrackMeta={...original,audioCopy:'hs2-r80aud-4-fullcopy',
  localUri:'blob:new',downloadedAt:30,folder:undefined,artworkCopy:undefined,artworkLocalUri:undefined,
  artworkBytes:undefined,withLyrics:false,withMv:false};

test('only immutable modern copies attest the byte length of offline audio',()=>{
  assert.equal(wrongAudioLength(original,29645),true);
  assert.equal(wrongAudioLength(original,0),true);
  assert.equal(wrongAudioLength(original,72306),false);
  assert.equal(wrongAudioLength({...original,audioCopy:undefined},29645),false);
  assert.equal(wrongAudioLength({...original,sizeBytes:0},29645),false);
});

test('only the matching recording inherits the damaged copy’s optional media and folder',()=>{
  const repaired=repairDownloadMetadata(original,fresh)!;
  assert.equal(repaired.audioCopy,fresh.audioCopy);
  assert.equal(repaired.localUri,'blob:new');
  assert.equal(repaired.folder,original.folder);
  assert.equal(repaired.artworkCopy,original.artworkCopy);
  assert.equal(repaired.artworkBytes,6000);
  assert.equal(repaired.withLyrics,true);
  assert.equal(repaired.withMv,true);
  assert.equal(repairDownloadMetadata(original,{...fresh,track:{...fresh.track,albumId:'live'}}),undefined);
  assert.equal(repairDownloadMetadata(original,{...fresh,track:{...fresh.track,source:'itunes'}}),undefined);
  assert.equal(repairDownloadMetadata(original,{...fresh,audioCopy:original.audioCopy}),undefined);
});
