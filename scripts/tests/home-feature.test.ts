import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_HOME as layout, normalizeHome, pinDoor } from '../../src/services/home/homeLayout';
import { homeFeature, coverStyles, coverStyle } from '../../src/services/home/homeFeature';
import type {Track} from '../../src/types/music';
const t = {id:'a',albumId:'1',source:'local',artworkUrl:'a.jpg'} as Track;
const albums=['1','2'].map(id=>({id,title:id,artist:'X',artworkUrl:id+'.jpg'}));
const allow=()=>false;
test('current song stays in mini player regardless of pause, its album is skipped',()=>{
  assert.deepEqual(homeFeature(layout,t,t,albums,true,allow),{kind:'album',album:albums[1]});
  assert.equal(homeFeature(layout,t,t,[],true,allow),null);
});
test('hidden or folded albums never supply a hero',()=>{
  assert.equal(homeFeature({...layout,hidden:['albums']},t,t,albums,true,allow),null);
  assert.equal(homeFeature({...layout,folded:['albums']},t,t,albums,true,allow),null);
  assert.equal(homeFeature({...layout,hidden:['resume']},null,t,albums,true,allow,true),null);
});
test('local replay needs an existing file even while online',()=>{
  assert.equal(homeFeature(layout,null,t,[],true,allow),null);
  assert.equal(homeFeature(layout,null,t,[],false,allow),null);
  assert.deepEqual(homeFeature(layout,null,t,[],false,allow,true),{kind:'replay',track:t});
});
test('a replay has no derived seek offset and cannot use a blocked or live track',()=>{
  assert.equal(homeFeature(layout,null,t,[],true,()=>true,true),null);
  assert.equal(homeFeature(layout,null,{...t,isLive:true},[],true,allow,true),null);
  assert.equal(homeFeature(layout,null,t,albums,false,allow),null);
});
test('a fifth pin requires an existing explicit slot',()=>{
  assert.equal(pinDoor(layout,'charts').layout,layout);
  assert.equal(pinDoor(layout,'charts','history').layout,layout);
  assert.deepEqual(pinDoor(layout,'charts','downloads').layout.doors,['liked','charts','mixit','radio']);
  assert.equal(layout.doors[1],'downloads');
});
test('styles survive storage and bad values fall back to cinema',()=>{
  for(const id of coverStyles) assert.equal(normalizeHome({...layout,coverStyle:id}).coverStyle,id);
  assert.equal(coverStyle(normalizeHome(layout).coverStyle),'cinema');
  assert.equal(normalizeHome({coverStyle:'missing'}).coverStyle,'cinema');
});
test('a pinned album never repeats on the cover',()=>{
  assert.equal(homeFeature({...layout,doors:['album:2']},t,t,albums,true,allow),null);
});
