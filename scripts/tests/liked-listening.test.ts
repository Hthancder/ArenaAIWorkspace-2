import test from 'node:test';
import assert from 'node:assert/strict';
import {listeningSet,likedRuntime,orderLikes} from '../../src/services/library/likedListening';
import type {Track,ListeningEvent} from '../../src/types/music';
const song=(id:string,artist='A'):Track=>({title:id,id,artist,source:'itunes',durationSec:180,artworkUrl:''});
const rows=[song('a'),song('b'),song('c','B'),song('d','B'),song('e','C')];
const ids=(v:Track[])=>v.map(x=>x.id).join('');
const listens:ListeningEvent[]=[rows[2],rows[1],rows[2],rows[0],rows[3]].map((track,i)=>({
  track,id:'e'+i,playedAt:6000-i*500,listenedSec:i===3?4:60,playbackKind:i===4?'preview':'full'}));
test('Listening lenses preserve every like, reject short plays and preview or wrong edition evidence',()=>{
 const h=listens.concat({...listens[0],track:{...rows[0],isrc:'Other'},playedAt:200});
 assert.equal(ids(orderLikes(rows,h,'saved')),'abcde');
 assert.equal(ids(orderLikes(rows,h,'rotation')),'cbade');
 assert.equal(ids(orderLikes(rows,h,'revisit')),'bcade');
 assert.equal(ids(orderLikes(rows,h,'variety')),'acebd');
 assert.equal(ids(orderLikes(rows,[],'rotation')),'abcde');
 assert.equal(ids(orderLikes(rows,h,'rotation',100)),'abcde');
 assert.equal(ids(rows),'abcde');
});
test('Offline queue excludes ambiguous copies, stale generations and blocked recordings',()=>{
 const d=Object.fromEntries(rows.slice(0,4).map((track,i)=>[track.id,{track,localUri:'blob:file',sizeBytes:4000,downloadedAt:100+i,qualityLabel:'WAV',ambiguousLegacy:i===1}]));
 const local:Track={...rows[4],source:'local',id:'lf:one',localIdentity:'v1'};
 const liked=[rows[0],rows[1],{...rows[2],savedAlbumAt:101},rows[3],rows[4],local];
 const ordered=listeningSet(liked,false,d,[{track:{...local,localIdentity:'v2'},size:50}],t=>t.id==='d');
 assert.equal(ids(ordered),'a');
 assert.equal(ordered[0],rows[0]);
 assert.deepEqual(listeningSet(liked,false,d,[{track:local,size:50}],()=>false),[rows[0],rows[3],local]);
 assert.equal(likedRuntime(ordered,true),'3 phút');
 assert.equal(likedRuntime([{...rows[0],durationEstimated:true}],true),'');
});
