import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_PREFERENCES as base} from '../../src/constants/preferences';
import {resolveLook} from '../../src/services/playback/playerLook';
import {lyricType} from '../../src/services/lyrics/lyricStyle';
import {makeGate} from '../../src/services/spaces/gate';
import {engine,type Result} from '../../src/services/spaces/engine';
import {decide,empty,conflicts,group,decode,nextBoundary,overlay,remove,parseClock,validRule,ports,matches,
  type Book,type Port,type Rule,type Space} from '../../src/services/spaces/model';
const BT='BluetoothA2DPOutput';
const evening:Space={id:'night',symbol:'moon',name:'Đêm',visual:{playerStyle:'CINEMATIC',tone:'oled',lyricFamily:'mono',quiet:true}};
const focus:Space={id:'focus',symbol:'book',name:'Tập trung',visual:{playerStyle:'TYPOGRAPHY'}};
const l1:Rule={id:'1',days:[5],target:evening.id,all:false,start:1320,end:360,enabled:true,port:BT};
const l2:Rule={id:'2',days:[0,1,2,3,4,5,6],target:focus.id,all:false,start:1200,end:1380,enabled:true};
const b:Book={...empty,manual:null,items:[evening,focus],rules:[l1,l2]};
const at=(h:number,m=0,d=11)=>new Date(2026,11,d,h,m);
test('G1/G4 no space preserves identity; local choices outrank defaults independently',()=>{
 const song={id:'x',albumId:'z',source:'itunes' as const,artist:'A',title:'B',durationSec:100,artworkUrl:''};
 const p={...base,playerStyle:'GALLERY' as const,playerLooks:{'list:p':{style:'TURNTABLE' as const},'album:itunes:z':{style:'POSTER' as const}},
   songLyricTypes:{'song:x':{family:'serif' as const,size:31}}};
 const copy=JSON.stringify(p);
 assert.equal(overlay(p).prefs,p);
 const {prefs,source}=overlay(p,evening);
 assert.equal(source('playerStyle'),'night');
 assert.equal(source('autoPlaySimilar'),'global');
 assert.equal(resolveLook(prefs,song,'p').style,'TURNTABLE');
 assert.equal(resolveLook(prefs,song).style,'POSTER');
 assert.equal(resolveLook(prefs).style,'CINEMATIC');
 assert.equal(resolveLook(prefs,song,'p',{style:'TYPOGRAPHY'}).style,'TYPOGRAPHY');
 assert.equal(lyricType(prefs,'x').family,'serif');
 assert.equal(lyricType(prefs).family,'mono');
 assert.equal(JSON.stringify(p),copy);
});
test('G2 Fri crossing Sat midnight, priority, unknown route, simulation is pure',()=>{
 const before=JSON.stringify(b);
 for(const [d,p,want] of [[at(21,59),BT,l2],[at(22),BT,l1],[at(22,1),undefined,l2],
    [at(5,59,12),BT,l1],[at(6,0,12),BT,undefined],[at(22,1,12),BT,l2]] as const)
   assert.equal(decide(b,d,p).rule,want);
 assert.equal(decide({...b,rules:[l2,l1]},at(22),BT).rule,l2);
 assert.deepEqual(matches(b.rules,5,1320,BT),[l1,l2]);
 assert.equal(JSON.stringify(b),before);
 assert.equal(nextBoundary(b,at(21,59)),+at(22));
 assert.equal(nextBoundary(b,at(23)),+at(6,0,12));
});
test('G2 manual incl default prevails until exact absolute expiry',()=>{
 const m={...b,manual:{id:null,until:+at(22,30)}};
 assert.equal(decide(m,at(22,29),BT).item,undefined);
 assert.equal(nextBoundary(m,at(21)),+at(22,30));
 assert.equal(decide(m,at(22,30),BT).item,evening);
 assert.equal(nextBoundary({...b,manual:{id:null}},at(21)),undefined);
 assert.equal(decide({...b,manual:{id:'focus'}},at(23),BT).item,focus);
});
test('G2 clock validity and complete shadow from union, including week wrap',()=>{
 assert.equal(parseClock('24:00'),-1);
 assert.equal(parseClock('1:60'),-1);
 assert.equal(parseClock('1:01'),61);
 assert.equal(validRule({...l1,start:l1.end}),false);
 assert.equal(validRule({...l1,start:l1.end,all:true}),true);
 assert.deepEqual(conflicts(b.rules),['','overlap']);
 assert.deepEqual(conflicts([{...l2,end:1300},{...l2,start:1300},l2]),['','','shadowed']);
 assert.deepEqual(conflicts([{...l1,days:[6]},{...l1,days:[0],start:0,end:350}]),['','shadowed']);
 assert.deepEqual(conflicts([...ports.map(port=>({...l2,port})),l2]).at(-1),'overlap');
});
test('G2 DST gap and repeated hour use the actual clock',()=>{
 const prev=process.env.TZ;
 try{
   process.env.TZ='America/New_York';
   const spring={...b,rules:[{...l2,start:150,end:240}]};
   const d=new Date('2026-03-08T01:59:00-05:00');
   const jump=new Date('2026-03-08T03:00:00-04:00');
   assert.equal(nextBoundary(spring,d),+jump);
   assert.equal(decide(spring,jump).rule?.id,l2.id);
   const fall={...b,rules:[{...l2,start:90,end:120}]};
   assert.equal(nextBoundary(fall,new Date('2026-11-01T01:59:00-04:00')),Date.parse('2026-11-01T01:00:00-05:00'));
   assert.equal(nextBoundary(fall,new Date('2026-11-01T01:01:00-05:00')),Date.parse('2026-11-01T01:30:00-05:00'));
 }finally{if(prev)process.env.TZ=prev;else delete process.env.TZ}
});
test('G3 only raw port types, never names or mixed routes',()=>{
 for(const type of ports)assert.equal(group(true,[{type},{type}]),type);
 assert.equal(group(false,[{type:'Speaker'}]),undefined);
 assert.equal(group(true,[{type:BT},{type:'Headphones'}]),undefined);
 assert.equal(group(true,[]),undefined);
 assert.equal(group(true,[{type:'Bluetooth'}]),undefined);
});
function fixture(date:Date,port?:Port){
 let now=date;
 const results:Result[]=[];
 const gate=makeGate(()=>driver.refresh());
 const driver=engine(()=>now,v=>results.push(v),gate);
 driver.foreground(true,port);
 driver.load(b);
 return {driver,results,gate,set:(d:Date)=>{now=d}};
}
test('G3 route flaps, unchanged volume, one stable route',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {driver,results}=fixture(at(22));
 driver.route(BT);
 t.mock.timers.tick(1500);
 driver.route(undefined);
 assert.equal(results.some(v=>v.item===evening),false);
 driver.route(BT);
 t.mock.timers.tick(1500);
 driver.route(BT);
 t.mock.timers.tick(600);
 assert.equal(results.filter(v=>v.item===evening).length,1);
 driver.foreground(false);
});
test('G5 nested locks re-evaluate after both releases; manual cancels pending',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {driver,results,gate,set}=fixture(at(21));
 const endA=gate.hold(),endB=gate.hold();
 set(at(22));driver.route(BT);t.mock.timers.tick(2100);endA();endA();
 assert.equal(results.length,1);
 set(at(7,0,12));endB();
 assert.equal(results.length,2);
 assert.equal(results.at(-1)?.item,undefined);
 const endC=gate.hold();
 gate.request();
 driver.load({...b,manual:{id:focus.id}},true);endC();
 assert.equal(results.length,3);
 assert.equal(results.at(-1)?.item,focus);
 driver.foreground(false);
});
test('G6 resume across multiple boundaries does not replay them',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {driver,set,results}=fixture(at(21));
 driver.foreground(false);
 set(at(7,0,12));t.mock.timers.tick(36000000);
 assert.equal(results.length,1);
 driver.foreground(true,BT);t.mock.timers.tick(2100);
 assert.equal(results.length,2);
 assert.equal(results[1].item,undefined);
 driver.foreground(false);
});
test('G7 corrupt and future configs protected; hidden, retired and nonvisual fields never leak',()=>{
 assert.throws(()=>decode('{'));
 assert.throws(()=>decode(JSON.stringify({...b,version:2})));
 assert.throws(()=>decode(JSON.stringify({...b,items:[]})));
 assert.throws(()=>decode(JSON.stringify({...b,rules:[{...l1,port:'fake'}]})));
 assert.deepEqual(decode(JSON.stringify(b)),b);
 assert.deepEqual(remove({...b,manual:{id:evening.id}},evening.id),{...b,items:[focus],rules:[l2],manual:{id:null}});
 for(const lyricsEffect of ['glass','glow','rain','depth','focus']){
   const s=JSON.parse(JSON.stringify({...evening,visual:{lyricsEffect,lyricFamily:'file-missing',volume:1,aiDj:true,autoPlaySimilar:false}}));
   const p={...base,hiddenLyricEffects:['glass' as const]};
   assert.equal(overlay(p,s).prefs,p);
 }
});

