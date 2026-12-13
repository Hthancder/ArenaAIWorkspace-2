const A=require('node:assert/strict'),Module=require('node:module');
const load=Module._load,store=new Map(),platform={OS:'web'};
Module._load=function(id,...args){
 if(id==='@react-native-async-storage/async-storage')return {getItem:async k=>store.get(k)??null};
 if(['expo-document-picker','expo-file-system','expo-sharing'].includes(id))return {};
 if(id==='react-native')return {Platform:platform};
 return load.call(this,id,...args);
};
const {readStoredReplaySource,replaySourceAtCommit,replaySourceFromStored}=require('../../src/services/library/replaySource.ts');Module._load=load;
global.window={localStorage:{getItem:k=>store.get(k)??null}};
(async()=>{
 const history='@holysic/history_v1',prefs='@holysic/preferences_v1',track={id:'a',title:'A',artist:'Studio Artist'};
 const raw=JSON.stringify([{id:'earlier',track,playedAt:1000,listenedSec:40}]);store.set(history,raw);
 const original=await readStoredReplaySource();A.equal(original.history.length,1);A.equal(original.blocked(track),false);
 store.delete(history);A.equal(replaySourceAtCommit(original).history.length,0,'erasure while checking auth is authoritative');
 store.set(history,raw);store.set(prefs,JSON.stringify({blacklist:{artists:['Studio Artist'],tracks:[]}}));A.equal(replaySourceAtCommit(original).blocked(track),true);
 store.set(prefs,'{broken');A.throws(()=>replaySourceAtCommit(original));A.equal(store.get(prefs),'{broken','read did not repair or overwrite malformed prefs');
 A.throws(()=>replaySourceFromStored('{}','{}'));A.throws(()=>replaySourceFromStored('[]','{"blacklist":{"tracks":null}}'));
 platform.OS='ios';A.equal(replaySourceAtCommit(original),original);
 console.log('PASS: approved replay uses live stored events/blacklist, erasure or new block wins, read errors are not playable defaults.');
})().catch(e=>{console.error(e);process.exitCode=1;});
