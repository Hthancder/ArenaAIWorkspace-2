// Signature's portable format has no dependency on storage, the player or the network.
import type {AppFontStyle, HolySicPreferences as Prefs} from '../../constants/preferences';
import type {ArtworkPalette} from '../../constants/theme';
import {luminance, mix} from '../../theme/colorMath';
import {snapshotFor, type ThemePack, type PackPatch} from './appearance';

export const FORMAT_LIMIT = 65536;
export const fonts = ['system','inter','rounded','mono','serif'] as const;
export const choices = {
  scheme:['light','dark','auto'], title:fonts, body:fonts, density:['compact','regular','roomy'],
  radius:['small','medium','large'], glass:['solid','soft','clear'], transition:['still','quick','soft'],
  vibration:['off','subtle','full'],
} as const;
type Options = {[K in keyof typeof choices]?: typeof choices[K][number]};
export type Visual = Options & {scheme: Prefs['themeMode']; background:string; foreground:string; accent:string;
  coverPercent:number; secondary?:string};
export type StyleFile = {format:'holysic-style';version:1;name:string;visual:Visual};
export type Owned = StyleFile & {id:string};
// These two families are not bundled. A portable style keeps the requested
// value even when a device renders the system fallback; never probe local fonts.
export function styleFontFallback(v: Pick<Visual,'title'|'body'>): boolean {
  return [v.title,v.body].some(f=>f==='inter'||f==='rounded');
}
const hex = /^#[\da-f]{6}$/i;
const colors = ['background','foreground','accent','secondary'];
const fail=(code:string):never=>{throw new Error(code)};
function closed(value:unknown, allowed:string[]): Record<string,any> {
  if(!value || typeof value!=='object' || Array.isArray(value))return fail('format');
  if(Object.keys(value).some(k=>!allowed.includes(k)))return fail('field');
  return value;
}
export function graphemes(s:string) {
  const Segmenter=typeof Intl!=='undefined' && (Intl as any).Segmenter;
  if(Segmenter)return Array.from(new Segmenter(undefined,{granularity:'grapheme'}).segment(s),(o:any)=>String(o.segment));
  const items:string[]=[];
  for(const c of s) {
    const last=items.length-1;
    if(last>=0 && (/^[\u0300-\u036f\u1ab0-\u1aff\ufe00-\ufe0f\u200D\u{1F3FB}-\u{1F3FF}]$/u.test(c) || items[last].endsWith('\u200D') ||
      (/^[\u{1f1e6}-\u{1f1ff}]$/u.test(items[last])&&/^[\u{1f1e6}-\u{1f1ff}]$/u.test(c))))items[last]+=c;
    else items.push(c);
  }
  return items;
}
export function styleName(raw:unknown) {
  if(typeof raw!=='string' || /[\u0000-\u001F\u007F-\u009F\uD800-\uDFFF\u202a-\u202e\u2066-\u2069/\\]|(?:https?|data|javascript|file|content|blob):/iu.test(raw))return fail('name');
  const name=raw.trim().normalize('NFC');
  if(!name || graphemes(name).length>48)return fail('name');
  return name;
}
export function uniqueName(raw:string,names:string[]){
  const name=styleName(raw), taken=new Set(names.map(n=>n.normalize('NFC').toLowerCase()));
  if(!taken.has(name.toLowerCase()))return name;
  const parts=graphemes(name);
  for(let n=2;;n++){
    const suffix=' ('+n+')', option=parts.slice(0,48-suffix.length).join('').trimEnd()+suffix;
    if(!taken.has(option.toLowerCase()))return option;
  }
}
export function visualOf(v:unknown):Visual {
  const input=closed(v,[...colors,'coverPercent',...Object.keys(choices)]);
  const out:Record<string,string|number>={};
  for(const k of colors){
    if(k==='secondary' && input[k]===undefined)continue;
    if(typeof input[k]!=='string'||!hex.test(input[k]))return fail('colour');
    out[k]=input[k].toUpperCase();
  }
  const pct=input.coverPercent;
  if(!Number.isInteger(pct)||pct<0||pct>100)return fail('percent');
  out.coverPercent=pct;
  for(const [k,list] of Object.entries(choices)){
    if(k!=='scheme' && input[k]===undefined)continue;
    if(!(list as readonly string[]).includes(input[k]))return fail('value');
    out[k]=input[k];
  }
  return out as Visual;
}
export function portable(name:string, visual:Visual):StyleFile {
  return {format:'holysic-style',version:1,name:styleName(name),visual:visualOf(visual)};
}
export function readStyle(raw:string):StyleFile {
  if(raw.length>FORMAT_LIMIT || new TextEncoder().encode(raw).length>FORMAT_LIMIT)return fail('size');
  // The two levels have disjoint keys. Inspect quoted tokens BEFORE JSON.parse can overwrite a key.
  const token=/"(?:[^"\\]|\\.)*"/g, seen=new Set<string>();
  let hit:RegExpExecArray|null;
  while((hit=token.exec(raw))){
    if(!/^\s*:/.test(raw.slice(token.lastIndex)))continue;
    const key=JSON.parse(hit[0]);
    if(seen.has(key))return fail('duplicate');
    seen.add(key);
  }
  const obj=closed(JSON.parse(raw),['format','version','name','visual']);
  if(obj.format!=='holysic-style')return fail('format');
  if(obj.version!==1)return fail('version');
  return portable(obj.name,obj.visual);
}
export function readVisual(raw?:string):Visual|undefined{
  if(!raw || raw.length>1200)return;
  try{return visualOf(JSON.parse(raw))}catch{return}
}
export const contrast=(a:string,b:string)=>{
  const x=luminance(a)+0.05,y=luminance(b)+0.05;
  return Math.max(x,y)/Math.min(x,y);
};
export const inkFor=(bg:string)=>contrast(bg,'#FFFFFF')>contrast(bg,'#000000')?'#FFFFFF':'#000000';
export function legible(v:Visual){
  return contrast(v.background,v.foreground)>=4.5 && contrast(v.background,v.accent)>=4.5;
}
export function fitInk(color:string,bg:string){
  const target=inkFor(bg);
  for(let i=0;i<=20;i++){
    const ink=mix(color,target,i/20);
    if(contrast(ink,bg)>=4.5)return ink;
  }
  return target;
}
export function signatureColors(v:Visual, light:boolean, cover?:string, accent=v.accent){
  const baseLight=luminance(v.background)>0.179;
  const base=baseLight===light?v.background:mix(v.background,light?'#FFFFFF':'#09090E',.94);
  const color=cover && hex.test(cover)?mix(base,cover,v.coverPercent/100):base;
  // A pale cover must not invert all the system controls on a dark page, or vice versa.
  const bg=base===color?base:light ? luminance(color)<.40?mix(color,'#FFFFFF',.78):color
    :luminance(color)>.11?mix(color,'#000000',.72):color;
  const text=fitInk(v.foreground,bg);
  const primary=fitInk(hex.test(accent)?accent:v.accent,bg);
  return {bg,text,accent:primary,onAccent:inkFor(primary),sub:fitInk(mix(bg,text,.76),bg),
    quiet:fitInk(mix(bg,text,.61),bg),secondary:fitInk(v.secondary??primary,bg)};
}
export function signedPalette(base:ArtworkPalette,v:Visual,light:boolean,cover?:string,accent?:string):ArtworkPalette{
  const c=signatureColors(v,light,cover,accent);
  const container=mix(c.bg,c.accent,.16);
  return {...base,surface:c.bg,accent:c.accent,onAccent:c.onAccent,seed:c.accent,container,
    onContainer:inkFor(container),glow:c.accent+'44',gradient:[mix(c.bg,c.accent,.1),c.bg,c.bg],
    appleMesh:[mix(c.bg,c.accent,.16),mix(c.bg,c.secondary,.14),c.bg,c.bg]};
}

