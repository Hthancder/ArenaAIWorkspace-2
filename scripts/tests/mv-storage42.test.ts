import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptMvCandidate,compactable,readReviewPath,validSavedVideoHeader} from '../../src/services/video/mvOptimizePolicy';
import {artworkLookup} from '../../src/services/download/artworkLookup';
import {sameQueueAudio} from '../../src/services/download/downloadRecord';
import type {DownloadedTrackMeta} from '../../src/types/music';

const base='file:///private/var/mobile/Containers/Data/AAAA/Documents/.holysic-mv/';
const media={file:base+'0123456789A.mp4',bytes:20_000_000,savedAt:7};
const review={file:base+'mv-lite-CF6A3915-6410-4E87-8EA7-CCDD0DAD0021.mp4',bytes:12_000_000,
  seconds:146,width:1280,height:720,fps:30,originalProof:'256-20000000-1266.5',proof:'258-12000000-1276.5'};
test('one scoped candidate with substantial real saving, original still authoritative',()=>{
  assert(compactable(media));
  assert(acceptMvCandidate(media,review));
  assert(!compactable({...media,review}));
  assert(!compactable({...media,compact:true}));
  assert(!compactable({...media,bytes:7_000_000}));
  assert(!compactable({...media,file:media.file.replace('file:','https:')}));
});
test('bad origin, no worthwhile gain, malformed facts or unrelated path cannot approve',()=>{
  for(const r of [{...review,bytes:17_000_000},{...review,width:NaN},{...review,height:2000},
    {...review,seconds:4000},{...review,fps:60},{...review,proof:''},
    {...review,file:review.file.replace('AAAA','BBBB')},{...review,file:base+'cover.jpg'}])
    assert(!acceptMvCandidate(media,r),JSON.stringify(r));
  assert(!readReviewPath(review.file.replace('mv-lite-','other-')));
});
test('MP4/WebM signatures accepted only on allowed platforms, rejects HTML masquerade',()=>{
  const input=(s:string)=>Uint8Array.from(s.split('').map(c=>c.charCodeAt(0)));
  assert(validSavedVideoHeader(input('1234ftyp5678'),false));
  const ebml=Uint8Array.from([26,69,223,163,0,0,0,0,0,0,0,0]);
  assert(validSavedVideoHeader(ebml,true));
  assert(!validSavedVideoHeader(ebml,false));
  assert(!validSavedVideoHeader(input('<html>error response'),true));
});
test('generated offline art rebases through exact live owner, never old file or remote',()=>{
  const downloads={A:{track:{artworkUrl:'https://covers.invalid/a.jpg'},artworkLocalUri:'file:///current/Documents/holysic-offline/a.artwork.jpg'} as DownloadedTrackMeta};
  const offline=artworkLookup(downloads,false,s=>s??'');
  const known=downloads.A.artworkLocalUri;
  const dead='file:///old/Documents/holysic-offline/a.artwork.jpg';
  assert.equal(offline(dead,'A'),known);
  assert.equal(offline(dead,'B'),'');
  assert.equal(offline('https://covers.invalid/large-resize.jpg','A'),known);
  assert.equal(offline('file:///custom/Documents/my-picture.jpg','A'),'file:///custom/Documents/my-picture.jpg');
  const online=artworkLookup(downloads,true,s=>s??'');
  assert.equal(online('https://covers.invalid/new.jpg','A'),'https://covers.invalid/new.jpg');
});

test('cover repair cannot retire a live Jukebox unless its exact audio copies changed',()=>{
  const left={id:'A',source:'itunes',title:'A',artist:'N',artworkUrl:'',durationSec:22} as const;
  const right={...left,id:'B'};
  const one={track:left,localUri:'blob:A',qualityLabel:'WAV',audioCopy:'original-a',sizeBytes:1000,downloadedAt:71};
  const two={...one,track:right,localUri:'blob:B',audioCopy:'original-b'};
  const baseline={A:one,B:two};
  const ready={A:{...one,artworkLocalUri:'blob:image',track:{...left,album:'New album from file'}},B:two};
  assert(sameQueueAudio([left,right],baseline,ready));
  assert(sameQueueAudio([left,right],baseline,{...ready,C:{...two,track:{...right,id:'C'}}}));
  assert(!sameQueueAudio([left,right],baseline,{A:one}));
  assert(!sameQueueAudio([left,right],baseline,{...ready,B:{...two,localUri:'blob:replaced'}}));
  assert(!sameQueueAudio([left,right],baseline,{...ready,B:{...two,sizeBytes:888}}));
  assert(!sameQueueAudio([left,right],baseline,{...ready,B:{...two,downloadedAt:99,audioCopy:'replaced'}}));
});