import {saverPatch} from '../../src/services/perf/catalog';
import {queuePolicy} from '../../src/services/spaces/model';
test('G4 strong saver wins last; leaving saver restores the selected space',()=>{
 const day:Space={...focus,visual:{tone:'ivory',playerStyle:'GALLERY'}};
 const p={...base,motionFx:'high' as const};
 const normal=overlay(p,day).prefs;
 const low={...normal,...saverPatch('strong')};
 assert.equal(low.motionFx,'off');
 assert.equal(low.playerStyle,'GALLERY');
 assert.equal(overlay(p,day).prefs.motionFx,'high');
 assert.equal(overlay(p,evening).prefs.motionFx,'off');
 assert.equal(overlay(p).prefs,p);
});
test('G1 only explicit queue stop can inhibit autoplay, and never updates preferences',()=>{
 const stop:Space={...focus,stopAfterQueue:true};
 const captured=queuePolicy(stop);
 assert.equal(captured,true);
 assert.equal(queuePolicy(evening),false);
 assert.equal(queuePolicy(),false);
 assert.equal(overlay(base,stop).prefs.autoPlaySimilar,base.autoPlaySimilar);
 assert.equal(captured,true);
});
test('G3/G5 loss of output while editing uses final unknown port, never the stale winner',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {driver,results,gate}=fixture(at(22));
 const release=gate.hold();
 driver.route(BT);t.mock.timers.tick(2001);
 driver.route(undefined);release();
 assert.equal(results.length,1);
 t.mock.timers.tick(2001);
 assert.equal(results.at(-1)?.item,focus);
 assert.equal(results.some(v=>v.item===evening),false);
 driver.foreground(false);
});
test('G2 timer expires once, even when crossing a rule start',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {driver,results,set}=fixture(at(21,50));
 driver.load({...b,manual:{id:null,until:+at(22,30)}},true);
 set(at(22,30));
 t.mock.timers.tick(40*60000+20);
 assert.equal(results.length,3);
 assert.equal(results.at(-1)?.item,focus);
 driver.foreground(false);
});

