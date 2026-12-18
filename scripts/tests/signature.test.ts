import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_PREFERENCES as defaults} from '../../src/constants/preferences';
import {THEME_PACKS} from '../../src/services/ui/appearance';
import {appendStyle,applyStyle,contrast,isCurrentStyle,sampleFor,packVisual,portable,readBook,readStyle,readVisual,savedStyles,signatureColors,styleFontFallback,
  signaturePatch,signatures,uniqueName,undoStyle,graphemes,legible} from '../../src/services/ui/signature';
import {beginLook,chooseTaste,tastes,trialValues} from '../../src/services/ui/setupLook';
import {overlay} from '../../src/services/spaces/model';

const text=JSON.stringify({format:'holysic-style',version:1,name:'Mực đêm',
  visual:{scheme:'dark',background:'#0b1525',foreground:'#eff4ff',accent:'#94c6ff',coverPercent:20}});
const style=readStyle(text);
const dk=style.visual;
const p={...defaults,profileName:'HS_PRIVATE_D3',haptics:'off' as const,playerLooks:{
  'song:X':{style:'GALLERY' as const},'list:Q':{style:'IPOD' as const}}};
test('D1: 12 distinct packs. Contrast after composition, two schemes and five covers',()=>{
  const values=[...THEME_PACKS.map(packVisual),...signatures.map(s=>s.visual)];
  assert.equal(values.length,12);
  assert.equal(new Set([...THEME_PACKS,...signatures].map(x=>x.id)).size,12);
  for(const v of values){
    assert(legible(v),v.background);
    for(const cover of [undefined,'#FFFFFF','#000000','#00FF00','#FF00FF'])for(const light of [false,true]){
      const c=signatureColors(v,light,cover);
      for(const ink of [c.text,c.sub,c.quiet,c.accent])assert(contrast(c.bg,ink)>=4.5,JSON.stringify([c,ink]));
      assert(contrast(c.accent,c.onAccent)>=4.5);
    }
  }
  assert.equal(readVisual(signaturePatch(dk,p).signatureVisual)?.background,'#0B1525');
  assert(!legible({...dk,foreground:dk.background}));
});
test('D2: 20 cover changes in reverse order; retired styles and repeated IDs do not reuse stale colours',()=>{
  const keys=Array.from({length:20},(_,i)=>({id:i%3,cover:'common'}));
  let displayed=dk.background;
  for(let n=19;n>=0;n--){
    const value=sampleFor({key:keys[n],colors:String(n)},keys[19]);
    if(value)displayed=value;
    assert.equal(displayed,'19');
    assert.equal(sampleFor({key:keys[n],colors:String(n)},null),null);
  }
});
test('D3: closed payload. Round trip values, not IDs, profile, URLs, permissions or credentials',()=>{
  const a=portable('  Mực đêm  ',dk);
  assert.equal(a.name,'Mực đêm');
  assert.equal(a.visual.accent,'#94C6FF');
  const book={...readBook(''),items:[{...style,id:'own-1'}]};
  const pack=savedStyles({...p,signatureStyles:JSON.stringify(book)})[0];
  assert.equal(pack.id,'own-1');
  const saved=JSON.stringify(portable(pack.vi,readVisual((pack.patch as any).signatureVisual)!));
  assert(!saved.includes('HS_PRIVATE')&&!saved.includes('own-1'));
  assert.deepEqual(readStyle(saved),style);
  for(const s of signatures)assert.deepEqual(readStyle(JSON.stringify(portable(s.name,s.visual))),portable(s.name,s.visual));
});
test('D4: reject duplicates including escaped keys; bounded UTF-8, rejected extras, truncated, schema mismatch',()=>{
  for(const raw of [
    text.replace('"accent"','"accent":"#123456","accent"'),text.replace('"accent"','"acc\\u0065nt":"#123456","accent"'),
    text.replace('"name"','"name":"M","name"'),text.replace('"name"','"profileName":"x","name"'),
    text.replace('"accent"','"apiKey":"x","accent"'),text.replace('"accent"','"__proto__":{},"accent"'),
    text.replace('#0b1525','#0b1525ff'),text.replace('"version":1','"version":2'),text.replace(':20',':"20"'),
    text.replace(':20',':-1'),text.replace(':20',':101'),text.replace(':20',':20.5'),text.replace('"accent"','"body":"https://example.com/x","accent"'),
    text.slice(0,-2),text+' '.repeat(65536),text.replace('Mực đêm','😎'.repeat(20000)),text.replace('Mực đêm','https://host/a'),
  ])assert.throws(()=>readStyle(raw),raw.slice(0,80));
  const name='🎶'.repeat(48),second=uniqueName(name,[name]);
  assert.equal(graphemes(second).length,48);assert(second.endsWith(' (2)'));
  assert.equal(uniqueName(name,[name,second]).slice(-4),' (3)');
});
test('D4: appending only a new visual never erases newer templates, snapshots, or Undo',()=>{
  const book=applyStyle(p,readBook(''),'midnight',signaturePatch(dk,p))!.book;
  const fresh={...book,revision:3,items:[{...style,id:'own-1'}],frozen:{'own-2':dk}};
  const other={...style,id:'own-3'};
  assert.deepEqual(appendStyle(fresh,other,[]),{suggestion:'Mực đêm (2)'});
  assert.deepEqual(appendStyle(fresh,{...other,name:'Ivory'},['Ivory']),{suggestion:'Ivory (2)'});
  assert.throws(()=>appendStyle(fresh,{...other,id:'own-2'},[]),/changed/);
  const item={...other,name:'Bình minh'};
  const appended=appendStyle(fresh,item,[]).next;
  assert.deepEqual(appended,{...fresh,items:[item,...fresh.items]});
  assert.equal(fresh.items.length,1);
  assert.equal(styleFontFallback({title:'inter'}),true);
  assert.equal(styleFontFallback({body:'rounded'}),true);
  assert.equal(styleFontFallback({title:'mono',body:'serif'}),false);
  assert.equal(styleFontFallback({}),false);
});
test('D6: inherited fields, no haptic reactivation, durable targeted undo, active Space wins',()=>{
  const draft={...dk,vibration:'full' as const,body:'serif' as const};
  const patch=signaturePatch(draft,p);
  assert.equal(patch.haptics,undefined);
  assert(!('musicBase' in patch));
  assert(!('playerLooks' in patch));assert.equal(signaturePatch(dk,p).fontStyle,undefined);
  const plan=applyStyle(p,readBook(''),'midnight',patch)!;
  const json=JSON.stringify({...p,...plan.patch,signatureStyles:JSON.stringify(plan.book)});
  const reopened=JSON.parse(json);reopened.fontStyle='mono';
  const undo=undoStyle(reopened,readBook(reopened.signatureStyles))!;
  assert(undo.skipped.includes('fontStyle'));
  const result={...reopened,...undo.patch};
  assert.equal(result.fontStyle,'mono');assert.equal(result.signatureVisual,p.signatureVisual);
  assert.deepEqual(result.playerLooks,p.playerLooks);
  const over=overlay(reopened,{id:'A',name:'A',symbol:'moon',visual:{tone:'rose'}});
  assert.equal(over.prefs.signatureVisual,'');assert(reopened.signatureVisual);
  assert.equal(trialValues(chooseTaste(beginLook(reopened),tastes[1])).signatureVisual,'');
  const vivid={...dk,radius:'large' as const,glass:'clear' as const,density:'roomy' as const,title:'mono' as const};
  const shown={...p,...signaturePatch(vivid,p)};
  assert(isCurrentStyle(shown,vivid));
  assert(!isCurrentStyle({...shown,accentColor:'#DE3421'},vivid));
  assert.equal(readVisual(signaturePatch(dk,shown).signatureVisual)?.radius,'large');
  assert.equal(readVisual(signaturePatch(dk,shown).signatureVisual)?.title,'mono');
  assert.throws(()=>readBook('{"version":2}'));
});
