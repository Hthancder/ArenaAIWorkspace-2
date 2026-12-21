// node --require tsx/cjs scripts/tests/lyrics-editor-durability.test.cjs
// All adapters are trusted in-memory implementations; no live network or native runtime.
const assert = require('node:assert/strict');
const Module = require('node:module'), original=Module._load;
const db=new Map();let failWrite='', failRead=false,removes=0,requests=0,heldOnline=null;
const kv={getItem:async k=>{if(failRead)throw Error('locked');return db.get(k)??null;},
  setItem:async(k,v)=>{if(failWrite && k.includes(failWrite))throw Error('quota');db.set(k,v);},
  removeItem:async k=>{db.delete(k);removes++;},multiRemove:async keys=>keys.forEach(k=>db.delete(k))};
Module._load=function(name,...args){
  if(name==='@react-native-async-storage/async-storage')return kv;
  if(name==='react-native')return {Platform:{OS:'web'}};
  if(name==='../local/localLibrary')return {isLocalTrack:t=>t.id.startsWith('lf:'),LocalLibrary:{lyricsFor:async()=>null}};
  if(name==='../providers/zingProvider')return {};
  if(name==='../local/tagReader')return {};
  if(name==='./lyricsSources' && heldOnline)return {...original.call(this,name,...args),fetchOnlineLyrics:heldOnline};
  return original.call(this,name,...args);
};
const {setLyricsOverride,lyricsRevision,editorLyricsSnapshot,loadPlaybackLyrics,markNoLyrics,
  readLyricsSource,clearStoredLyrics,copyLyricsToLocal,remapLyricOffsets}=require('../../src/services/lyrics/lyricsStore.ts');
