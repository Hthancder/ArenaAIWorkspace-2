import assert from 'node:assert/strict';
import test from 'node:test';
import {projectLocalDayReplay as project, validateLocalDayReplay as validate} from '../../src/services/ai-dj/localDayReplay';
import {recallAiDjListeningDay as recall} from '../../src/services/ai-dj/listeningRecall';
import {HISTORY_CAP} from '../../src/constants/limits';
import type {ListeningEvent,Track} from '../../src/types/music';
const d='2026-11-01',at=new Date(2026,10,1).getTime(),end=new Date(2026,10,2).getTime(),now=end+60000;
const track=(id:string):Track=>({id,title:id,artist:'Artist',artworkUrl:'',source:'local',durationSec:100});
const ev=(id:string,t=at,record=track(id)):ListeningEvent=>({id,track:record,playedAt:t,listenedSec:30});
const allow=()=>false;
test('civil day includes local midnight through dusk/DST; excludes adjacent dates, future plays, blocks, live and insufficient starts',()=>{
 const outer=[ev('before',at-1),ev('midnight'),ev('late',end-1),ev('after',end),ev('live',at,{...track('live'),isLive:true}),ev('block'),{...ev('skip'),listenedSec:1}];
 const p=project(d,outer,t=>t.id==='block',now);assert.deepEqual(p.rows.map(r=>r.key),['midnight','late']);assert.equal(p.dateLabel,d);
 assert.equal(project('2026-11-02',[ev('future',now+1)],allow,now).status,'empty');assert.equal(project('2026-11-03',outer,allow,now).status,'future');
 if(process.env.TZ==='America/New_York')assert.equal((end-at)/3600000,25);
});
test('repeated event IDs dedup; separate plays of the same song survive, order is by date not selection',()=>{
 const rec=track('repeat'),history=[ev('b',at+10,rec),ev('a',at,rec),ev('a',at,rec)],p=project(d,history,allow,now);
 assert.equal(p.playCount,2);assert.deepEqual(p.rows.map(r=>r.key),['a','b']);const r=validate(p,['b','a','b'],history,allow,now);
 assert.ok(r.ok);assert.deepEqual(r.tracks.map(t=>t.id),['repeat','repeat']);
});
test('50 local rows and 12 unchanged AI results; no raw events on returned AI interface',()=>{
 const h=Array.from({length:65},(_,i)=>ev('occurrence-'+i,at+i,track('track-'+i))).reverse();
 const p=project(d,h,allow,now),a=recall(d,h,allow,now);
 assert.equal(p.playCount,65);assert.equal(p.countExact,true);assert.equal(p.rows.length,50);
 assert.deepEqual(Object.keys(a).sort(),['countExact','dateLabel','playCount','status','tracks']);
 assert.deepEqual(a.tracks.map(t=>t.id),p.rows.slice(0,12).map(r=>r.track.id));
 assert.equal(JSON.stringify(a).includes('occurrence-'),false);
});
test('unavailable is distinct from empty, and saturation on day/older is lower-bound only',()=>{
 assert.equal(project(d,null,allow,now).status,'unavailable');assert.equal(project(d,[],allow,now).status,'empty');
 assert.equal(project('2026-02-30',[],allow,now).status,'invalid_date');
 assert.equal(project(d,[ev('a')],()=>{throw Error('blocklist inaccessible');},now).status,'unavailable');
 const h=Array.from({length:HISTORY_CAP},(_,i)=>ev(String(i),at+i));
 assert.equal(project(d,h,allow,now).status,'partial');
 const older=project('2026-10-31',h,allow,now);assert.equal(older.status,'partial');assert.equal(older.rows.length,0);
 h[0]=ev('old',at-1);assert.equal(project(d,h,allow,now).countExact,true);
});
test('recheck latest history, track identity/metadata, timestamps and artist block; no partial append',()=>{
 const h=[ev('1'),ev('2',at+12)],p=project(d,h,allow,now);const selection=['1','2'];
 for(const latest of [null,[],h.slice(1),[h[0],{...h[1],playedAt:at+13}],[h[0],{...h[1],track:{...h[1].track,title:'replaced'}}]])
   assert.deepEqual(validate(p,selection,latest,allow,now),{ok:false});
 assert.deepEqual(validate(p,selection,h,t=>t.id==='2',now),{ok:false});
 assert.deepEqual(validate(p,['not-reviewed'],h,allow,now),{ok:false});
 assert.deepEqual(validate(p,[],h,allow,now),{ok:false});
 h[1].track.title='mutated in place';assert.deepEqual(validate(p,selection,h,allow,now),{ok:false});
});
