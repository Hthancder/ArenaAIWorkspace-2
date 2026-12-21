import assert from 'node:assert/strict';
import test from 'node:test';
import type {ListeningEvent,Track} from '../../src/types/music';
import {HISTORY_CAP} from '../../src/constants/limits';
import {projectLocalDayReplay as replay} from '../../src/services/ai-dj/localDayReplay';
import {recallAiDjListeningDay as recall} from '../../src/services/ai-dj/listeningRecall';
import {sanitizeHistory} from '../../src/services/storage/sanitize';
import {civilDay,dateForDay,daySummary,eventTime,exactDay,listeningCalendar,monthGrid,shiftDay} from '../../src/services/library/listeningCalendar';
import {createJournal,JournalConflict,journalWriter,noteText,parseJournal,searchJournal,
  type JournalBody,type JournalIndex} from '../../src/services/library/journal';

const date='2026-12-12',now=+new Date(2026,11,13,9),at=+new Date(2026,11,12,7);
const track=(id:string):Track=>({id,title:'Nhẹ Buông',artist:'Trúc Đào',durationSec:180,source:'local',artworkUrl:''});
const event=(i:number,song=i<40?'X':'Y'):ListeningEvent=>({id:'play-'+i,track:track(song),playedAt:at+i*180000,listenedSec:60});
const fixture=()=>[...Array.from({length:65},(_,i)=>event(i)),event(0),event(65,'block'),{...event(66),track:{...track('live'),isLive:true}}];
const blocked=(t:Track)=>t.id==='block';
test('E1: same-name editions, source repeats, blocked and live before import, repeat import and reopen',()=>{
  const raw=fixture(),clean=sanitizeHistory(raw).value;
  const merged=sanitizeHistory([...clean,...raw]).value;
  const again=sanitizeHistory(JSON.parse(JSON.stringify(merged))).value;
  for(const history of [raw,clean,merged,again]){
    const journal=daySummary(listeningCalendar(history,blocked,now),date);
    const local=replay(date,history,blocked,now);
    const dj=recall(date,history,blocked,now);
    assert.deepEqual([journal.playCount,journal.unique,journal.seconds,journal.best?.track.id,journal.best?.seconds,journal.countExact],
      [65,2,3900,'X',2400,true]);
    assert.deepEqual([local.playCount,local.rows.length,dj.playCount,dj.tracks.length],[65,50,65,12]);
    assert.equal('events' in dj,false);
    assert.equal('notes' in dj,false);
  }
});
test('E1: same ID with distinct origin, timestamp or recording survives; max seconds and stable keys on repeat import',()=>{
  const a=event(1),later={...a,playedAt:at+1},other={...a,track:track('Y')};
  const history=[a,{...a,listenedSec:85},later,other,{...a,id:'play-1-2'}];
  const first=sanitizeHistory(history).value;
  assert.equal(first.length,4);assert.equal(first[0].listenedSec,85);
  assert.equal(new Set(first.map(x=>x.id)).size,4);
  assert.deepEqual(sanitizeHistory([...first,...history]).value,first);
  assert.deepEqual(sanitizeHistory([...first,...first]).value,first);
  assert.equal(replay(date,history,blocked,now).rows.length,4);
  assert.equal(a.listenedSec,60);
});
test('E1: duration precedes recency and stable key; partial day not inferred from sample size; invalid seconds excluded',()=>{
  const extra=Array.from({length:HISTORY_CAP-65},(_,i)=>({...event(i+80),listenedSec:0,playedAt:at}));
  const calendar=listeningCalendar([...fixture().slice(0,65),...extra],blocked,now);
  const s=daySummary(calendar,date);
  assert.equal(s.playCount,65);assert.equal(s.countExact,false);assert.equal(s.seconds,3900);
  assert.equal(exactDay(calendar,'2026-12-13'),true);
  const a=event(0),b=event(1,'B'),bad={...event(2),listenedSec:NaN};
  const tie=daySummary(listeningCalendar([a,b,bad],blocked,now),date);
  assert.equal(tie.best?.track.id,'B');assert.equal(tie.playCount,2);assert.equal(tie.missing,true);
  assert.equal(daySummary(listeningCalendar([{...b,playedAt:a.playedAt},a],blocked,now),date).best?.track.id,'B');
});
test('E2: leap dates, 23/25-hour civil days, a play across midnight, time-zone change and fallback for legacy records',()=>{
  const prior=process.env.TZ;
  try{
    process.env.TZ='America/New_York';
    assert.ok(dateForDay('2024-02-29'));assert.equal(dateForDay('2025-02-29'),undefined);
    assert.equal(monthGrid('2024-02-29').filter(Boolean).length,29);
    for(const [day,hours] of [['2026-03-08',23],['2026-11-01',25]] as const) {
      const next=shiftDay(day,1),midnight=dateForDay(day)!,end=dateForDay(next)!;
      midnight.setHours(0);end.setHours(0);
      assert.equal((+end-+midnight)/3600000,hours);
      const play={...event(0),playedAt:+end-1000};
      assert.equal(civilDay(new Date(play.playedAt)),day);
      assert.equal(daySummary(listeningCalendar([play],blocked,now),day).playCount,1);
      assert.equal(daySummary(listeningCalendar([play],blocked,now),next).playCount,0);
    }
    const start={...event(0),playedAt:Date.parse('2026-12-12T00:01:00+07:00'),startDay:date,utcOffsetMinutes:420};
    const local={...event(1),playedAt:start.playedAt};
    for(const zone of ['Asia/Ho_Chi_Minh','America/New_York','Europe/London']){
      process.env.TZ=zone;
      assert.equal(eventTime(start).day,date);
      assert.equal(eventTime(local).day,civilDay(new Date(start.playedAt)));
      assert.equal(replay(date,[start],blocked,now).rows[0].clock,'00:01');
      assert.equal(recall(date,[start],blocked,now).playCount,1);
      assert.equal(parseJournal(date,null).day,date);
    }
    assert.equal(eventTime({...start,startDay:'2026-02-30'}).legacy,true);
  }finally{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior;}
});
test('E2: 2,000 combined characters preserve tones, emoji, flags, joiners; local matching excludes drafts',()=>{
  const combined='o\u031b\u0301🎷👩🏽‍🚀🇻🇳'.repeat(500);
  for(const split of [undefined,null]){
    const result=noteText(combined+'Z',split);
    assert.equal(result.text,combined);assert.equal(result.count,2000);
  }
  const index:JournalIndex=new Map([[date,{text:'Mưa đầu mùa',mood:'wistful',version:1,updatedAt:now,photos:[]}]]);
  const c=listeningCalendar(fixture(),blocked,now);
  for(const query of ['mua dau','bang khuang','wistful','truc dao','nhe buong','12/12/2026',date])assert.deepEqual(searchJournal(query,c,index),[date]);
  assert.deepEqual(searchJournal('HS_DRAFT_E5',c,index),[]);
  assert.deepEqual(searchJournal('mua',undefined,index),[date]);
});
function mock(){
  const values=new Map<string,string>();
  const hooks={full:false,beforeWrite:async()=>{},beforeRead:async()=>{}};
  const store=createJournal({
    getItem:async k=>{await hooks.beforeRead();return values.get(k)??null;},
    setItem:async(k,v)=>{await hooks.beforeWrite();if(hooks.full)throw Error('full');values.set(k,v);},
  },undefined,()=>now);
  return {store,values,hooks};
}
const content=(text:string):JournalBody=>({text,mood:null});
test('E2: one durable envelope, mood-only note, blank draft, full disk and unsupported data',async()=>{
  const {store,values,hooks}=mock(),empty=await store.read(date);
  assert.deepEqual(await store.change(empty,{type:'draft',value:content('  ')}),empty);
  assert.equal(values.size,0);
  const save=await store.change(empty,{type:'save',value:{text:'',mood:'calm'}});
  assert.ok(save?.saved);
  const draft=await store.change(save,{type:'draft',value:content('HS_DRAFT_E5')});
  assert.ok(draft?.draft);assert.equal(draft.draft.base,save.saved.version);
  hooks.full=true;
  await assert.rejects(store.change(draft,{type:'save',value:content('new')}));
  assert.deepEqual(await store.read(date),draft);
  hooks.full=false;
  await assert.rejects(store.change(draft,{type:'save',value:content('')}));
  await assert.rejects(store.change(await store.read('2026-12-14'),{type:'draft',value:content('future')}));
  assert.throws(()=>parseJournal(date,JSON.stringify({...draft,schema:2})));
  assert.throws(()=>parseJournal(date,JSON.stringify({...draft,saved:{...draft.saved,photos:['private']}})));
  assert.equal(values.size,1);
  const deleted=await store.change(draft,{type:'delete'});
  assert.equal(deleted?.saved,null);assert.equal(deleted?.draft,null);
  assert.ok(![...values.values()].join('').includes('HS_DRAFT_E5'));
  await assert.rejects(store.change(empty,{type:'draft',value:content('old')}),JournalConflict);
});
test('E4: delayed in-flight draft loses to latest draft or committed note; stale tabs and corrupt pages never win',async()=>{
  const {store,values,hooks}=mock(),base=await store.read(date);
  const writer=journalWriter(store,base);
  let entered!:()=>void,release!:()=>void;
  const inside=new Promise<void>(r=>{entered=r;});
  const wait=new Promise<void>(r=>{release=r;});
  hooks.beforeWrite=async()=>{entered();await wait;};
  const old=writer.put({type:'draft',value:content('old')});
  await inside;
  const newer=writer.put({type:'draft',value:content('new')});
  release();await old;const draft=await newer;
  assert.ok(draft?.draft);assert.equal(draft.draft.text,'new');
  const dropped=writer.put({type:'draft',value:content('late')});
  const saved=await writer.put({type:'save',value:content('saved')});
  await dropped;
  assert.ok(saved?.saved);assert.equal(saved.draft,null);
  const stale=journalWriter(store,saved);
  await writer.put({type:'delete'});
  await assert.rejects(stale.put({type:'draft',value:content('stale')}),JournalConflict);
  assert.equal((await store.read(date)).saved,null);
  const key=[...values.keys()][0];values.set(key,'bad');
  await assert.rejects(writer.put({type:'draft',value:content('test')}));
  assert.equal(values.get(key),'bad');
});
test('E4: cancelled timer cannot write after a suspended read or recreate deleted work',async()=>{
  const {store,values,hooks}=mock(),base=await store.read(date),w=journalWriter(store,base);
  hooks.beforeRead=async()=>{w.invalidate();};
  assert.equal(await w.put({type:'draft',value:content('late')}),undefined);
  assert.equal(values.size,0);
});
