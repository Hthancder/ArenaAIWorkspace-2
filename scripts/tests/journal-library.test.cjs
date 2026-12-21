// Real backup parsing and merge paths, without a real file picker/share sheet.
const assert = require('node:assert/strict'), Module = require('node:module');
const load=Module._load;
Module._load=function(id,...args){
  if(['expo-document-picker','expo-file-system','expo-sharing'].includes(id))return {};
  if(id==='react-native')return {Platform:{OS:'web'}};
  return load.call(this,id,...args);
};
const {parseBackup,mergeLibrary,buildBackup}=require('../../src/services/library/libraryTools.ts');
Module._load=load;
const {listeningCalendar,daySummary}=require('../../src/services/library/listeningCalendar.ts');
const {projectLocalDayReplay}=require('../../src/services/ai-dj/localDayReplay.ts');
const {sanitizeHistory}=require('../../src/services/storage/sanitize.ts');

const at=new Date(2026,11,12,7).getTime(),now=new Date(2026,11,13,9).getTime();
const valid=Array.from({length:65},(_,i)=>({id:'fixture-'+i,playedAt:at+i*180000,listenedSec:60,
  track:{id:i<40?'X':'Y',source:'local',title:'Cùng tên',artist:'Cùng nghệ sĩ',durationSec:180}}));
const first=valid[0],blocked=t=>t.id==='hidden';
const raw=[...valid,first,{...first,id:'hidden',track:{...first.track,id:'hidden'}},
  {...first,id:'live',track:{...first.track,isLive:true}}];
const empty={likedTracks:[],playlists:[],history:[],searchHistory:[]};
const packageFor=history=>JSON.stringify(buildBackup({...empty,history}));
const backup=packageFor(raw);
let current=empty;
for(const mode of ['replace','merge','merge']){
  const imported=parseBackup(backup);
  current=mergeLibrary(current,imported,mode);
  const reboot=sanitizeHistory(JSON.parse(JSON.stringify(current.history))).value;
  for(const history of [current.history,reboot]){
    const day=daySummary(listeningCalendar(history,blocked,now),'2026-12-12');
    assert.deepEqual([day.playCount,day.unique,day.seconds,day.best.track.id],[65,2,3900,'X']);
    assert.equal(projectLocalDayReplay(day.day,history,blocked,now).rows.length,50);
  }
}
const distinct=packageFor([first,{...first,playedAt:at+700},{...first,id:'other'},{...first,track:{...first.track,id:'Y'}}]);
for(let i=0;i<2;i++){
  current=mergeLibrary(current,parseBackup(distinct),'merge');
  assert.equal(current.history.length,70);
  assert.equal(new Set(current.history.map(h=>h.id)).size,70);
}
console.log('PASS E1: actual backup replacement + repeated import + reboot; stable event collisions preserved.');
