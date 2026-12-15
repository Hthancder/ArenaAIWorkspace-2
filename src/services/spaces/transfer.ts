// Local, explicit interchange. Never deserialize an app Book, an active selection,
// device IDs, automation authority, or an arbitrary preferences object from a file.
import {graphemes,linkedStyle,styleFontFallback,styleName} from '../ui/signature';
import {allowed,decode,snapshot,symbols,uid,validRule,type Book,type Rule,type Space,type Visual} from './model';

export const spacesSuffix='.holysic-spaces.json';
export const spacesLimit=128*1024;
const format='holysic-spaces';
type Item=Pick<Space,'name'|'symbol'|'visual'>;
type Schedule=Pick<Rule,'days'|'start'|'end'|'all'|'port'> & {slot:number};
type Archive={format:typeof format;version:1;items:Item[];rules:Schedule[]};
export type Review={items:Space[];rules:Rule[];book:Book;fallback:boolean;ports:number;hidden:number};

function fail(code='format'):never{throw Error(code)}
function fields(data:unknown,keys:string[]){
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(k=>!keys.includes(k)))fail();
}
function size(raw:string){
  if(raw.length>spacesLimit||new TextEncoder().encode(raw).byteLength>spacesLimit)fail('size');
}
function cleanName(raw:unknown){
  const name=styleName(raw);
  if(name.length>32)fail('name');
  return name;
}
function unused(name:string,taken:Set<string>){
  let value=name;
  for(let i=2;taken.has(value.toLowerCase());i++){
    const suffix=' ('+i+')';
    const head=graphemes(name);
    while(head.length&&head.join('').length+suffix.length>32)head.pop();
    value=head.join('').trimEnd()+suffix;
  }
  taken.add(value.toLowerCase());
  return value;
}
export function exportSpaces(book:Book,styles:string){
  decode(JSON.stringify(book));
  if(!book.items.length)fail();
  const items=book.items.map(s=>{
    const {signatureId,...visual}=allowed(s.visual);
    if(signatureId){
      const style=linkedStyle(styles,signatureId);
      if(!style)fail('link');
      visual.signatureSnapshot=snapshot(style);
    }else if(s.visual.signatureSnapshot&&!visual.signatureSnapshot)fail('link');
    return {name:cleanName(s.name),symbol:s.symbol,visual};
  });
  // Slots are local to this file. Retain order and conditions but not enabled state.
  const rules=book.rules.map(({days,start,end,all,port,target})=>({
    slot:book.items.findIndex(s=>s.id===target),days,start,end,all,port,
  }));
  const raw=JSON.stringify({format,version:1,items,rules});
  size(raw);
  return raw;
}
export function reviewSpaces(raw:string,book:Book,hiddenEffects:readonly string[]):Review{
  size(raw);
  const file:Archive=JSON.parse(raw);
  // The writer emits compact UTF-8. Reject duplicate names, extra keys and
  // ambiguous hand-edits before interpreting anything as an app preference.
  if(!file||file.format!==format||file.version!==1||!Array.isArray(file.items)||!file.items.length||
    file.items.length>64||!Array.isArray(file.rules)||file.rules.length>64||
    raw!==JSON.stringify({format,version:1,items:file.items,rules:file.rules}))fail();
  if(book.items.length+file.items.length>64||book.rules.length+file.rules.length>64)fail('capacity');
  const taken=new Set(book.items.map(s=>s.name.normalize('NFC').trim().toLowerCase()));
  let fallback=false,hidden=0;
  const items=file.items.map(row=>{
    fields(row,['name','symbol','visual']);
    if(!symbols.includes(row.symbol))fail();
    fields(row.visual,['homeCover','preferAlbum','tone','signatureSnapshot','playerStyle','quiet','lyricFamily','lyricPoints','lyricsEffect']);
    const visual=allowed(row.visual);
    for(const key of Object.keys(row.visual) as (keyof Visual)[]){
      if(key==='signatureSnapshot'){
        if(!visual.signatureSnapshot||!row.visual.signatureSnapshot)fail();
        fields(row.visual.signatureSnapshot,Object.keys(visual.signatureSnapshot));
        fallback ||= styleFontFallback(visual.signatureSnapshot);
      }else if(visual[key]===undefined||visual[key]!==row.visual[key])fail();
    }
    if(visual.lyricsEffect&&hiddenEffects.includes(visual.lyricsEffect)){delete visual.lyricsEffect;hidden++}
    return {id:uid(),name:unused(cleanName(row.name),taken),symbol:row.symbol,visual};
  });
  const rules=file.rules.map(s=>{
    fields(s,['slot','days','start','end','all','port']);
    if(!Number.isInteger(s.slot)||!items[s.slot])fail();
    const rule={id:uid(),target:items[s.slot].id,days:s.days,start:s.start,end:s.end,all:s.all,port:s.port,enabled:false};
    if(!validRule(rule))fail();
    return rule;
  });
  const next={...book,items:[...book.items,...items],rules:[...book.rules,...rules]};
  decode(JSON.stringify(next)); // limits, minted-ID collisions and references, prior to preview
  return {items,rules,book:next,fallback,ports:rules.filter(r=>r.port).length,hidden};
}
