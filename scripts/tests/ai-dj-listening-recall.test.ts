import assert from 'node:assert/strict';
import { recallAiDjListeningDay as recall } from '../../src/services/ai-dj/listeningRecall';
import { HISTORY_CAP } from '../../src/constants/limits';
import type { ListeningEvent, Track } from '../../src/types/music';
const track = (id:string,durationSec=180):Track=>({id,title:id,artist:'Artist',source:'local',artworkUrl:'file:///art',durationSec});
const event=(id:string,t:Track,at:number,sec=30):ListeningEvent=>({id,track:t,playedAt:at,listenedSec:sec});
const local=(y:number,m:number,d:number,h=12)=>new Date(y,m-1,d,h).getTime();
const now=local(2026,12,9); // Wednesday
const allow=()=>false;
let n=0;
function t(name:string,fn:()=>void){fn();n++;console.log('✓ '+name);}
t('Tuesday means different things for previous occurrence vs previous calendar week',()=>{
  const label=(q:string)=>recall(q,[],allow,now).dateLabel;
  assert.equal(label('What did I hear last Tuesday?'),'2026-12-08');
  assert.equal(label('Tuesday of last week'),'2026-12-01');
  assert.equal(label('Thứ Ba tuần trước mình nghe gì?'),'2026-12-01');
  assert.equal(label('Thứ 3 vừa rồi'),'2026-12-08');
  assert.equal(label('Chủ nhật tuần trước'),'2026-12-06');
  assert.equal(label('last Wednesday'),'2026-12-02');
});
t('today/yesterday and explicit EN, VI, ISO civil dates',()=>{
  for(const phrase of ['yesterday','hôm qua','2026-12-08','December 8th, 2026','8 Dec 2026','ngày 08/12/2026','ngày 8 tháng 12 năm 2026']){
    assert.equal(recall(phrase,[],allow,now).dateLabel,'2026-12-08',phrase);
  }
  assert.equal(recall('hôm nay',[],allow,now).dateLabel,'2026-12-09');
});
t('ambiguous, unsupported, impossible or future date never accesses history',()=>{
  const rows=new Proxy([] as ListeningEvent[],{get(){throw Error('should not touch history');}});
  for(const [phrase,status] of [
    ['my history','needs_date'],['Tuesday','ambiguous'],['last Tuesday or yesterday or today','ambiguous'],
    ['04/03/2026','ambiguous'],['2026-02-29','invalid_date'],['Tuesday 2026-12-07','ambiguous'],['tomorrow','future'],['2027-01-01','future'],
  ]) assert.equal(recall(phrase,rows,allow,now).status,status,phrase);
});
t('eligible plays, duplicates, ordering, skips, short tracks and empty result',()=>{
  const a=track('A'),b=track('B',20),d=local(2026,12,8,0);
  const rows=[event('r2',a,d+20),event('r1',b,d+1,10),event('r1',b,d+1,10),event('r3',a,d+30),
    event('nonfinite',a,NaN),event('zero',a,d+4,0),event('skip',a,d+15,29),event('bad',a,d+15,NaN),
    event('blocked',track('blocked'),d+12),event('radio',{...a,isLive:true},d+18),event('estimate',{...b,durationEstimated:true},d+14,10),event('other',a,d-1)];
  const result=recall('hôm qua',rows,t=>t.id==='blocked',now);
  assert.equal(result.status,'ok');assert.equal(result.playCount,3);assert.equal(result.countExact,true);
  assert.deepEqual(result.tracks.map(t=>t.id),['B','A','A']);
  assert.equal(Object.hasOwn(result,'playedAt'),false);
  assert.equal(recall('hôm nay',rows,allow,now).status,'empty');
});
t('returns earliest 12 eligible rows, exact count on retained event sample; signals incomplete oversized history',()=>{
  const rows=Array.from({length:18},(_,i)=>event(String(i),track(String(i)),now-100-i));
  const result=recall('today',rows,allow,now);
  assert.equal(result.playCount,18);assert.equal(result.tracks.length,12);assert.equal(result.tracks[0].id,'17');
  const oversized=recall('today',Array.from({length:HISTORY_CAP+1},(_,i)=>event(String(i),track('x'),now-1)),allow,now);
  assert.equal(oversized.status,'partial');assert.equal(oversized.countExact,false);assert.equal(oversized.playCount,HISTORY_CAP);
});
t('civil-day boundary follows the device timezone for English and Vietnamese; no UTC day drift',()=>{
  const prior=process.env.TZ;
  try{
    process.env.TZ='Asia/Ho_Chi_Minh';
    const rows=[event('x',track('morning'),Date.parse('2026-12-07T17:00:00Z')),event('y',track('next'),Date.parse('2026-12-08T17:00:00Z'))];
    assert.deepEqual(recall('2026-12-08',rows,allow,Date.parse('2026-12-09T06:00:00Z')).tracks.map(t=>t.id),['morning']);
    process.env.TZ='America/New_York';
    for(const [day,start,end] of [
      ['2026-03-08','2026-03-08T05:00:00Z','2026-03-09T04:00:00Z'], // 23h day
      ['2026-11-01','2026-11-01T04:00:00Z','2026-11-02T05:00:00Z'], // 25h day
    ]){
      const a=Date.parse(start),b=Date.parse(end);
      const events=[event('a',track('start'),a),event('b',track('end'),b-1),event('c',track('exclude'),b),event('d',track('prior'),a-1)];
      assert.deepEqual(recall(day,events,allow,b+100).tracks.map(t=>t.id),['start','end']);
    }
  }finally{if(prior===undefined) delete process.env.TZ;else process.env.TZ=prior;}
});
t('a saturated real retained history cannot promise an exact result on its cutoff day or earlier',()=>{
  const cutoff=local(2026,12,1), recent=local(2026,12,8);
  const full=Array.from({length:HISTORY_CAP},(_,i)=>event(String(i),track('song'),i===0?cutoff:recent));
  const cut=recall('2026-12-01',full,allow,now);
  assert.equal(cut.countExact,false);assert.equal(cut.playCount,1);assert.equal(cut.status,'partial');
  const old=recall('2026-11-30',full,allow,now);
  assert.equal(old.playCount,0);assert.equal(old.status,'partial');
  assert.equal(recall('2026-12-08',full,allow,now).countExact,true);
});
console.log(n+'/'+n+' passed');
