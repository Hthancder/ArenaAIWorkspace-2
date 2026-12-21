import test from 'node:test';
import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {editionKey,playbackOccurrence,samePlaybackRecording} from '../../src/services/playback/recordingIdentity';
import {collectionCursor} from '../../src/services/library/listeningQueue';
import {recordingHints} from '../../src/services/library/recordingHints';

const core:Track={id:'same-catalogue-id',source:'itunes',title:'Bên thềm',artist:'An Vũ',artworkUrl:'',durationSec:199};
const live={...core,album:'Sân khấu',albumId:'2012',isrc:'old',releaseYear:2012};
const studio={...core,album:'Phòng thu',albumId:'2024',isrc:'new',releaseYear:2024};
const pinned={...studio,savedAlbumAt:100};
const elsewhere={...core,id:'elsewhere'};

test('A filtered playlist follows its exact recording without rebinding audio to a recycled catalogue ID',()=>{
  assert.equal(collectionCursor([studio],[live,pinned,elsewhere],1),0);
  assert.equal(collectionCursor([live],[live,pinned,elsewhere],1),-1);
  assert.equal(playbackOccurrence([live,studio],{...pinned}),1);
  assert.equal(playbackOccurrence([live,studio],{...core}),-1);
  assert.equal(playbackOccurrence([studio,live],live),1);
  assert.equal(samePlaybackRecording(pinned,{...studio,savedAlbumAt:101}),false);
  assert.equal(samePlaybackRecording(studio,{...studio,exactAppleRecording:true}),false);
});

test('A copied and reordered playlist never guesses which repeated occurrence is playing',()=>{
  assert.equal(collectionCursor([studio,live,studio],[studio,live,{...studio}],2),2);
  assert.equal(collectionCursor([studio,studio,live],[studio,live,{...studio}],2),-1);
  assert.equal(playbackOccurrence([studio,{...studio}],{...studio}),-1);
  assert.equal(collectionCursor([studio],[studio,{...studio}],1),-1);
});

test('Edition cues survive reused IDs and ignore repeated queue copies while a search narrows results',()=>{
  const hints=recordingHints([live,studio,{...pinned}], '',{keyOf:editionKey});
  assert.equal(hints.size,2);
  assert.match(hints.get(editionKey(live))??'',/^2012 · 3:19 · Sân khấu$/);
  assert.match(hints.get(editionKey(studio))??'',/^2024 · 3:19 · Phòng thu$/);
  assert.equal(editionKey(studio),editionKey(pinned));
  assert.equal(recordingHints([studio,pinned],'2024',{keyOf:editionKey}).size,1);
  const narrow={...studio,album:'Phòng thu 2024'};
  const concise=recordingHints([live,narrow],'',{keyOf:editionKey,compact:true});
  assert.equal(concise.get(editionKey(narrow)),'Phòng thu 2024');
  assert.equal(concise.get(editionKey(live)),'2012 · Sân khấu');
});
