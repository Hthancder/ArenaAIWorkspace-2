import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Playlist, Track } from '../../src/types/music';
import { createPlaylistOwner } from '../../src/services/storage/playlistMutations';
import { appendRows, transactDjPlaylist, type AppendGuard, type ReadEvidence } from '../../src/services/ai-dj/playlistAppend';

const studio: Track = { id:'itunes-1', source:'itunes', title:'Lá', artist:'Chi', artworkUrl:'', durationSec:154 };
const live: Track = { ...studio, id:'itunes-2', album:'Nhà hát', durationSec:162 };
const third: Track = { ...studio, id:'itunes-3', artist:'Hà' };
const row: Playlist = { id:'one', name:'Bình minh', createdAt:1, updatedAt:9, pinnedAt:8, creator:'Ngọc',
  description:'Giữ lại', coverUrl:'file:///cover', tracks:[studio,studio], trackIds:[studio.id, studio.id] };
const other: Playlist = { ...row, id:'other', createdAt:2, creator:'Chi' };
const add = { kind:'add' as const, destination:row, proposal:{tracks:[studio, live, third, live]}, indices:[1,2] };
const guard: AppendGuard = async () => () => true;
const available: ReadEvidence = async () => () => ({ likedTracks: [], isBlocked: () => false });

function fixture(initial=[other,row], fail?:'before'|'after'|'lost') {
  let db=structuredClone(initial), writes=0;
  const owner=createPlaylistOwner(async fn=>fn(), async()=>{
    if (writes && fail==='lost') throw Error('unreadable');
    return structuredClone(db);
  },async rows=>{
    ++writes;
    if (fail==='before') return false;
    db=structuredClone(rows);
    if (fail==='after'||fail==='lost') throw Error('acknowledgment lost');
    return true;
  });
  return { owner, get lists(){return db;}, get writes(){return writes;} };
}

test('two equal titles are distinct; identical IDs are skipped, conflicting IDs stay blocked',()=>{
  assert.deepEqual(appendRows(row,add.proposal.tracks),['present','new','new','repeat']);
  assert.deepEqual(appendRows(row,[{...live, title:'Other'},live]),['conflict','conflict']);
  assert.deepEqual(appendRows(row,[{...studio,source:'local',localIdentity:'new'}]),['conflict']);
});

test('exact same-name destination, preserve pins/art and duplicate suffix order, double tap, undo and ABA',async()=>{
  const db=fixture();
  const run=()=>transactDjPlaylist(db.owner,add,guard,available);
  const [first,second]=await Promise.all([run(),run()]);
  assert.equal(first.status,'applied'); assert.equal(first.proof?.count,2);
  assert.equal(second.status,'not_applied'); assert.equal(db.writes,1);
  assert.deepEqual(db.lists[0],other);
  assert.deepEqual(db.lists[1].trackIds,['itunes-1','itunes-1','itunes-2','itunes-3']);
  const undo={kind:'undo' as const,proof:first.proof!};
  const [a,b]=await Promise.all([transactDjPlaylist(db.owner,undo,guard,available),transactDjPlaylist(db.owner,undo,guard,available)]);
  assert.equal(a.status,'applied'); assert.equal(b.status,'not_applied');
  assert.ok(db.lists[1].updatedAt > undo.proof.after.updatedAt);
  assert.deepEqual({...db.lists[1],updatedAt:row.updatedAt},row);
  assert.equal((await run()).status,'not_applied'); assert.equal(db.writes,2);
});

test('empty, stale occurrence, present ID, duplicates and reordered picks never write; partial picks work',async()=>{
  const db=fixture();
  for (const indices of [[],[-1],[0],[1,1],[1.5],[2,1],[3],[8]]) {
    assert.equal((await transactDjPlaylist(db.owner,{...add,indices},guard,available)).status,'not_applied');
  }
  assert.equal(db.writes,0);
  const one=await transactDjPlaylist(db.owner,{...add,indices:[2]},guard,available);
  assert.equal(one.proof?.count,1); assert.deepEqual(db.lists[1].tracks,[studio,studio,third]);
});

test('CAS before append and before undo: deletion, same id reuse, edits, pin, system, chart and repaired list',async()=>{
  const ok=await transactDjPlaylist(fixture().owner,add,guard,available);
  for (const undo of [false,true]) {
    const base=undo?ok.proof!.after:row, request=undo?{kind:'undo' as const,proof:ok.proof!}:add;
    for (const current of [[],[{...base,createdAt:22}],[{...base,name:'Bình minh 2'}],[{...base,pinnedAt:100}],
      [{...base,isSystem:true}],[{...base,chartSource:{cc:'VN',genre:null,syncedAt:500}}],
      [{...base,description:'Chỉnh ở tab khác'}],[{...base,tracks:[]}]]){
      const db=fixture([other,...current]);
      assert.equal((await transactDjPlaylist(db.owner,request,guard,available)).status,'not_applied');
      assert.equal(db.writes,0); assert.deepEqual(db.lists,[other,...current]);
    }
  }
  for (const restricted of [{...row,isSystem:true},{...row,chartSource:{cc:'VN',genre:null,syncedAt:500}}]){
    const db=fixture([restricted]);
    assert.equal((await transactDjPlaylist(db.owner,{...add,destination:restricted},guard,available)).status,'not_applied');
    assert.equal(db.writes,0);
  }
});

test('recheck authority and exact source after awaited reads; never fall back to a row from another collection',async()=>{
  const db=fixture(), partial={...add,indices:[1],proposal:{...add.proposal,libraryTrackIds:[live.id],
    libraryTrackOrigins:[{collection:'liked' as const,trackId:live.id}]}};
  let enabled=true;
  const gate=async()=>()=>enabled;
  for(const likedTracks of [[],[studio],[{...live,artist:'Other'}],[{...live,localIdentity:'other'}]]){
    const read: ReadEvidence=async needsLikes=>{assert.ok(needsLikes);return ()=>({likedTracks,isBlocked:()=>false});};
    assert.equal((await transactDjPlaylist(db.owner,partial,gate,read)).status,'not_applied');
  }
  const revoked: ReadEvidence=async()=>{enabled=false;return ()=>({likedTracks:[live],isBlocked:()=>false});};
  assert.equal((await transactDjPlaylist(db.owner,partial,gate,revoked)).status,'not_applied');
  assert.equal((await transactDjPlaylist(db.owner,add,guard,available,()=>false)).status,'not_applied');
  assert.equal((await transactDjPlaylist(db.owner,add,guard,async()=>()=>({likedTracks:[],isBlocked:t=>t.id===third.id}))).status,'not_applied');
  assert.equal(db.writes,0);
  const valid: ReadEvidence=async()=>()=>({likedTracks:[live],isBlocked:()=>false});
  assert.equal((await transactDjPlaylist(db.owner,partial,guard,valid)).status,'applied');
  assert.deepEqual(db.lists[1].tracks,[studio,studio,live]);
});

test('checked storage: distinguish failed write, acknowledged by read-back, and unresolved; no blind retry',async()=>{
  for(const mode of ['before','after','lost'] as const){
    const db=fixture(undefined,mode);
    const result=await transactDjPlaylist(db.owner,add,guard,available);
    assert.equal(result.status,mode==='before'?'not_applied':mode==='after'?'applied':'unknown');
    assert.equal(!!result.proof,mode==='after');
    assert.equal(db.writes,1); assert.equal(db.lists[1].tracks.length,mode==='before'?2:4);
  }
});
