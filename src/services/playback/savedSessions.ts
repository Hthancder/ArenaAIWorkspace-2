import {validIdentity} from '../local/moveIdentity';
import type {Track} from '../../types/music';
import {withOrigin,entry,origin,packRow,snapshotLook,unpackRow,type Look} from './playerLook';
import type {LoopMode} from './repeatPolicy';

export interface Capture {
  queue: Track[]; index: number; positionSec: number; repeat: LoopMode; shuffle: boolean;
  paused: boolean; stopAfterQueue: boolean; look?: Look;
}
export type Saved = Omit<Capture,'queue'> & {
  id:string; name:string; pinned:boolean; automatic?:true; updated:number; cursor:string;
  queue:ReturnType<typeof packRow>[];
};
export type Shelf={version:1; revision:number; hidden:boolean; autoKeep?:boolean; items:Saved[]};
export const fresh:Shelf={version:1,revision:0,hidden:false,items:[]};
const safeId=(id:unknown):id is string=>typeof id==='string' && id.length>0 && id.length<=1024 &&
  !/(:\/\/|[?&=]|^(?:blob|data|file):|[\x00-\x1f])/.test(id);
const validSource=new Set(['itunes','local','offline','audius','innertube','invidious','zing','bandcamp',
  'monochrome','soundcloud','jiosaavn','deezer','radio']);
