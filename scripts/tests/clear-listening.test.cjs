// Real listening, journal and durable store logic with synthetic, fault-injectable storage.
// No OS, real user data or physical device is exercised here.
const {test}=require('node:test'),A=require('node:assert/strict'),Module=require('node:module');
const db=new Map(),load=Module._load;
let failRemove='',failSet='',pauseKey='',release;
const disk={
  async getItem(key){return db.get(key)??null;},
  async getAllKeys(){return [...db.keys()];},
  async multiGet(keys){return keys.map(k=>[k,db.get(k)??null]);},
  async setItem(key,value){
    if(key===failSet)throw Error('disk');
    if(key===pauseKey)await new Promise(r=>{release=r;});
    db.set(key,value);
  },
  async removeItem(key){if(key===failRemove)throw Error('disk');db.delete(key);},
};
global.__DEV__=false;
Module._load=function(id,...args){
  if(id==='@react-native-async-storage/async-storage')return disk;
  if(['expo-document-picker','expo-file-system','expo-file-system/legacy','expo-sharing'].includes(id))return {};
  if(id==='react-native')return {Platform:{OS:'ios'},AppState:{addEventListener(){}}};
  if(id.endsWith('.png'))return 1;
  return load.call(this,id,...args);
};
const {journal}=require('../../src/services/library/journalStore.ts');
const {JOURNAL_PREFIX}=require('../../src/services/library/journal.ts');
const {civilDay,shiftDay}=require('../../src/services/library/listeningCalendar.ts');
const {previewErasure,eraseListening}=require('../../src/services/storage/clearListening.ts');
const {HISTORY:H,CUT,JOURNAL_CUT,recoverySlot}=require('../../src/services/storage/listeningAccess.ts');
const {StorageService:S}=require('../../src/services/storage/storageService.ts');
Module._load=load;

const today=civilDay(new Date()),yesterday=shiftDay(today,-1),older=shiftDay(today,-10);
const event=(id,date)=>({id,playedAt:new Date(date+'T00:00:00').getTime(),listenedSec:70,
  track:{id,title:'A',artist:'B',source:'local',durationSec:180}});
const plays=[event('now',today),event('old',older)];
const body={text:'private text',mood:null};
const raw=k=>JSON.parse(db.get(k)??'null');

test('E4: stale saves, quarantined bytes, abandoned generations and legacy snapshots cannot resurrect plays',async()=>{
  db.set(H,JSON.stringify(plays));
  await S.boot();
  S.openLibraryWrites();
  const snapshot=await S.loadHistory();
  failSet=H;
  A.equal(await S.saveHistory(plays,snapshot.epoch),false);
  failSet='';
  const review=await previewErasure('today');
  A.equal(review.plays,1);
  const orphan=recoverySlot('old');
  db.set(orphan,db.get(H));db.set(H+'::corrupt',db.get(H));
  failRemove=orphan;
  A.equal((await eraseListening(review,false)).failed,true);
  A.deepEqual(raw(H),plays);
  failRemove='';
  await A.rejects(eraseListening(review,false),/listening_changed/);
  const report=await eraseListening(await previewErasure('today'),false);
  A.equal(report.history,true);A.equal(report.failed,false);
  A.deepEqual(raw(H),plays.slice(1));
  A.ok(!db.has(orphan)&&!db.has(H+'::corrupt')&&!db.has(H+'::bak'));
  // Both an out-of-date playback callback and a prior-generation recovery file are ignored.
  await S.saveHistory(plays,snapshot.epoch);
  A.deepEqual(raw(H),plays.slice(1));
  db.set(H+'::bak',JSON.stringify(plays));db.delete(H);
  A.deepEqual((await S.loadHistory()).events.map(e=>e.id),['old']);
  const current=await S.loadHistory();
  const before=await previewErasure('all');
  // A non-identifying duration flush can finish before the user confirms.
  pauseKey=H;
  const changing=S.saveHistory([{...plays[1],listenedSec:88}],current.epoch);
  await new Promise(r=>setImmediate(r));
  A.equal(typeof release,'function');
  const clearing=eraseListening(before,false);
  pauseKey='';release();
  await changing;
  A.equal((await clearing).failed,false);
  A.deepEqual(raw(H),[]);
  A.ok(db.get(CUT));
  db.set(H+'::bak',JSON.stringify(plays));db.set(H,'{bad');
  A.deepEqual((await S.loadHistory()).events,[]);
  A.equal(db.get(H),'{bad');
});

test('E4: draft-only days, stale blank and existing editors, interrupted deletion and intentional restore',async()=>{
  db.set(H,JSON.stringify(plays));
  const before=await journal.read(today),blank=await journal.read(older);
  const draft=await journal.change(before,{type:'draft',value:body});
  const saved=await journal.change(await journal.read(yesterday),{type:'save',value:body});
  const review=await previewErasure('all');
  A.deepEqual([review.journal.days,review.journal.drafts,review.journal.photos],[2,1,0]);
  A.ok(!JSON.stringify(review).includes(body.text));
  failSet=JOURNAL_PREFIX+today;
  const interrupted=await eraseListening(review,true);
  A.deepEqual(interrupted,{history:true,days:1,pendingPhotos:false,failed:true});
  A.deepEqual(raw(H),[]);
  A.ok(db.has(JOURNAL_CUT));A.ok((await journal.read(today)).draft);
  A.equal((await journal.read(yesterday)).saved,null);
  failSet='';
  const remaining=await previewErasure('all');
  A.equal(remaining.journal.days,1);
  A.equal((await eraseListening(remaining,true)).days,1);
  for(const page of [saved,draft,blank]){
    await A.rejects(journal.change(page,{type:'draft',value:body}),/journal_conflict/);
    A.equal((await journal.read(page.day)).draft,null);
  }
  const restored=await journal.change(await journal.read(today),{type:'restore',value:body});
  A.equal(restored.saved.text,body.text);
  await A.rejects(journal.change(draft,{type:'draft',value:body}),/journal_conflict/);
  const noOp=await journal.change(await journal.read(older),{type:'draft',value:{...body,text:''}});
  A.equal((await journal.change(noOp,{type:'draft',value:body})).draft.text,body.text);
});

test('E4: reject changed history identities and day versions, keep independently unreadable journal untouched',async()=>{
  db.set(H,JSON.stringify(plays));
  const closed=await previewErasure('all');
  db.set(H,JSON.stringify([event('different',today),plays[1]]));
  await A.rejects(eraseListening(closed,false),/listening_changed/);
  const review=await previewErasure('all');
  await journal.change(await journal.read(today),{type:'save',value:{...body,text:'new'}});
  await A.rejects(eraseListening(review,true),/listening_changed/);
  A.equal(raw(H).length,2);
  db.set(JOURNAL_PREFIX+older,'{bad');
  const guarded=await previewErasure('all');
  A.equal(guarded.journal,undefined);
  await A.rejects(eraseListening(guarded,true),/listening_changed/);
  A.equal((await eraseListening(guarded,false)).history,true);
  A.equal(db.get(JOURNAL_PREFIX+older),'{bad');
  A.equal((await journal.read(today)).saved.text,'new');
});
