import assert from 'node:assert/strict';
import test from 'node:test';
import {linkActions} from '../../src/services/import/linkAction';
import {parseTextList} from '../../src/services/import/textList';
import {editedPlaylist,uniqueAdditions} from '../../src/services/library/playlistEditIntent';
import {mergePlaylistIntent} from '../../src/services/storage/playlistMutations';
import type {Playlist,Track} from '../../src/types/music';
const track=(id:string)=>({id,title:id,artist:'fixture',source:'itunes',artworkUrl:'',durationSec:10} as Track);
const A=track('A'),B=track('B'),C=track('C'),pl={id:'P',name:'P',tracks:[A],trackIds:['A'],createdAt:1,updatedAt:1} as Playlist;
test('Only actual play opens the player; stale/blocked and failed outcomes do not',async()=>{
 let valid=true,eligible=true,outcome:'started'|'failed'|'blocked'|'superseded'='started',count=0,opened=0;
 const ops=linkActions(false,()=>valid,()=>eligible,async()=>{count++;return outcome;},()=>{opened++;},async()=>null);
 assert.equal((await ops.play(A)).kind,'played');
 for(const name of ['failed','blocked','superseded'] as const){outcome=name;assert.equal((await ops.play(A)).kind,'none');}
 eligible=false;assert.equal((await ops.play(A)).kind,'none');valid=false;assert.equal((await ops.play(A)).kind,'none');assert.equal(count,4);assert.equal(opened,1);
});
test('durable playlist guard prevents delayed stale insert; no success on quota',async()=>{
 let valid=true,saves=0;const ops=linkActions(false,()=>valid,()=>true,async()=>'started',()=>{},async(_n,_t,_d,_c,check)=>{
  await Promise.resolve(); if(check())saves++;return null;
 });
 const pending=ops.save('mix',[A],'');valid=false;assert.equal((await pending).kind,'none');assert.equal(saves,0);
 valid=true;assert.equal((await ops.save('mix',[A],'')).kind,'none');assert.equal(saves,1);
});
test('bulk dedupe and field-level editor conflict preserve existing data and independent append',()=>{
 assert.deepEqual(uniqueAdditions(['A'],[A,B,B,C]),[B,C]);assert.deepEqual(uniqueAdditions(['A'],[A,A]),[]);
 const wanted=editedPlaylist(pl,{name:'My new title'},2);
 const appended={...pl,tracks:[A,B],trackIds:['A','B'],updatedAt:3};
 assert.deepEqual(mergePlaylistIntent([pl],[wanted],[appended]),[{...appended,name:'My new title'}]);
 assert.throws(()=>mergePlaylistIntent([pl],[wanted],[{...pl,name:'Someone edited'}]));
 assert.throws(()=>mergePlaylistIntent([pl],[wanted],[]));
});
test('multiline paste keeps punctuation in recording names; explicit one-line list supports delimiters',()=>{
 assert.deepEqual(parseTextList('Beatles - Hello, Goodbye\nA - B; C'),[{title:'Hello, Goodbye',artist:'Beatles'},{title:'B; C',artist:'A'}]);
 assert.equal(parseTextList('Song A; Song B').length,2);
});

import {parseMusicLink} from '../../src/services/import/musicLinkInput';
test('recognises real provider host boundaries and exact Apple recording IDs only',()=>{assert.equal(parseMusicLink('https://music.apple.com/vn/album/abc/123?i=456')?.kind,'apple');assert.notEqual(parseMusicLink('https://notmusic.apple.com/vn/album/abc/123?i=456')?.kind,'apple');});