const {createLyricsDraftStore,MAX_DRAFT_CHARS}=require('../../src/services/lyrics/lyricsDrafts.ts');
const {searchLyricsReport}=require('../../src/services/lyrics/lyricsSources.ts');
const make=id=>({id,source:'local',artist:'Private Artist',title:'Private Title',durationSec:120,artworkUrl:''});
const mkLyrics=(t,text)=>({trackId:t.id,provider:'User',synced:true,wordSynced:false,lines:[{id:'a',text:'line',startSec:1,endSec:2}],editText:text});
async function main(){
 const a=make('lf:a'),b=make('lf:b'),raw='[x-custom:unrecognized]\r\n[00:01.123]xin chào  \r\n';
 global.fetch=async()=>{requests++;throw Error('no remote');};
 for(const t of [a,b]){await editorLyricsSnapshot(t);await loadPlaybackLyrics(t,true);}assert.equal(requests,0);
 // Create a second actual Store module instance; only the durable backing storage is shared.
 const path=require.resolve('../../src/services/lyrics/lyricsStore.ts');
 delete require.cache[path];const tabB=require(path);
 const song={...make('itunes-cross-tab'),source:'itunes',title:'Cross tab public track'};
 await tabB.loadPlaybackLyrics(song,false);
 await setLyricsOverride(song,mkLyrics(song,raw),'user','');
 assert.equal((await tabB.loadPlaybackLyrics(song,true)).editText,raw);
 const row=JSON.parse(db.get('@holysic/lyrics_index_v1'))[song.id];
 db.delete('@holysic/lyrics_v1/'+row.bodyId);
 assert.equal((await tabB.loadPlaybackLyrics(song,true,{refresh:true})).provider,'None');
 await markNoLyrics(song,await lyricsRevision(song));assert.equal((await tabB.loadPlaybackLyrics(song,true,{refresh:true})).origin,'override');
 failRead=true;assert.equal((await tabB.loadPlaybackLyrics(song,true)).provider,'None');failRead=false;
 assert.equal(requests,0,'unreadable override/locked index/explicit no lyrics must not probe');
 // A result already in flight cannot replace/return earlier online text after an explicit none.
 let enter,release;const started=new Promise(r=>enter=r),resume=new Promise(r=>release=r);
 heldOnline=async()=>{enter();await resume;return mkLyrics(song,'stale public result');};
 delete require.cache[path];const tabC=require(path);heldOnline=null;
 const other={...song,id:'itunes-held',title:'Held public track'};
 const pending=tabC.loadPlaybackLyrics(other,true,{keepOffline:true});
 await started;await markNoLyrics(other,'');release();
 assert.equal((await pending).origin,'override');
 assert.equal(JSON.parse(db.get('@holysic/lyrics_index_v1'))[other.id].kind,'none');
 const drafts=createLyricsDraftStore(kv); const legacyKey='@holysic/lyrics_draft_v1/lf%3Aa';
 db.set(legacyKey,'old raw draft');assert.equal(await drafts.load(a.id),'old raw draft');
 await drafts.save(a.id,raw,'old raw draft','',null);const before=await drafts.loadSnapshot(a.id);
 assert.deepEqual(before,{text:raw,base:''});
 await assert.rejects(drafts.save(a.id,'wrong','stale','',null),/conflict/);
 await assert.rejects(drafts.save(a.id,'a'.repeat(MAX_DRAFT_CHARS+1)),/too_large/);
 assert.deepEqual(await drafts.loadSnapshot(a.id),before);
 const nil=await lyricsRevision(a);
 await Promise.all([setLyricsOverride(a,mkLyrics(a,raw),'user',nil), setLyricsOverride(b,mkLyrics(b,'second'),'user','')]);
 assert.equal((await editorLyricsSnapshot(a)).data.editText,raw);
 assert.equal((await editorLyricsSnapshot(b)).data.editText,'second');
 const v=await lyricsRevision(a);assert.notEqual(v,'');
 await assert.rejects(markNoLyrics(a,nil),/conflict/);
 assert.equal((await drafts.loadSnapshot(a.id)).base,''); // reopening can detect the stale saved base
 for(const failing of ['@holysic/lyrics_v1/', '@holysic/lyrics_index_v1']) {
   failWrite=failing;await assert.rejects(setLyricsOverride(a,mkLyrics(a,'not committed'),'user',v),/quota/);
   failWrite='';assert.equal(await lyricsRevision(a),v);assert.equal((await editorLyricsSnapshot(a)).data.editText,raw);
 }
 failRead=true;await assert.rejects(drafts.load(a.id),/locked/);await assert.rejects(clearStoredLyrics(a,v),/locked/);failRead=false;
 await clearStoredLyrics(a,v);assert.equal(await lyricsRevision(b)!=='',true);
 assert.equal((await editorLyricsSnapshot(b)).data.editText,'second');
 const beforeCopy=requests;
 const from={...make('lf:original'),title:'Original'}, to={...make('lf:renamed'),title:'Another title'};
 const duet='[00:01.123]{agent:v1}<00:01.123>Giữ <00:02.345>lời<00:05.111>\r\n[00:03.000]{bg}Bè';
 await setLyricsOverride(from,mkLyrics(from,duet),'user','');
 const source=await readLyricsSource(from,to.id);
 assert.equal(source.editText,duet);
 assert.equal(await readLyricsSource({...from,id:'catalog:ghost'},to.id),null);
 await assert.rejects(readLyricsSource(from,from.id),/same_track/);
 await setLyricsOverride(to,{...source,trackId:to.id},'user','');
 assert.equal((await editorLyricsSnapshot(to)).data.editText,duet);
 await clearStoredLyrics(to,await lyricsRevision(to));
 assert.equal((await readLyricsSource(from,to.id)).editText,duet);
 assert.equal(requests,beforeCopy);
 // Identical tags and near-identical duration are not proof of the same recording.
 const src={...make('itunes:original'),source:'itunes',title:'Bài riêng'};
 const dst={...src,source:'local',id:'lf:explicit.wav'};
 const decoy={...dst,id:'lf:other.wav',durationSec:121};
 const srcRevision=await setLyricsOverride(src,mkLyrics(src,duet),'user','');
 await drafts.save(src.id,'unpublished draft',null,srcRevision,null);
 for(const track of [dst,decoy,{...src,id:'itunes:other'}]) {
   assert.equal((await editorLyricsSnapshot(track)).data.provider,'None');
   assert.equal((await loadPlaybackLyrics(track,false)).provider,'None');
   assert.equal(await lyricsRevision(track),'');
 }
 assert.equal((await editorLyricsSnapshot({...from,id:'catalog:alias',source:'itunes'})).data.provider,'None');
 await assert.rejects(copyLyricsToLocal(src,{...src,id:'catalog:wrong'}),/invalid_move/);
 await drafts.save(decoy.id,'separate draft');
 await assert.rejects(copyLyricsToLocal(src,decoy),/conflict/);
 assert.equal(await drafts.load(decoy.id),'separate draft');
 failWrite='@holysic/lyrics_index_v1';await assert.rejects(copyLyricsToLocal(src,dst),/quota/);failWrite='';
 assert.equal(await lyricsRevision(dst),'');assert.equal(await drafts.load(dst.id),null);
 await copyLyricsToLocal(src,dst);
 const moved=await editorLyricsSnapshot(dst);
 assert.equal(moved.data.editText,duet);assert.equal(moved.data.trackId,dst.id);
 assert.equal((await loadPlaybackLyrics(dst,false)).editText,duet);
 assert.deepEqual(await drafts.loadSnapshot(dst.id),{text:'unpublished draft',base:moved.revision});
 await assert.rejects(copyLyricsToLocal(src,dst),/conflict/);
 assert.deepEqual(await drafts.loadSnapshot(src.id),{text:'unpublished draft',base:srcRevision});
 await markNoLyrics(src,srcRevision);
 assert.equal((await editorLyricsSnapshot(dst)).data.editText,duet);
 assert.equal((await editorLyricsSnapshot(decoy)).data.provider,'None');
 const none={...dst,id:'lf:explicit-none.wav'};
 await copyLyricsToLocal(src,none);
 assert.equal((await editorLyricsSnapshot(none)).data.origin,'override');
 assert.equal((await drafts.loadSnapshot(none.id)).base,'source_changed');
 assert.deepEqual(remapLyricOffsets({[src.id]:-110,[decoy.id]:30},{[src.id]:dst}),{[dst.id]:-110,[decoy.id]:30});
 assert.deepEqual(remapLyricOffsets({[src.id]:90,[dst.id]:0},{[src.id]:dst}),{[dst.id]:0});
 assert.equal(requests,beforeCopy);
 const q={title:'A',artist:'B'};const enabled={youlyplus:false,zing:false,lrclib:true,netease:false,kugou:false,lyricsovh:false};
 global.fetch=async()=>new Response(null,{status:503});assert.equal((await searchLyricsReport(q,'public',enabled)).status,'unavailable');
 global.fetch=async()=>Response.json([]);assert.deepEqual(await searchLyricsReport(q,'public',enabled),{status:'ready',candidates:[]});
 console.log('PASS: device-only startup; raw draft migration/size/lock/quota/conflict, exact bytes and per-import isolation; revisioned body/index rollback; failed vs empty explicit search.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
