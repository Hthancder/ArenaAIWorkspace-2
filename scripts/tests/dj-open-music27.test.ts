import assert from 'node:assert/strict';
import test from 'node:test';
import {strictToolParameters} from '../../src/services/ai/contracts/strictTool';
import type {Track,ListeningEvent} from '../../src/types/music';
import {djSavedArgsSchema} from '../../src/services/ai-dj/agent';
import {isAiDjDatedRecall,recallAiDjListeningDay} from '../../src/services/ai-dj/listeningRecall';
import {findAiDjSavedTracks} from '../../src/services/ai-dj/savedCollection';
import {createSongTools,listeningPatterns,stillRecorded,type PatternQuery} from '../../src/services/ai-dj/songEvidence';
import {finishTool,musicStep,newTurnActivity,scheduleDrafted,startTool} from '../../src/components/screens/djTurnActivity';

const song=(n:number,extra:Partial<Track>={}):Track=>({
  id:'private-record-'+n,source:'itunes',artist:'Mai',album:'Dòng sông',title:'Nắng',durationSec:240,
  artworkUrl:'https://private.invalid/art',...extra,
});
const now=new Date(2026,11,14,12).getTime();
const play=(n:number,ago:number,track:Track,seconds=60):ListeningEvent=>({
  id:'private-play-'+n,track,playedAt:new Date(2026,11,14-ago,10).getTime(),playbackKind:'full',listenedSec:seconds,
});
const duo=song(2,{artist:'Trí',artists:['Trí','Mai']});
const history=[play(1,0,song(1),150),play(2,0,duo),play(3,5,duo),play(4,6,song(3,{album:'Live'})),
  play(5,7,song(1),100),play(6,13,song(1)),play(7,14,song(1)),
  play(8,1,song(4,{artist:'Mai Lan'})),play(9,2,song(5,{title:'Nắng (Live)'})),
  play(10,3,song(6,{album:'Dong song'})),play(11,2,song(7),2),
  {...play(12,1,song(7)),playbackKind:'preview' as const},play(13,0,song(8,{artist:'Blocked'}))];
const scope:PatternQuery={days:7,order:'duration',artist:'Mai',title:'Nắng',album:'Dòng   sông'};
const blocked=(t:Track)=>t.artist==='Blocked';
const window=(q:PatternQuery,events=history)=>listeningPatterns(q,events,blocked,now);
const {patterns,details}=createSongTools({listeningPatterns:async q=>window(q),recordingLyrics:async()=>undefined},
  'dj-listening-patterns','dj-song-details');
