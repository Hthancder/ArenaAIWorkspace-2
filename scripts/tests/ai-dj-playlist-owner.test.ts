import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mergePlaylistIntent as patch,createPlaylistOwner} from '../../src/services/storage/playlistMutations';
import type {Playlist} from '../../src/types/music';
const row=(id:string,name=id):Playlist=>({id,name,tracks:[],trackIds:[],createdAt:1,updatedAt:1});
const a=row('a'),b=row('b'),c=row('c'),dj=row('dj'),renamed={...a,name:'new',updatedAt:9};
test('one touched field composes with other same-ID fields and preserves all foreign rows',()=>{
 assert.deepEqual(patch([a,b],[renamed,b],[dj,{...a,pinnedAt:11},c]),[dj,{...renamed,pinnedAt:11},c]);
 assert.deepEqual(patch([a,b],[c,a,b],[dj,a]),[dj,c,a]);
 assert.deepEqual(patch([a,b],[b],[dj,a,b,c]),[dj,b,c]);
});
test('conflicting same field or delete/recreate never silently overwrites; no partial multi-row mutation',()=>{
 const fresh=[dj,{...a,name:'actual'},b];
 assert.throws(()=>patch([a,b],[renamed],fresh),/playlist_changed/);assert.equal(fresh.length,3);
 assert.throws(()=>patch([a,b],[b],fresh),/playlist_changed/);
 assert.throws(()=>patch([a],[renamed],[b]),/playlist_changed/);
 assert.throws(()=>patch([], [a],[renamed]),/playlist_changed/);
 assert.deepEqual(patch([a,b],[a], [a]),[a]); // idempotent deletion
});
test('relative reorder never overwrites foreign rows, refuses concurrent competing order',()=>{
 assert.deepEqual(patch([a,b,c],[c,a,b],[dj,a,c].map(x=>x)),[dj,c,a]);
 assert.throws(()=>patch([a,b,c],[c,a,b],[b,c,a]));
});
test('two owners sharing the same lock: held recipe RMW then stale ordinary rename/add/delete, and inverse',async()=>{
 let tail=Promise.resolve<unknown>(undefined);const exclusive=<T>(fn:()=>Promise<T>):Promise<T>=>{const p=tail.then(fn);tail=p.catch(()=>{});return p;};
 for(const direction of ['recipe-first','ordinary-first']){
   let db=[a,b],writes=0,release!:()=>void,entered!:()=>void;
   const pause=new Promise<void>(r=>release=r),held=new Promise<void>(r=>entered=r);
   const owner=()=>createPlaylistOwner(exclusive,async()=>structuredClone(db),async rows=>{db=structuredClone(rows);writes++;return true;});
   const tab1=owner(),tab2=owner(),change=(xs:Playlist[])=>patch([a,b],[renamed,c],xs);
   const slow=tab1.mutate(async current=>{entered();await pause;return direction==='recipe-first'?[dj,...current]:change(current);});
   await held;
   const fast=tab2.mutate(current=>direction==='recipe-first'?change(current):[dj,...current]);release();
   assert.deepEqual(await Promise.all([slow,fast]),[true,true]);assert.equal(writes,2);
   assert.deepEqual(db.map(x=>x.id).sort(),['a','c','dj']);assert.equal(db.find(x=>x.id==='a')?.name,'new');
   const writesBefore=writes;assert.equal(await tab1.mutate(cur=>cur.some(x=>x.id==='dj')?cur:[dj,...cur]),true);assert.equal(writes,writesBefore);
 }
});
test('same-process queue serializes optimistic dependent edits; returns false on missing lock or checked write failure',async()=>{
 let db=[a];const edits=createPlaylistOwner(async f=>f(),async()=>structuredClone(db),async rows=>{db=rows;return true;});
 assert.deepEqual(await Promise.all([edits.mutate(cur=>patch([a],[renamed],cur)),edits.mutate(cur=>patch([renamed],[{...renamed,description:'edited'}],cur))]),[true,true]);
 assert.equal(db[0].description,'edited');
 const reject=createPlaylistOwner(async()=>{throw Error('locks unavailable');},async()=>db,async()=>{throw Error('must never write');});
 assert.equal(await reject.mutate(()=>[]),false);
 const failed=createPlaylistOwner(async f=>f(),async()=>db,async()=>false);assert.equal(await failed.mutate(()=>[]),false);assert.equal(db.length,1);
});
