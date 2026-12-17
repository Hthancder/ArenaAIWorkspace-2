import type {Track} from '../../types/music';
import type {PlayerStyle,HolySicPreferences} from '../../constants/preferences';
import {PLAYER_STYLE_META} from '../../constants/preferences';
// A missing value inherits the next scope. 'off' is a deliberate override;
// 'auto' follows the current layout even when a parent chose a specific effect.
export const vocalTails = ['reprise','line','curtain','off'] as const;
export const coverEnds = ['auto','fade','iris','ripple','off'] as const;
export type VocalTail = typeof vocalTails[number];
export type CoverEnd = typeof coverEnds[number];

export const seekPreviews=['lyrics','clock','off'] as const;
export type SeekPreview=typeof seekPreviews[number];
export type Look={seekPreview?:SeekPreview;style?:PlayerStyle; paper?:'paper'|'noir'|'album'; text?:'editorial'|'poetry'|'stage'; tone?:'album'|'warm'|'cool';motion?:boolean;ending?:boolean;vocalTail?:VocalTail;coverEnd?:CoverEnd};
const row=Symbol('playback row');
type Origin={key:string; playlist?:string};
type Entry=Track & {[row]?:Origin};
let serial=0;
export function entry(t:Track,playlist?:string):Entry {
  return {...t,[row]:{key:Date.now().toString(36)+'-'+(++serial).toString(36),playlist}};
}
export function origin(t?:Entry){return t?.[row];}
export function withOrigin(t:Track,from:Entry):Entry{return {...t,[row]:origin(from)};}
export function packRow(t:Entry){return {...t,_playerRow:origin(t)};}
export function unpackRow(t:Track & {_playerRow?:Origin}):Entry{
  const {_playerRow:r,...clean}=t;
  return r && typeof r.key==='string' && (!r.playlist||typeof r.playlist==='string') ?
    {...clean,[row]:r}:entry(clean);
}
export function albumKey(t?:Track|null){
  return t?.albumId ? 'album:'+t.source+':'+t.albumId : '';
}
export function resolveLook(p:Pick<HolySicPreferences,'playerStyle'|'playerLooks'>,t?:Track|null,playlist?:string,session?:Look){
  const keys=[t?'song:'+t.id:'',playlist?'list:'+playlist:'',albumKey(t),'global'].filter(Boolean);
  const layers=[session,...keys.map(k=>p.playerLooks?.[k])];
  const source=(key:keyof Look)=>{
    const i=layers.findIndex(l=>key==='motion'||key==='ending'?typeof l?.[key]==='boolean':l?.[key]!==undefined);
    return i<0?'global':i===0?'session':keys[i-1];
  };
  const tone=layers.find(l=>l?.tone==='warm'||l?.tone==='cool'||l?.tone==='album')?.tone??'album';
  const motion=layers.find(l=>typeof l?.motion==='boolean')?.motion??true;
  const at=layers.findIndex(l=>l?.style && PLAYER_STYLE_META.some(m=>m.id===l.style));
  const paper=layers.find(l=>l?.paper)?.paper??'paper';
  const text=layers.find(l=>l?.text)?.text??'editorial';
  const ending=layers.find(l=>typeof l?.ending==='boolean')?.ending??true;
  // Preserve the v75/v76 master independently. In particular, muting either phase
  // must not erase its sibling, and a legacy disabled scope must never turn on.
  const vocalAt=layers.findIndex(l=>l?.vocalTail && vocalTails.includes(l.vocalTail));
  const coverAt=layers.findIndex(l=>l?.coverEnd && coverEnds.includes(l.coverEnd));
  const seekAt=layers.findIndex(l=>l?.seekPreview&&seekPreviews.includes(l.seekPreview));
  const seekPreview:SeekPreview=seekAt<0?'lyrics':layers[seekAt]!.seekPreview!;
  const owner=(i:number)=>i<0?'global':i===0?'session':keys[i-1];
  const vocalTail:VocalTail=vocalAt<0?'reprise':layers[vocalAt]!.vocalTail!;
  const coverEnd:CoverEnd=coverAt<0?'auto':layers[coverAt]!.coverEnd!;
  return {tone,motion,ending,vocalTail,coverEnd,seekPreview,sources:{seekPreview:owner(seekAt),vocalTail:owner(vocalAt),coverEnd:owner(coverAt),ending:source("ending"),style:source("style"),text:source("text"),paper:source("paper"),tone:source("tone"),motion:source("motion")},style:at<0?p.playerStyle:layers[at]!.style!,paper,text,source:at<0?'global':at===0?'session':keys[at-1]};
}
export function moveLooks(looks:Record<string,Look>,map:Record<string,Track>){
  const moved={...looks};
  for(const [id,t] of Object.entries(map)){
    const a='song:'+id,b='song:'+t.id;
    if(a!==b && looks[a] && !looks[b]){moved[b]=looks[a];delete moved[a];}
  }
  return moved;
}

export const lookFields=['style','paper','text','tone','motion','ending','vocalTail','coverEnd','seekPreview'] as const;

export type LookField=typeof lookFields[number];
type ResolvedLook=ReturnType<typeof resolveLook>;

/** Preview of one scope is not the appearance actually inherited by this
 * recording. A field's own source matters, not the source of its layout. */
export function lookFieldOverride(field:LookField, planned:ResolvedLook, playing:ResolvedLook,
    priority:(scope:string)=>boolean):{scope:string;field:LookField}|undefined {
  if(field==='vocalTail'||field==='coverEnd'||field==='ending'){
    if(planned.motion&&!playing.motion&&priority(playing.sources.motion)){
      return {scope:playing.sources.motion,field:'motion'};
    }
    if(field!=='ending'&&planned.ending&&!playing.ending&&priority(playing.sources.ending)){
      return {scope:playing.sources.ending,field:'ending'};
    }
  }
  const scope=playing.sources[field];
  return planned[field]!==playing[field]&&priority(scope)?{scope,field}:undefined;
}

export function snapshotLook(v:Look):Look {
  const result:Look={};
  if (PLAYER_STYLE_META.some(m=>m.id===v.style)) result.style=v.style;
  if (v.paper && ['paper','noir','album'].includes(v.paper)) result.paper=v.paper;
  if (v.text && ['editorial','poetry','stage'].includes(v.text)) result.text=v.text;
  if (v.tone && ['album','warm','cool'].includes(v.tone)) result.tone=v.tone;
  if (typeof v.motion==='boolean') result.motion=v.motion;
  if (typeof v.ending==='boolean') result.ending=v.ending;
  if (v.vocalTail && vocalTails.includes(v.vocalTail)) result.vocalTail=v.vocalTail;
  if (v.coverEnd && coverEnds.includes(v.coverEnd)) result.coverEnd=v.coverEnd;
  if(v.seekPreview&&seekPreviews.includes(v.seekPreview))result.seekPreview=v.seekPreview;
  return result;
}
export function albumRows(t:Track,tracks:Track[]){
  const id=albumKey(t);
  if(!id)return [];
  return [...new Map(tracks.filter(r=>albumKey(r)===id).map(r=>[r.id,r])).values()];
}