export function canSave(t:Track){
  return !!t && validSource.has(t.source) && !t.synthPreset && safeId(t.id) &&
    (t.source!=='local'||(t.id.startsWith('lf:')&&!t.id.slice(3).split('/').includes('..'))) &&
    (t.source!=='radio'||/^radio-[a-f\d-]{36}$/i.test(t.id));
}
// Never persist stream, local, signed artwork URLs or provider-specific extra objects.
function row(t:Track,seen:Set<string>){
  const track:Track={id:t.id,source:t.source,title:t.title,artist:t.artist,artworkUrl:'',
    durationSec:Number.isFinite(t.durationSec)&&t.durationSec>0?t.durationSec:0};
  if(t.source==='local'&&validIdentity(t.localIdentity))track.localIdentity=t.localIdentity;
  if(typeof t.album==='string'&&t.album)track.album=t.album;
  for(const k of ['albumId','artistId','videoId','isrc','mvId'] as const){
    if(safeId(t[k]))track[k]=t[k];
  }
  if(t.durationEstimated)track.durationEstimated=true;
  if(t.exactAppleRecording)track.exactAppleRecording=true;
  if(t.isLive||t.source==='radio')track.isLive=true;
  if(Number.isFinite(t.savedAlbumAt))track.savedAlbumAt=t.savedAlbumAt;
  if(t.explicit)track.explicit=true;
  const o=origin(t);
  const playlist=safeId(o?.playlist)?o.playlist:undefined;
  const key=safeId(o?.key)&&!seen.has(o.key)?o.key:undefined;
  const packed=key?{...track,_playerRow:{key,playlist}}:packRow(entry(track,playlist));
  seen.add(packed._playerRow!.key);
  return packed;
}
// Exclude unsupported rows *before* positioning the window. Source indices
// remain available for review; an occurrence is not a catalogue id.
function windowFor(queue:Track[],index:number){
  const valid:number[]=[];
  let cursor=-1;
  queue.forEach((track,i)=>{
    if(!canSave(track))return;
    if(i===index)cursor=valid.length;
    valid.push(i);
  });
  const first=Math.max(0,Math.min(cursor-50,valid.length-300));
  const positions=valid.slice(first,first+300);
  return {positions,cursor:cursor-first,omitted:queue.length-valid.length,
    outside:valid.length-positions.length,blocked:cursor<0};
}
export function inspect(queue:Track[],index:number){
  const {positions,omitted,outside,blocked}=windowFor(queue,index);
  return {start:positions[0]??0,end:(positions[positions.length-1]??-1)+1,
    omitted,outside,count:positions.length,blocked};
}
export function capture(c:Capture,name:string,old?:Saved):Saved{
  const {positions,cursor:index,blocked}=windowFor(c.queue,c.index);
  if(blocked||!name.trim())throw Error('unavailable');
  const seen=new Set<string>();
  const queue=positions.map(i=>row(c.queue[i],seen));
  const current=queue[index];
  return {id:old?.id??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12),
    name:name.trim().slice(0,64),updated:Date.now(),pinned:old?.pinned??false,
    shuffle:c.shuffle,repeat:c.repeat,paused:c.paused,stopAfterQueue:c.stopAfterQueue,
    look:c.look?snapshotLook(c.look):undefined,queue,index,cursor:current._playerRow!.key,
    positionSec:current.isLive||!Number.isFinite(c.positionSec)?0:Math.max(0,c.positionSec)};
}
export function restored(s:Saved):Track[]{
  return s.queue.map(t=>unpackRow(t));
}
// Resolve only the same station from the listener's current favorites.
export function liveRow(t:Track,favorites:Track[]){
  const match=favorites.find(f=>f.id===t.id&&f.source==='radio'&&f.isLive&&/^https?:\/\//i.test(f.streamUrl??''));
  return match?withOrigin(match,t):undefined;
}
function canonical(value:unknown){
  return JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
export function decodeShelf(raw:string|null):Shelf{
  if(raw===null)return fresh;
  const b:Shelf=JSON.parse(raw);
  const bad=()=>{throw Error('protected')};
  if(!b||Object.keys(b).some(k=>!['version','items','revision','hidden','autoKeep'].includes(k))||
    (b.autoKeep!==undefined&&typeof b.autoKeep!=='boolean')||b.version!==1||!Array.isArray(b.items)||b.items.length>15||!Number.isSafeInteger(b.revision)||
    b.revision<0||typeof b.hidden!=='boolean')bad();
  const count=b.items.filter(s=>s?.automatic===true).length;
  if(count>3||b.items.length-count>12)bad();
  const ids=new Set<string>();
  for(const s of b.items){
    if(!s||(s.automatic!==undefined&&(s.automatic!==true||s.pinned))||!safeId(s.id)||ids.has(s.id)||typeof s.name!=='string'||!s.name.trim()||s.name.length>64||
      !Number.isFinite(s.updated)||!['ONE','OFF','ALL'].includes(s.repeat)||
      ![s.paused,s.shuffle,s.pinned,s.stopAfterQueue].every(v=>typeof v==='boolean')||
      !Number.isFinite(s.positionSec)||s.positionSec<0||!Array.isArray(s.queue)||s.queue.length>300||
      !Number.isInteger(s.index)||!safeId(s.cursor)||s.queue[s.index]?._playerRow?.key!==s.cursor)bad();
    ids.add(s.id);
    const keys=new Set<string>();
    for(const t of s.queue){
      const key=t?._playerRow?.key;
      if(!key||!safeId(key)||keys.has(key)||!canSave(t)||typeof t.title!=='string'||typeof t.artist!=='string'||
        !Number.isFinite(t.durationSec)||t.durationSec<0||t.streamUrl||t.artworkUrl!=='')bad();
      keys.add(key!);
    }
    // Reject unknown fields rather than accidentally re-saving foreign data or credentials.
    const normalized=capture({...s,queue:restored(s)},s.name,s);
    const checked={...normalized,updated:s.updated,...(s.automatic?{automatic:true}:{})};
    if(JSON.stringify(checked)!==JSON.stringify(s)&&canonical(checked)!==canonical(s))bad();
  }
  return b;
}
export function replace(b:Shelf,s:Saved):Shelf{
  const items=[s,...b.items.filter(x=>x.id!==s.id)];
  if(items.filter(x=>!x.automatic).length>12||items.filter(x=>x.automatic).length>3)throw Error('full');
  return {...b,items:items.sort((a,z)=>Number(z.pinned)-Number(a.pinned)||z.updated-a.updated)};
}
// A rotation has one insertion/update and at most one retirement. Stage it
// beside the *untouched* shelf. The playback receipt is the only commit point.
// A crash before that write leaves every old slot intact. No whole-shelf
// rollback is attempted over a newer pin, deletion or edit in another tab.
export type PendingShelf=Shelf & {pendingRotation:{ticket:string;item:Saved;retire?:string}};
export function stageRotation(before:Shelf,next:Shelf,item:Saved,ticket:string):PendingShelf {
  if(!before.autoKeep||!safeId(ticket)||!next.items.includes(item))throw Error('stale');
  const retire=before.items.find(s=>!next.items.some(x=>x.id===s.id))?.id;
  const staged={...before,pendingRotation:{ticket,item,retire}};
  const resolved=resolveRotation(staged,ticket);
  if(canonical(resolved)!==canonical({...next,revision:before.revision+1}))throw Error('stale');
  return staged;
}
export function resolveRotation(value:PendingShelf,receipt?:string):Shelf{
  const {pendingRotation:op,...before}=value;
  decodeShelf(JSON.stringify(before));
  if(!before.autoKeep||!op||!safeId(op.ticket)||!op.item)throw Error('protected');
  const old=before.items.find(s=>s.id===op.item.id);
  const victim=before.items.find(s=>s.id===op.retire);
  if(!old&&!op.item.automatic||old&&(old.automatic!==op.item.automatic||old.pinned!==op.item.pinned)||
    (op.retire!==undefined&&(old||!victim?.automatic||before.items.filter(s=>s.automatic).length!==3)))
    throw Error('protected');
  const after=replace({...before,revision:before.revision+1,items:before.items.filter(s=>s!==victim)},op.item);
  decodeShelf(JSON.stringify(after));
  return receipt===op.ticket?after:before;
}
export function archive(read:()=>Promise<string|null>,write:(value:Shelf)=>Promise<boolean>,
  receipt:()=>Promise<string|undefined>=async()=>undefined){
  let raw:string|null=null, current:Shelf|undefined, busy=false;
  async function load(){
    if(busy)throw Error('busy');
    busy=true;
    try{
      current=undefined;
      raw=await read();
      const parsed=raw&&JSON.parse(raw);
      if(parsed?.pendingRotation){
        const recovered=resolveRotation(parsed,await receipt());
        if(await read()!==raw)throw Error('stale');
        await store(recovered);
      }else current=decodeShelf(raw);
      return current!;
    }finally{busy=false}
  }
  async function checked(b:Shelf){
    if(!current||current!==b||await read()!==raw||current!==b)throw Error('stale');
  }
  async function store(value:Shelf){
    const expected=JSON.stringify(value);
    decodeShelf(expected);
    if(!await write(value)||await read()!==expected)throw Error('disk');
    raw=expected;
    current=value;
    return value;
  }
  async function stage(b:Shelf,next:Shelf,item:Saved){
    if(busy)throw Error('busy');
    const ticket=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    const staged=stageRotation(b,next,item,ticket);
    const expected=JSON.stringify(staged);
    busy=true;
    try{
      await checked(b);
      if(!await write(staged)||await read()!==expected)throw Error('disk');
      raw=expected;
      return {ticket,async settle(committed:boolean){
        try{
          await checked(b);
          return await store(committed?{...next,revision:b.revision+1}:b);
        }finally{busy=false}
      }};
    }catch(e){busy=false;throw e}
  }
  async function update(b:Shelf,next:Shelf){
    if(busy)throw Error('busy');
    busy=true;
    try{
      await checked(b);
      const value={...next,revision:b.revision+1};
      return await store(value);
    }finally{busy=false}
  }
  return {load,update,checked,stage};
}

// Only move the cursor inside an existing snapshot. Edits to a live queue must
// never drop saved rows or attach to a different occurrence of the same track.
export function advanceSaved(b:Shelf,id:string|undefined,c:Capture,remember:boolean):Shelf {
  const s=remember&&id?b.items.find(x=>x.id===id):undefined;
  const t=c.queue[c.index],key=origin(t)?.key;
  if(!s||!key||!Number.isFinite(c.positionSec)||c.positionSec<0)return b;
  const index=s.queue.findIndex(r=>r._playerRow?.key===key&&r.id===t.id&&r.source===t.source);
  if(index<0)return b;
  const positionSec=s.queue[index].isLive?0:c.positionSec;
  if(index===s.index&&s.paused===c.paused&&Math.abs(s.positionSec-positionSec)<0.25)return b;
  return replace(b,{...s,index,cursor:key,positionSec,paused:c.paused,updated:Date.now()});
}

export function keepOutgoing(b:Shelf,c:Capture,id:string|undefined,remember:boolean,destination?:string){
  if(!b.autoKeep||!remember)throw Error('disabled');
  const range=inspect(c.queue,c.index);
  if(range.blocked||range.omitted||c.queue.length>300)throw Error('review');
  const linked=b.items.find(x=>x.id===id);
  if(id&&(!linked||id===destination))throw Error('stale');
  // A manual snapshot with a different queue stays intact. Keep the edited
  // version in the rotating pool rather than silently rewriting that snapshot.
  const same=linked&&linked.queue.length===c.queue.length&&linked.queue.every((r,i)=>
    r._playerRow?.key===origin(c.queue[i])?.key&&r.id===c.queue[i].id&&r.source===c.queue[i].source);
  const owner=linked?.automatic||same?linked:undefined;
  const item=capture(c,owner?.name||c.queue[c.index].title,owner);
  if(!owner||owner.automatic)item.automatic=true;
  const auto=b.items.filter(x=>x.automatic);
  // A switch must keep the destination available for the final identity check.
  const victim=!owner&&auto.length>=3?auto.filter(x=>x.id!==destination).sort((a,b)=>b.updated-a.updated).pop():undefined;
  const next=replace(victim?{...b,items:b.items.filter(x=>x!==victim)}:b,item);
  return {next,item};
}

export function pinSaved(b:Shelf,s:Saved,discard?:Saved){
  if(!b.items.includes(s)||discard&&(!b.items.includes(discard)||discard.automatic||discard===s))throw Error('stale');
  const {automatic,...manual}=s;
  return replace(discard?{...b,items:b.items.filter(x=>x!==discard)}:b,{...manual,pinned:!s.pinned});
}

// A playback checkpoint names its owner explicitly. Matching by song, title,
// position or even an identical playlist would mix up "save a copy" slots.
export function resumeOwner(book:Shelf|undefined,id:unknown,queue:Track[],index:number,cursor?:string){
  if(!book||!safeId(id)||!cursor||!Number.isInteger(index)||origin(queue[index])?.key!==cursor)return;
  const item=book.items.find(s=>s.id===id);
  if(!item||item.queue.length!==queue.length)return;
  if(!queue.every((t,i)=>{
    const row=item.queue[i],o=origin(t);
    return !!o&&o.key===row._playerRow?.key&&o.playlist===row._playerRow?.playlist&&
      t.id===row.id&&t.source===row.source;
  }))return;
  return item.id;
}

// Only accept library tracks. Reuse each occurrence's own playlist and row
// key, and pass through the same allow-list as a manual save.
export function relinkLocal(s:Saved,map:ReadonlyMap<string,Track>,only?:number):Saved{
  let changed=false;
  const queue=s.queue.map((old,index)=>{
    if(old.source!=='local'||(only!==undefined&&only!==index))return old;
    const file=map.get(old.id);
    if(!file)return old;
    // Metadata refresh and stable-ID move must not silently approve a
    // legacy or replaced file. Only the one explicitly selected row may.
    if(only===undefined&&file.id===old.id&&(!old.localIdentity||old.localIdentity!==file.localIdentity))return old;
    if(file.source!=='local'||!canSave(file)||file.isLive||!file.title)throw Error('unavailable');
    changed=true;
    return row(withOrigin(file,unpackRow(old)),new Set<string>());
  });
  return changed?{...s,queue}:s;
}
export function remapShelf(book:Shelf,map:ReadonlyMap<string,Track>){
  const items=book.items.map(s=>relinkLocal(s,map));
  return items.some((s,i)=>s!==book.items[i])?{...book,items}:book;
}