function preset(id:string,name:string,background:string,foreground:string,accent:string,title:AppFontStyle,
  body:AppFontStyle,glass:Visual['glass'],coverPercent=0): Owned {
  return {id,...portable(name,{scheme:id==='ivory'?'light':'dark',background,foreground,accent,title,body,glass,coverPercent,
    density:id==='ivory'?'roomy':id==='titanium'?'compact':'regular',radius:id==='titanium'?'small':'medium'})};
}
export const signatures=[
  preset('obsidian','Obsidian','#0B0C0E','#F4F2EC','#D4C4A5','serif','system','solid'),
  preset('ivory','Ivory','#F4EFE5','#25221E','#78462F','serif','serif','solid'),
  preset('midnight','Midnight Blue','#0B1525','#EFF4FF','#94C6FF','system','system','soft',20),
  preset('bordeaux','Bordeaux','#241218','#FFF1E8','#F5B6A3','serif','inter','soft',15),
  preset('titanium','Titanium','#191C20','#F0F2F4','#B9D8E1','system','system','solid')
];
export function packVisual(pk:ThemePack):Visual {
  const v:Visual={scheme:pk.patch.themeMode,background:pk.bg[1],foreground:pk.light?'#211D25':'#F5F3F6',
    accent:pk.accent,coverPercent:pk.id==='artwork'?100:0,
    title:pk.patch.headingFont==='serif'?'serif':pk.patch.fontStyle,body:pk.patch.fontStyle};
  return {...v,accent:fitInk(v.accent,v.background)};
}