test('G7 a broken clock falls back to Default; epoch zero is an expired selection, not a permanent one',()=>{
 const invalid=new Date(NaN), pinned={...b,manual:{id:evening.id}};
 for(const book of [b,pinned]){
   assert.equal(decide(book,invalid,BT).item,undefined);
   assert.equal(nextBoundary(book,invalid),undefined);
 }
 const expired={...b,manual:{id:evening.id,until:0}};
 assert.equal(decide(expired,at(21)).rule,l2);
 assert.equal(nextBoundary(expired,at(21)),at(22).getTime());
});

import {linkedStyle,signatures,readBook,removeOwned,type Book as StyleBook} from '../../src/services/ui/signature';
test('D3/G1 links follow style ids but never elevate haptics or motion; G7 deletion keeps only visual snapshots',()=>{
  const style={...signatures[2],id:'own-night',name:'Hồ thu',visual:{...signatures[2].visual,
    vibration:'full' as const, transition:'soft' as const}};
  const book:StyleBook={version:1,revision:1,items:[style],recent:[style.id]};
  const night:Space={...evening,visual:{signatureId:style.id,playerStyle:'POSTER'}};
  const prefs={...base,motionFx:'off' as const,haptics:'off' as const,signatureStyles:JSON.stringify(book)};
  const result=overlay(prefs,night);
  assert.equal(result.source('signatureVisual'),night.id);
  assert.equal(result.source('haptics'),'global');
  assert.equal(result.prefs.haptics,'off');assert.equal(result.prefs.motionFx,'off');
  assert.equal(result.prefs.playerStyle,'POSTER');
  const v=JSON.parse(result.prefs.signatureVisual);
  assert.equal(v.background,'#0B1525');
  assert.equal(v.vibration,undefined);assert.equal(v.transition,undefined);
  const next={...style,name:'Sớm',visual:{...style.visual,background:'#071321'}};
  assert.equal(linkedStyle(JSON.stringify({...book,items:[next]}),style.id)?.background,'#071321');
  assert.equal(overlay(prefs).prefs,prefs);
  const removed=removeOwned(book,style.id,new Set([style.id]));
  const raw=JSON.stringify(removed);
  assert(!raw.includes('Hồ thu'));assert(!raw.includes('vibration'));
  const restored=readBook(raw);
  assert.equal(restored.items.length,0);assert.equal(restored.recent.length,0);
  assert.equal(overlay({...prefs,signatureStyles:raw},night).prefs.signatureVisual,result.prefs.signatureVisual);
  const other={...style,id:'own-next'};
  assert.equal(removeOwned({...restored,items:[other]},other.id,new Set()).frozen,undefined);
  assert.equal(book.items[0].name,'Hồ thu');
  for(const raw of ['','{}','broken',JSON.stringify({...book,items:[{...style,visual:{...style.visual,volume:1}}]})]){
    const current=overlay({...prefs,signatureStyles:raw},night);
    assert.equal(current.source('signatureVisual'),'global');
    assert.equal(current.prefs.playerStyle,'POSTER');
  }
  assert.equal(linkedStyle('broken','midnight')?.background,'#0B1525');
});
