import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_PREFERENCES} from '../../src/constants/preferences';
import {signatures} from '../../src/services/ui/signature';
import {decide,empty,overlay,type Book} from '../../src/services/spaces/model';
import {exportSpaces,reviewSpaces,spacesLimit} from '../../src/services/spaces/transfer';
const style={...signatures[3],name:'PRIVATE_STYLE',id:'own-PRIVATE_ID',visual:{...signatures[3].visual,
  vibration:'full',transition:'soft'}};
const linked=JSON.stringify({version:1,revision:0,items:[style],recent:[]});
const start:Book={version:1,revision:11,shortcut:true,manual:null,items:[
  {id:'LOCAL_ID',name:'Đêm Hè',symbol:'moon',visual:{signatureId:style.id,playerStyle:'GALLERY',lyricsEffect:'echo'},offerSleep:true,stopAfterQueue:true},
  {id:'morning',name:'Sớm',symbol:'sunny',visual:{tone:'ivory',lyricFamily:'serif'}}
],rules:[
  {id:'LOCAL_RULE',target:'LOCAL_ID',days:[1],start:1320,end:360,all:false,port:'AirPlay',enabled:true},
  {id:'break',target:'morning',days:[1],start:0,end:0,all:true,enabled:true}]};
const raw=exportSpaces(start,linked);
test('G7 transfer strips identities and behaviour; preserves the look without linking a different local template',()=>{
  assert(!/LOCAL_|PRIVATE|vibration|transition|manual|shortcut|offerSleep|stopAfterQueue|enabled/.test(raw));
  const r=reviewSpaces(raw,empty,['echo']);
  assert.equal(r.fallback,true);assert.equal(r.hidden,1);assert.equal(r.ports,1);
  assert.deepEqual(r.book.manual,{id:null});
  assert.equal(r.items[0].visual.lyricsEffect,undefined);
  assert.equal(r.items[0].visual.signatureId,undefined);
  assert.equal(r.items[0].visual.signatureSnapshot?.background,style.visual.background);
  assert.equal(r.rules[0].target,r.items[0].id);assert.equal(r.rules[0].port,'AirPlay');
  assert.equal(r.rules[1].target,r.items[1].id);assert(r.rules.every(x=>!x.enabled));
  const pref={...DEFAULT_PREFERENCES,motionFx:'off' as const,haptics:'off' as const};
  const {prefs}=overlay(pref,r.items[0]);
  assert.equal(JSON.parse(prefs.signatureVisual).background,style.visual.background);
  assert.equal(prefs.haptics,'off');assert.equal(prefs.motionFx,'off');
  assert.equal(decide({...r.book,manual:null},new Date(2026,11,14,22,5),'AirPlay').item,undefined);
  const again=reviewSpaces(exportSpaces(r.book,''),empty,[]);
  assert.deepEqual(again.items[0].visual,r.items[0].visual);
});
test('G7 copy never replaces a local rule, manual override or active appearance, even on name collision',()=>{
  const before=JSON.stringify(start);
  const r=reviewSpaces(raw,start,[]);
  assert.equal(r.items[0].name,'Đêm Hè (2)');
  assert.equal(r.book.revision,11);
  assert.equal(r.book.shortcut,true);
  assert.equal(r.book.rules[0],start.rules[0]);
  assert.equal(decide(r.book,new Date(2026,11,14,22,5),'AirPlay').item,start.items[0]);
  assert.equal(JSON.stringify(start),before);
  const r2=reviewSpaces(raw,{...r.book,manual:{id:'morning'}},[]);
  assert.equal(r2.items[0].name,'Đêm Hè (3)');
  assert.equal(r2.book.manual?.id,'morning');
  const limit=Array.from({length:64},(_,i)=>({...start.items[1],id:String(i)}));
  assert.throws(()=>reviewSpaces(raw,{...empty,items:limit},[]),/capacity/);
});
test('G7 ambiguous or unsupported data never becomes a broader rule or privileged field',()=>{
  for(const mutate of [
    (a:any)=>a.version=2,
    (a:any)=>a.items[0].visual.signatureId='own-rebind',
    (a:any)=>a.items[0].visual.signatureSnapshot.background='#FFF1E8',
    (a:any)=>a.items[0].visual.signatureSnapshot.transition='soft',
    (a:any)=>a.items[0].visual.signatureSnapshot.profileName='leak',
    (a:any)=>a.items[1].name='file:///private/key',
    (a:any)=>a.items[1].visual.lyricFamily='file-custom',
    (a:any)=>a.items[1].visual.hiddenLyricEffects=[],
    (a:any)=>a.items[0].offerSleep=true,
    (a:any)=>a.rules[0].enabled=true,
    (a:any)=>a.rules[0].slot=9,
    (a:any)=>a.rules[0].port='Unsupported',
    (a:any)=>a.rules[0].days=[1,1],
    (a:any)=>a.rules[0].start=1440,
    (a:any)=>a.rules[1].days=['0'],
  ]){
    const f=JSON.parse(raw);mutate(f);
    assert.throws(()=>reviewSpaces(JSON.stringify(f),empty,[]));
  }
  for(const text of ['{',raw.replace('"version":1','"version":2,"version":1'),raw.slice(0,-1),'á'.repeat(spacesLimit/2+1)])
    assert.throws(()=>reviewSpaces(text,empty,[]));
  assert.throws(()=>exportSpaces(start,''),/link/);
});
