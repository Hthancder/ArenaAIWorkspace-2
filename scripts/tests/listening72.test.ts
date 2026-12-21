import test from 'node:test';
import assert from 'node:assert/strict';
import type {Track,DownloadedTrackMeta} from '../../src/types/music';
import {recordingHints,recordingFacts} from '../../src/services/library/recordingHints';
import {filterDownloaded,indexDownloadedSearch} from '../../src/services/download/downloadsScope';
import {mixOrder,mixQuery,savedMixPool} from '../../src/services/home/instantMix';

const track=(id:string,changes:Partial<Track>={}):Track=>({id,title:'Mưa trên hiên',artist:'An Nhiên',
  album:'Mùa mưa',releaseYear:2012,durationSec:111,source:'itunes',artworkUrl:'',...changes});
const saved=(t:Track):DownloadedTrackMeta=>({track:t,localUri:'blob:'+t.id,qualityLabel:'WAV',sizeBytes:44,downloadedAt:20});
const a=track('a'),b=track('b',{releaseYear:2024,durationSec:119});

test('a history repeat is not a second version, and sort does not change tie labels',()=>{
  assert.equal(recordingHints([a,{...a}]).size,0);
  const c=track('c');
  const hints=recordingHints([a,b,c]);
  assert.equal(hints.get(a.id),'#1 · 2012 · 1:51');
  assert.equal(hints.get(b.id),'2024 · 1:59');
  assert.equal(recordingHints([c,b,a]).get(c.id),'#2 · 2012 · 1:51');
  assert.equal(recordingHints([a],'mua 2012').get(a.id),'2012 · 1:51');
});
test('a different album is visible, live and estimated lengths are not facts',()=>{
  const d=track('d',{album:'Acoustic',durationEstimated:true});
  assert.equal(recordingHints([a,d]).get('d'),'2012 · Acoustic');
  assert.equal(recordingFacts(track('e',{isLive:true,releaseYear:NaN})),'');
  assert.equal(recordingFacts(track('f',{durationSec:3661})),'2012 · 1:01:01');
});
test('download search combines artist, title, year and measured runtime',()=>{
  const rows=[a,b,track('c',{durationEstimated:true,releaseYear:2024,durationSec:119})].map(saved);
  const idx=indexDownloadedSearch(rows);
  assert.deepEqual(filterDownloaded(rows,idx,'an nhien 2024 mua 1:59'),[rows[1]]);
  assert.deepEqual(filterDownloaded(rows,idx,'1:51'),[rows[0]]);
});
test('only exact available downloads, no blocked, live, replaced or ambiguous rows',()=>{
  const good=saved({...a,streamUrl:'https://example.invalid'});
  const rows=savedMixPool({a:good,b:saved(b),c:saved(track('c',{isLive:true})),d:{...saved(track('d')),ambiguousLegacy:true},
    e:saved(track('x')),f:{...saved(track('f')),sizeBytes:0}},t=>t.id==='b');
  assert.equal(rows.length,1);
  assert.equal(rows[0].savedAlbumAt,20);
  assert.equal(rows[0].streamUrl,undefined);
  assert(good.track.streamUrl);
});
test('start with a different recording and preserve order in the source',()=>{
  const rows=[a,b];
  assert.deepEqual(mixOrder(rows,a),[b,a]);
  assert.deepEqual(rows,[a,b]);
  assert.deepEqual(mixOrder([a],a),[a]);
  assert.deepEqual(mixOrder([],a),[]);
});
test('ordinary mixes do not derive online artist queries from device-only tracks',()=>{
  assert.equal(mixQuery({...a,source:'local'}),mixQuery(null));
  assert.equal(mixQuery({...a,savedAlbumAt:21}),mixQuery(null));
  assert.equal(mixQuery(a),'An Nhiên chill hits');
  assert.equal(mixQuery(a,'pop'),'pop');
});
