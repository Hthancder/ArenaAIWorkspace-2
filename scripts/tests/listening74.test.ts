import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Track,DownloadedTrackMeta} from '../../src/types/music';
import {quickPlay} from '../../src/services/home/quickPlay';
import {cueChange,cueWave} from '../../src/services/audio/cueModel';

const song=(id:string,artist=id):Track=>({id,title:id,artist,durationSec:170,source:'itunes',artworkUrl:'https://invalid.test/'+id} as Track);
const now=1800000000000;
const base:Parameters<typeof quickPlay>[0]={history:[],liked:[],local:[],catalog:[],downloads:{},online:true,blocked:()=>false,turn:0,now};
const event=(track:Track)=>({id:'h1',track,playedAt:now-1000,listenedSec:100});
test('Quick picks gives a library fallback if no catalog is available',()=>{
 const pool=quickPlay({...base,liked:[song('b'),song('b'),song('a')]});
 assert.deepEqual(pool.tracks.map(t=>t.id),['b','a']);assert.equal(pool.reason,'library');
});
test('Recent listening promotes other work by that artist and ignores a skip or a stale play',()=>{
 const liked=[song('a'),song('b','Hạ')];
 const played=event(song('played','Hạ'));
 const ranked=quickPlay({...base,liked,history:[played],current:'played'});
 assert.equal(ranked.reason,'recent');assert.equal(ranked.tracks[0].id,'b');
 for(const h of [{...played,listenedSec:2},{...played,playedAt:now-31*86400000}]){
   assert.equal(quickPlay({...base,liked,history:[h]}).reason,'library');
 }
});
test('Offline uses device files and downloads only. No remote cover or missing private file',()=>{
 const file={...song('lf:a'),source:'local' as const};
 const d={track:song('b'),localUri:'file:///b',artworkLocalUri:'file:///cover'} as DownloadedTrackMeta;
 const p=quickPlay({...base,online:false,local:[file],downloads:{b:d},liked:[song('lf:gone'),song('a')],catalog:[song('c')]});
 assert.deepEqual(p.tracks.map(t=>t.artworkUrl),['','file:///cover']);
 assert.equal(quickPlay({...base,liked:[song('lf:gone')]}).tracks.length,0);
});
test('No station, blocked or current item. No duplicates after rotating',()=>{
 const pool=[...Array.from({length:19},(_,i)=>song(String(i))),{...song('live'),isLive:true},song('4')];
 const opts={...base,liked:pool,current:'1',blocked:(t:Track)=>t.id==='0'};
 for(const turn of [0,1,8,17]){
   const ids=quickPlay({...opts,turn}).tracks.map(t=>t.id);
   assert.equal(new Set(ids).size,16);assert.equal(ids.length,16);assert.ok(!ids.some(id=>['live','1','0'].includes(id)));
 }
 assert.notEqual(quickPlay(opts).tracks[0].id,quickPlay({...opts,turn:1}).tracks[0].id);
});
test('No change cue on opening, restoring, stopping or repeating the same recording',()=>{
 assert.equal(cueChange(null,'a'),false);assert.equal(cueChange('a','a'),false);
 assert.equal(cueChange('a',null),false);assert.equal(cueChange('a','b'),true);
});
for(const id of ['glass','wood','pair'] as const)test('Playable WAV with silent endpoints: '+id,()=>{
 const wav=cueWave(id),data=new DataView(wav.buffer);
 assert.equal(data.getUint32(0),0x52494646);
 assert.equal(data.getUint32(40,true),wav.length-44);
 assert.equal(data.getUint32(24,true),22050);
 assert.ok(wav.length<44144&&wav.length>5000);
 assert.equal(data.getInt16(44,true),0);assert.equal(data.getInt16(wav.length-2,true),0);
 assert.ok(wav.slice(46).some(x=>x!==0));
});