const ctx={signal:new AbortController().signal} as any;
test('matched listening windows compare disjoint periods, exact editions and credited collaborators, not plays alone',()=>{
  const a=window(scope),b=window({...scope,endDaysAgo:7});
  assert.deepEqual([a.start,a.end,a.plays,a.recordings,a.seconds,a.activeDays],['2026-12-08','2026-12-14',3,2,270,2]);
  assert.deepEqual([b.start,b.end,b.plays,b.seconds,b.activeDays],['2026-12-01','2026-12-07',2,160,2]);
  assert.deepEqual(a.rows.map(r=>r.plays),[1,2]);
  assert.deepEqual(window({...scope,order:'frequent'}).rows.map(r=>r.plays),[2,1]);
  assert.deepEqual(window({...scope,endDay:'2026-12-07'}),b);
  assert.equal(window({...scope,artist:'Other'}).plays,0);
  assert.equal(window({days:7,order:'recent'}).plays,7);
  assert(!stillRecorded(a.proof,window(scope,history.slice(1)).proof));
  assert(stillRecorded(b.proof,window({...scope,endDaysAgo:7},history.slice(1)).proof));
});
test('all aggregates cover the retained filtered rows, not just eight displays; h handles stay private and verifiable',async()=>{
  const many=Array.from({length:10},(_,i)=>play(i+1,i%6,song(i),60+i));
  const x=window(scope,many);
  assert.equal(x.rows.length,8);assert.equal(x.recordings,10);assert.equal(x.seconds,645);
  const current=await patterns.execute(scope,ctx) as any;
  const before=await patterns.execute({...scope,endDaysAgo:7},ctx) as any;
  assert.equal(current.listenedSeconds,270);assert.equal(before.activeDays,2);
  assert.notEqual(current.songs[0].id,before.songs[0].id);
  const detail=await details.execute({id:current.songs[0].id,lyrics:false},ctx) as any;
  assert.equal(detail.album,'Dòng sông');
  assert(!/private-|https:|playedAt|proof/.test(JSON.stringify([current,before,detail])));
  const missing=await patterns.execute({...scope,album:'Other'},ctx) as any;
  assert.equal(missing.status,'empty');assert.deepEqual(missing.songs,[]);
});
test('strict model schemas accept prior callers but never silently broaden malformed filters, dates or windows',()=>{
  assert(patterns.argsSchema.parse({order:'recent',days:1}).ok);
  assert(patterns.argsSchema.parse({...scope,endDaysAgo:83}).ok);
  for(const bad of [{endDay:'2026-12-07'},{endDaysAgo:84},{endDaysAgo:-1},{endDaysAgo:2.5},
    {days:1,endDaysAgo:1},{artist:'  '},{title:7},{title:'file:///secret'},{album:'x\ny'},{album:null}])
    assert.equal(patterns.argsSchema.parse({...scope,...bad}).ok,false,JSON.stringify(bad));
  assert.throws(()=>window({...scope,endDay:'2026-12-15'}));
  assert.throws(()=>window({...scope,endDay:'2025-12-07'}));
  // Since R31 local parsers describe optional fields, then the delivery layer
  // strengthens them on the wire. Check both the untouched local and actual strict schemas.
  for(const [name,local] of [[patterns.id,patterns.argsSchema.jsonSchema],['dj-find-saved-tracks',djSavedArgsSchema.jsonSchema]] as const){
    const schema=strictToolParameters(name,local!) as any;
    const raw=local as any;
    assert.equal(raw.additionalProperties,false);
    for(const [key,field] of Object.entries<any>(raw.properties)){
      const optional=!raw.required.includes(key);
      assert.deepEqual(schema.properties[key].type,optional?[field.type,'null']:field.type);
    }
    assert.deepEqual(Object.keys(schema.properties).sort(),[...schema.required].sort());
    assert.equal(schema.additionalProperties,false);
  }
});
const saved={collection:'liked' as const,playlistName:'',query:'nang',artist:'Mai',album:'Dòng sông',minSeconds:90,maxSeconds:180,order:'shortest' as const};
const liked=[...Array.from({length:16},(_,i)=>song(i,{durationSec:150+i})),
  song(19,{durationSec:90}),song(20,{durationSec:180}),song(21,{durationSec:180.1}),song(22,{durationSec:89.9}),
  song(23,{artist:'Other',durationSec:100}),song(24,{album:'Studio',durationSec:95})];
