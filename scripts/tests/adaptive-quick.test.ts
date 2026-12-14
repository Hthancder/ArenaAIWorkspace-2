import {strict as assert} from 'node:assert';
import test from 'node:test';
import {rankQuick, playbackKind, quickPart, recordingKey} from '../../src/services/home/adaptiveQuick';
import {normalizeHome,DEFAULT_HOME,applyPreset} from '../../src/services/home/homeLayout';
import type {Track,ListeningEvent} from '../../src/types/music';
process.env.TZ='Asia/Ho_Chi_Minh';
const at=(day:number,hour=8)=>new Date(2026,11,day,hour).getTime();
const t=(id:string,patch:Partial<Track>={}):Track=>({id,source:'itunes',title:id,artist:'Artist '+id,artworkUrl:'https://example.invalid/'+id,durationSec:180,...patch});
let seq=0;
const heard=(id:string,d:number,h=8):ListeningEvent=>({id:'e'+seq++,playedAt:at(d,h),track:t(id),listenedSec:40,playbackKind:'full'});
const history=[...[9,10,11,12].map(d=>heard('A',d)),heard('C',10),heard('C',11),...Array.from({length:12},()=>heard('B',12))];
const input={now:at(13),original:['D','E','F'].map(x=>t(x)),liked:[],history,files:[],online:true,blocked:()=>false,enabled:()=>true};
const ids=(r:ReturnType<typeof rankQuick>)=>r.tracks.map(t=>t.id);
const file=(id:string,i=1)=>({track:t(id),local:true,addedAt:at(12,14)+i});
test('C1: one score per distinct day, paused track, hero, no mutation',()=>{
  const before=JSON.stringify(input);
  for(let i=0;i<10;i++)assert.deepEqual(ids(rankQuick(input)).slice(0,3),['A','C','D']);
  assert.deepEqual(ids(rankQuick({...input,current:t('A')})).slice(0,3),['C','B','D']);
  assert.deepEqual(ids(rankQuick({...input,featured:t('A')})).slice(0,3),['C','B','D']);
  assert.equal(JSON.stringify(input),before);
  assert.deepEqual(ids(rankQuick({...input,files:['N1','N2','N3'].map(file)})).slice(0,6),['A','C','D','N3','B','E']);
});
test('C2: unknown, previews, brief plays, future and expired events cannot manufacture a third day',()=>{
  const h=[...Array.from({length:100},(_,i)=>heard('B',11+i%2)),{...heard('A',9),playbackKind:'preview' as const},
    {...heard('C',9),playbackKind:undefined},{...heard('A',8),listenedSec:29.9},heard('A',14),heard('A',13-28),
    {...heard('C',7),track:t('C',{durationSec:30,durationEstimated:true}),listenedSec:16},
    ...['radio','synth'].map(source=>({...heard('A',9),track:t('A',{source:source as Track['source']})}))];
  const result=rankQuick({...input,history:h,files:['N1','N2','N3'].map(file)});
  assert.deepEqual(ids(result),['D','E','F']);assert.equal(result.reason,'original');
  assert.equal(rankQuick({...input,history:[...h,{...heard('A',13-27),track:t('A',{durationSec:30}),listenedSec:15}]}).days,3);
  const stream={url:'x',source:'innertube',diagnostics:[]} as any;
  assert.equal(playbackKind(t('A'),stream),'unknown');
  assert.equal(playbackKind(t('A'),{...stream,isPreview:true}),'preview');
  assert.equal(playbackKind(t('A'),{...stream,isPreview:false}),'full');
  assert.equal(playbackKind(t('A'),{...stream,source:'offline',isOffline:true}),'full');
});
test('C3/C4: offline files first, source revocation, no remote art and no data after clear',()=>{
  const q={...input,online:false,files:[file('C'),file('D')]};
  const result=rankQuick(q);assert.deepEqual(ids(result),['D','C']);
  assert(result.tracks.every(t=>!t.artworkUrl));assert.equal(result.reason,'device');
  assert.deepEqual(ids(rankQuick({...q,files:[file('C')],enabled:()=>false})),[]);
  assert.deepEqual(ids(rankQuick({...q,blocked:t=>t.id==='C'})),['D']);
  assert.equal(rankQuick({...input,history:[]}).reason,'original');
});
test('C5: opt-in only, stable Home order, cover and pins',()=>{
  const layout=normalizeHome({...DEFAULT_HOME,doors:['local','liked'],hidden:['charts'],folded:['albums'],coverStyle:'vinyl'});
  assert(!layout.habits);assert(!normalizeHome({...layout,habits:'true'}).habits);
  const enabled=normalizeHome({...layout,habits:true});
  for(let i=0;i<30;i++)rankQuick({...input,online:i%3===0,now:at(i+1,i%24)});
  assert.deepEqual(normalizeHome({...enabled,habits:false}),layout);
  assert.equal(applyPreset(enabled,'mine').habits,true);
});
test('C6: local half-open slots, DST, same artist, source identity and stable ties',()=>{
  assert.equal(quickPart(at(13,12)-1),1);assert.equal(quickPart(at(13,12)),2);
  const shared=rankQuick({...input,original:['A','B','C'].map(x=>t(x,{artist:'same'})),history:history.map(e=>({...e,track:t(e.track.id,{artist:'same'})}))});
  assert.equal(shared.tracks.length,3);
  const varied=rankQuick({...input,history:history.map(e=>({...e,track:t(e.track.id,{artist:'same'})})),liked:[t('G')]});
  assert.equal(varied.tracks.slice(0,6).filter(t=>t.artist==='same').length,2);
  const duplicate=rankQuick({...input,history:[],original:[t('X'),t('X'),t('X',{source:'bandcamp'})]});
  assert.deepEqual(duplicate.tracks.map(recordingKey),['itunes:X','bandcamp:X']);
  process.env.TZ='America/New_York';
  const ds=['2026-11-01T01:30-04:00','2026-11-01T01:30-05:00','2026-11-02T01:30-05:00'];
  assert.equal(rankQuick({...input,now:Date.parse('2026-11-03T02:00-05:00'),history:ds.map(d=>({...heard('A',11),playedAt:Date.parse(d)}))}).days,2);
  process.env.TZ='Asia/Ho_Chi_Minh';
});