// Only these visual preferences may be applied or restored. No player/playlist/session/permissions.
const fields=['accentColor','themeMode','pureBlack','appBackdrop','appBgColor','appBgColor2','headingFont','fontStyle',
  'signatureVisual','motionFx','haptics','musicColorMode'] as const;
export type StylePatch=Partial<Pick<Prefs,typeof fields[number]>>;
type Undo = {before:StylePatch; after:StylePatch};
export type Book = {version:1;revision:number;items:Owned[];recent:string[];undo?:Undo;frozen?:Record<string,Visual>};
// Appending a new ID is independent of edits made in another tab. A newly
// occupied name, however, has to be shown again before the listener saves.
export function appendStyle(book:Book, item:Owned, reserved:string[]) {
  if(book.items.some(row=>row.id===item.id)||book.frozen?.[item.id])return fail('changed');
  const name=uniqueName(item.name,[...reserved,...book.items.map(row=>row.name)]);
  if(name!==item.name)return {suggestion:name};
  return {next:{...book,items:[item,...book.items]}};
}
const cleanUndo=(u:Undo): Undo=>{
  const before:StylePatch={},after:StylePatch={};
  for(const k of fields){
    const prev=u.before[k],next=u.after[k];
    if (prev===undefined || next===undefined)continue;
    for (const value of [prev,next]){
      if(k==='pureBlack'){if(typeof value!=='boolean')fail('value');continue;}
      if(typeof value!=='string')return fail('value');
      if(k==='signatureVisual'){if(value&&!readVisual(value))fail('value');continue;}
      if(k==='accentColor' || k==='appBgColor' || k==='appBgColor2') {
        if(!/^(?:#[a-fA-F0-9]{6}|[\w-]{0,48})$/.test(value))fail('colour');continue;
      }
      const enums={themeMode:choices.scheme,appBackdrop:['media','artwork','ambient','plain','color','visualizer'],
        headingFont:['body','serif'],fontStyle:fonts,motionFx:['off','low','medium','high'],
        haptics:choices.vibration,musicColorMode:['legacy','blend','theme','custom','art']};
      if(!(enums[k] as readonly string[]).includes(value))fail('value');
    }
    Object.assign(before,{[k]:prev});Object.assign(after,{[k]:next});
  }
  return {before,after};
};
export function readBook(raw:string):Book {
  const empty:Book={version:1,revision:0,items:[],recent:[]};
  if(!raw)return empty;
  const b=JSON.parse(raw);
  if(b?.version!==1||!Array.isArray(b.items)||!Number.isSafeInteger(b.revision)||b.revision<0)return fail('format');
  const ids=new Set<string>();
  const items=b.items.map((s:Owned)=>{
    if(typeof s?.id!=='string'||!/^own-[\w-]+$/.test(s.id)||ids.has(s.id))fail('format');
    if(s.format!=='holysic-style'||s.version!==1)fail('format');
    ids.add(s.id);
    return {id:s.id,...portable(s.name,s.visual)};
  });
  const recent=Array.isArray(b.recent)?b.recent.filter((x:unknown)=>typeof x==='string').slice(0,3):[];
  const frozen:Record<string,Visual>={};
  if(b.frozen!==undefined){
    if(!b.frozen||typeof b.frozen!=='object'||Array.isArray(b.frozen)||Object.keys(b.frozen).length>64)return fail('format');
    for(const key of Object.keys(b.frozen)){
      if(!/^own-[\w-]+$/.test(key)||ids.has(key))return fail('format');
      frozen[key]=visualOf(b.frozen[key]);
    }
  }
  return {version:1,revision:b.revision,items,recent,...(Object.keys(frozen).length?{frozen}:{}),...(b.undo?{undo:cleanUndo(b.undo)}:{})};
}
// A template carries a name. A frozen space reference carries visual
// values only and is never listed or exported as a personal template.
export function linkedStyle(raw:string,id:string):Visual|undefined{
  const factory=signatures.find(s=>s.id===id);
  if(factory)return factory.visual;
  if(!/^own-[\w-]+$/.test(id))return;
  try{
    const book=readBook(raw);
    const v=book.items.find(item=>item.id===id)?.visual??book.frozen?.[id];
    return v&&legible(v)?v:undefined;
  }catch{return}
}
// Publish removal and snapshots in one checked write. No per-space
// update loop, half-migrated IDs or temporary reversion to the base style.
export function removeOwned(book:Book,id:string,links:ReadonlySet<string>):Book {
  const item=book.items.find(s=>s.id===id);
  if(!item)return fail('changed');
  const frozen:Record<string,Visual>={};
  for(const [key,value] of Object.entries(book.frozen??{}))if(links.has(key))frozen[key]=value;
  if(links.has(id)){
    const {transition,vibration,...visual}=item.visual;
    frozen[id]=visualOf(visual);
  }
  return {...book,frozen:Object.keys(frozen).length?frozen:undefined,
    items:book.items.filter(s=>s.id!==id),recent:book.recent.filter(key=>key!==id)};
}
export function signaturePatch(v:Visual, p:Prefs):StylePatch {
  // Only genuinely independent options inherit. Never use a transient preview or a sampled cover.
  const base=readVisual(p.signatureVisual);
  const visual=visualOf({density:base?.density,radius:base?.radius,glass:base?.glass,secondary:base?.secondary,
    title:base?.title, ...visualOf(v)});
  if(!legible(visual))return fail('contrast');
  const patch:StylePatch={themeMode:visual.scheme,accentColor:visual.accent,pureBlack:false,appBackdrop:'plain',
    signatureVisual:JSON.stringify(visual),musicColorMode:'theme'};
  if(v.body)patch.fontStyle=v.body;
  if(v.title)patch.headingFont=v.title==='serif'?'serif':'body';
  if(v.transition)patch.motionFx=({still:'off',quick:'low',soft:'medium'} as const)[v.transition];
  if(v.vibration && p.haptics!=='off')patch.haptics=v.vibration;
  return patch;
}
export function savedStyles(p:Prefs):ThemePack[] {
  try {
    return readBook(p.signatureStyles).items.filter(i=>legible(i.visual)).map(({id,name,visual})=>{
      const patch={...snapshotFor(p),...signaturePatch(visual,p),
        headingFont:visual.title?(visual.title==='serif'?'serif':'body'):p.headingFont,fontStyle:visual.body??p.fontStyle} as PackPatch;
      return {id,vi:name,en:name,noteVi:'Của tôi',noteEn:'My style',bg:[visual.background,visual.background],
        accent:visual.accent,light:visual.scheme==='light',patch};
    });
  } catch {return []}
}
/** A colour callback is valid only for the exact (track, queue entry, URL, style) request that produced it. */
export function sampleFor<T>(sample:{key:object|null;colors:T|null}|undefined,active:object|null):T|null {
  return sample?.key===active ? sample.colors : null;
}
export function isCurrentStyle(p:Prefs,v:Visual){
  if(!legible(v))return false;
  const patch=signaturePatch(v,p);
  return (Object.keys(patch) as (keyof StylePatch)[]).every(k=>p[k]===patch[k]);
}
export function applyStyle(p:Prefs,book:Book,id:string,patch:StylePatch){
  const before:StylePatch={},after:StylePatch={};
  for(const key of fields)if(patch[key]!==undefined && patch[key]!==p[key]){
    Object.assign(before,{[key]:p[key]}); Object.assign(after,{[key]:patch[key]});
  }
  if(!Object.keys(after).length)return;
  return {patch:after,book:{...book,undo:cleanUndo({before,after}),recent:[id,...book.recent.filter(s=>s!==id)].slice(0,3)}};
}
export function undoStyle(p:Prefs,book:Book) {
  if(!book.undo)return;
  const patch:StylePatch={}, skipped:string[]=[];
  const {before,after}=cleanUndo(book.undo);
  for(const key of fields)if(key in before){
    if(p[key]===after[key])Object.assign(patch,{[key]:before[key]});
    else skipped.push(key);
  }
  return {patch, skipped,book:{...book,undo:undefined}};
}