const request='Album Dòng sông trong mục Đã thích';
test('saved duration and exact album filters apply before the display limit and never reorder the collection',()=>{
  const snapshot=JSON.stringify(liked);
  const first=findAiDjSavedTracks(saved,request,liked,[],blocked);
  assert.equal(first.status,'partial');assert.equal(first.tracks.length,12);
  assert.deepEqual(first.tracks.slice(0,2).map(t=>t.durationSec),[90,150]);
  assert.equal(findAiDjSavedTracks({...saved,order:'longest'},request,liked,[],blocked).tracks[0].durationSec,180);
  assert.equal(JSON.stringify(liked),snapshot);
  const unseen=findAiDjSavedTracks({...saved,album:'Studio'},request,liked,[],blocked);
  assert.deepEqual(unseen,{status:'name_required',tracks:[]});
  const withheld=findAiDjSavedTracks(saved,request,[song(1,{durationEstimated:true}),song(2,{isLive:true})],[],blocked);
  assert.deepEqual(withheld,{status:'partial',tracks:[]});
  const only=findAiDjSavedTracks({...saved,collection:'playlist',playlistName:'Sáng'},request+' trong playlist Sáng',[],
    [{id:'local',name:'Sáng',tracks:liked.slice(-6)}],blocked);
  assert.deepEqual(only.tracks.map(t=>t.durationSec),[90,180]);
});
test('malformed saved bounds and unsupported destinations never reach the library',()=>{
  assert(djSavedArgsSchema.parse(saved).ok);
  assert(djSavedArgsSchema.parse({collection:'liked',playlistName:'',query:''}).ok);
  for(const bad of [{album:'https://foo.invalid/'},{minSeconds:-1},{minSeconds:0.1},{maxSeconds:89},{order:'edit'},
    {artist:1},{artist:'a'.repeat(81)},{endpoint:'https://private.invalid'}])
    assert.equal(djSavedArgsSchema.parse({...saved,...bad}).ok,false);
});
test('private listening totals, custom schedule receipts and saved filters remain ephemeral',()=>{
  const step=(id:string,v:any)=>finishTool(startTool(newTurnActivity(),id),id,false,v).steps[0];
  const played=step('dj-listening-patterns',{order:'duration',plays:4,recordings:2,listenedSeconds:543,status:'partial'});
  assert.deepEqual(musicStep(played),{kind:'window',order:'duration',plays:4,recordings:2,seconds:543,partial:true});
  const found=step('dj-find-saved-tracks',{tracks:[song(1)],status:'partial'});
  assert.deepEqual(musicStep(found),{kind:'saved',count:1,partial:true});
  const proposed=step('dj-propose-schedule',{status:'handled_on_device'});
  assert(scheduleDrafted(proposed));assert(!scheduleDrafted(step('dj-propose-schedule',{status:'failed'})));
  assert(!scheduleDrafted(JSON.parse(JSON.stringify(proposed))));
  assert(!JSON.stringify([played,found,proposed]).includes('543'));
  assert(!JSON.stringify([played,found,proposed]).includes('private-'));
});

test('calendar windows use local Mondays across year boundaries and do not override explicit day recall',()=>{
  const prior=process.env.TZ;
  try{
    process.env.TZ='Asia/Ho_Chi_Minh';
    const monday=Date.parse('2027-01-03T17:30:00Z');
    const weeks=(week:'last'|'this',at:number)=>listeningPatterns({...scope,week},[],blocked,at);
    const current=weeks('this',monday),past=weeks('last',monday);
    assert.deepEqual([current.start,current.end,past.start,past.end],['2027-01-04','2027-01-04','2026-12-28','2027-01-03']);
    process.env.TZ='America/New_York';
    for(const [at,start,end] of [['2026-03-09T05:00:00Z','2026-03-02','2026-03-08'],['2026-11-02T06:00:00Z','2026-10-26','2026-11-01']]){
      const w=weeks('last',Date.parse(at));
      assert.deepEqual([w.start,w.end],[start,end]);
    }
  }finally{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior;}
  for(const q of ['Tôi đã nghe Nova bao nhiêu phút tuần trước?','How often did I listen to Nova this week compared with last week?']){
    assert.equal(isAiDjDatedRecall(q,now),false);
    assert.equal(recallAiDjListeningDay(q,history,blocked,now).status,'ambiguous');
  }
  for(const q of ['Tôi đã nghe Nova bao nhiêu phút thứ ba tuần trước?', 'What did I hear Tuesday of last week?',
    'What did I hear yesterday or last week?', 'What did I hear last week or on 2026-12-01?','What did I hear on 03/04 or last week?']){
    assert.equal(isAiDjDatedRecall(q,now),true,q);
  }
  assert.equal(recallAiDjListeningDay('Thứ Ba tuần trước',history,blocked,now).dateLabel,'2026-12-08');
  assert(patterns.argsSchema.parse({...scope,week:'this'}).ok);
  for(const bad of [{week:'next'},{week:null},{week:'last',days:5},{week:'this',endDaysAgo:7}])
    assert(!patterns.argsSchema.parse({...scope,...bad}).ok);
});
