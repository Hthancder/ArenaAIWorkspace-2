import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Track} from '../../src/types/music';
import {browseCatalogueTracks, remainingCatalogTracks, searchEditionLabels} from '../../src/services/search/deviceSearch';

const studio:Track={id:'itunes-7701',source:'itunes',title:'Cánh đồng',artist:'An Nhiên',
  album:'Cánh đồng',albumId:'7710',releaseYear:2024,durationSec:230,artworkUrl:''};
const live:Track={...studio,id:'itunes-7702',albumId:'7711',album:'Cánh đồng Live',releaseYear:2012};
const old:Track={...studio,id:'itunes-7703',albumId:'7712',album:'Cánh đồng 1985',releaseYear:1985};
const alias:Track={...studio,id:'other-7704',source:'jiosaavn',albumId:undefined};
const another= {...studio,id:'itunes-7705',title:'Gió bên đê'};
test('default Search preserves confirmed album editions but not uncertain cross-provider title copies',()=>{
  assert.deepEqual(browseCatalogueTracks([studio,live,old,live,alias,another],true),[studio,live,old,another]);
  assert.deepEqual(browseCatalogueTracks([studio,alias,another],true),[studio,another]);
  assert.deepEqual(browseCatalogueTracks([studio,live,live,old],false),[studio,live,old]);
  assert.deepEqual(browseCatalogueTracks([studio,{...live,albumId:'malformed'},alias],true),[studio]);
});
test('a real duplicate shares a stable record ID or a compared ISRC; the saved item wins only once',()=>{
  const code='VN0012400001';
  const copy={...studio,isrc:code},sameIsrc={...live,isrc:code};
  assert.deepEqual(browseCatalogueTracks([copy,sameIsrc,old],true),[copy,old]);
  assert.deepEqual(remainingCatalogTracks([studio,live,old],[{track:studio,origin:'download',hay:''}]),[live,old]);
});
test('only genuine collisions get edition captions, and the reliable year comes first',()=>{
  assert.equal(searchEditionLabels([studio,live,old]).get(live.id),'2012 · Cánh đồng Live · An Nhiên');
  assert.equal(searchEditionLabels([studio,alias,another]).size,0);
  assert.equal(searchEditionLabels([studio,{...live,releaseYear:99999}]).get(live.id),'Cánh đồng Live · An Nhiên');
  const sameYear={...live,releaseYear:studio.releaseYear,album:studio.album};
  assert.equal(searchEditionLabels([studio,sameYear]).get(live.id),'#7711 · 2024 · Cánh đồng · An Nhiên');
  assert.equal(searchEditionLabels([studio,sameYear]).get(studio.id),'#7710 · 2024 · Cánh đồng · An Nhiên');
});
