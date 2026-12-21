import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track} from '../../src/types/music';
import {bannerNext,createBannerReceipt} from '../../src/services/notify/bannerPlayback';

const studio: Track={id:'itunes-7',title:'Một ngày',artist:'Mùa',albumId:'studio',artworkUrl:'',durationSec:121,source:'itunes'};
const live: Track={...studio,albumId:'live',durationSec:153};
const queued: Track={...studio,id:'itunes-8'};
const state={currentTrack:studio,repeatMode:'OFF',sleepEndOfTrack:false,queue:[studio,queued,live],listeningOrder:[2,1]} as const;

test('A banner follows the playable projection, not the next array index or title',()=>{
 assert.equal(bannerNext(state),live);
 assert.equal(bannerNext({...state,listeningOrder:[1]}),queued);
 assert.equal(bannerNext({...state,listeningOrder:[0]}),null);
 assert.equal(bannerNext({...state,listeningOrder:[]}),null);
 assert.equal(bannerNext({...state,sleepEndOfTrack:true}),null);
 assert.equal(bannerNext({...state,repeatMode:'ONE'}),null);
 assert.equal(bannerNext({...state,repeatMode:'ALL'}),live);
 assert.equal(bannerNext({...state,currentTrack:null}),null);
});

test('Only the current audible edition owns the notification, and cannot repeat Next',()=>{
 const receipts=createBannerReceipt(()=>50);
 const first=receipts.advance(), key=receipts.bind(first,studio)!;
 assert.notEqual(key,studio.id);
 assert.equal(receipts.take(studio.id,studio,'like'),undefined);
 assert.equal(receipts.take(key,live,'like'),undefined);
 assert.equal(receipts.take(key,studio,'like'),studio);
 assert.equal(receipts.take(key,studio,'like'),undefined);
 assert.equal(receipts.take(key,studio,'next'),studio);
 assert.equal(receipts.take(key,studio,'next'),undefined);
 const second=receipts.advance(), key2=receipts.bind(second,live)!;
 assert(!receipts.bind(first,studio));
 assert.notEqual(key,key2);
 assert.equal(receipts.take(key,live,'next'),undefined);
 assert.equal(receipts.take(key2,null,'next'),undefined);
 assert.equal(receipts.take(key2,live,'next'),live);
});

test('Pause/stop/re-entry cannot arm a stale delayed callback or same-ID love action',()=>{
 const receipts=createBannerReceipt(()=>100);
 const held=receipts.advance();
 const old=receipts.bind(held, {...studio,savedAlbumAt:2})!;
 assert.equal(receipts.take(old,{...studio,savedAlbumAt:9},'like'),undefined);
 receipts.advance();
 assert.equal(receipts.take(old,studio,'next'),undefined);
 assert.equal(receipts.bind(held,studio),undefined);
});
