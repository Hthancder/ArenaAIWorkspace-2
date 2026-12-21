import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLibraryRead,type PrimaryLibrary} from '../../src/services/ai-dj/privateLibrary';
import type {Playlist,Track} from '../../src/types/music';

const row:Track={id:'a',title:'Đường về',artist:'Minh',album:'Nhà',source:'itunes',artworkUrl:'',durationSec:180};
const different:Track={...row,id:'b'};
const list:Playlist={id:'list',name:'Tháng năm',tracks:[row],trackIds:['a'],createdAt:12,updatedAt:15};
const fixture=()=>{
  const store={likedTracks:[row,different],playlists:[list],isBlocked:(_t:Track)=>false};
  const live={...store};
  const reads:boolean[][]=[];
  const primary:PrimaryLibrary=async(a,b)=>{reads.push([a,b]);return ()=>store;};
  const read=createLibraryRead(()=>live,primary);
  const liked=()=>read.capture({status:'ok',tracks:[row],origin:{collection:'liked'}});
  const playlist=()=>read.capture({status:'ok',tracks:[row],origin:{collection:'playlist',playlistId:list.id}});
  return {read,store,live,reads,liked,playlist,primary};
};

test('public and empty do not open the library; read only the approved origin',async()=>{
  const f=fixture();
  await f.read.capture({status:'empty',tracks:[]});await f.read.verify();assert.deepEqual(f.reads,[]);
  await f.liked();assert.deepEqual(f.reads,[[true,false]]);
  const g=fixture();await g.playlist();assert.deepEqual(g.reads,[[false,true]]);
  f.store.likedTracks=[row];await f.read.verify();assert.ok(f.read.current());
  f.store.likedTracks=[different];assert.equal(f.read.current(),false);
  f.store.likedTracks=[row];await assert.rejects(f.read.verify()); // no resurrection
});

test('same ID elsewhere, blocked, changed edition, same-origin stale UI and broken primary all fail closed',async()=>{
  for(const change of [{title:'Khác'},{artist:'Other'},{durationSec:182},{localIdentity:'replacement'},
      {album:'Live'},{isrc:'New'},{source:'local' as const},{durationEstimated:true}]){
    const f=fixture();
    f.store.likedTracks=[{...row,...change}];
    await assert.rejects(f.liked());assert.ok(f.read.stale);
  }
  const a=fixture();await a.liked();a.live.likedTracks=[];await assert.rejects(a.read.verify());
  const b=fixture();await b.liked();b.store.isBlocked=()=>true;await assert.rejects(b.read.verify());
  const c=createLibraryRead(()=>a.live,async()=>{throw Error('unavailable');});
  await assert.rejects(c.capture({status:'ok',tracks:[row],origin:{collection:'liked'}}));assert.ok(c.stale);
});

test('retire deleted, renamed, re-created, duplicate or replaced playlists; unrelated edits survive',async()=>{
  for(const changed of [[],[{...list,name:'New'}],[{...list,id:'other'}],[{...list,createdAt:123}],
      [{...list,isSystem:true}],[list,list],[{...list,tracks:[different]}]]){
    const f=fixture();await f.playlist();f.store.playlists=changed;
    await assert.rejects(f.read.verify());assert.ok(f.read.stale);
  }
  const g=fixture();await g.playlist();
  g.store.playlists=[{...list,tracks:[different,row],trackIds:['b','a'],updatedAt:22}];
  await g.read.verify();assert.ok(g.read.current());
});

test('multiple reads and previous-card reuse require all disclosed origins, no fallback',async()=>{
  const f=fixture();
  await f.playlist();await f.liked();assert.deepEqual(f.reads.at(-1),[true,true]);
  const next=createLibraryRead(()=>f.live,f.primary);
  await next.reuse(f.read);assert.ok(next.current());
  f.store.likedTracks=[];
  await assert.rejects(next.verify());assert.equal(next.current(),false);
  await assert.rejects(createLibraryRead(()=>f.live,f.primary).reuse(f.read));
});
