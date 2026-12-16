// This is not a playback checkpoint and never carries ownership or automation.
import type {Playlist} from '../../types/music';

import {decodeShelf,fresh,replace,type Saved,type Shelf} from './savedSessions';

export const sessionSuffix='.holysic-sessions.json';
export const sessionLimit=8*1024*1024;
const format='holysic-sessions';
const opaque=(value:string)=>/^[\w.:-]{1,160}$/.test(value)&&!/^(?:file|blob|data|lf):/i.test(value);
const cleanLabel=(value:string)=>value.length<=4096&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|:\/\/|^(?:data:|file:|blob:|[a-z]:\\|\/)|[?&](?:token|key|sig)=/i.test(value);

function check(item:Saved){
  if(!opaque(item.id)||!cleanLabel(item.name))throw Error('invalid');
  for(const row of item.queue){
    if(!cleanLabel(row.title)||!cleanLabel(row.artist)||(row.album&&!cleanLabel(row.album))||
       row.localIdentity||row.savedAlbumAt!==undefined||row.source==='offline'||
       !row._playerRow||!opaque(row._playerRow.key)||
       (row._playerRow.playlist&&!opaque(row._playerRow.playlist)))throw Error('invalid');
    if(row.source==='local'){
      if(!/^lf:portable-[0-9]{1,5}$/.test(row.id)||row._playerRow.playlist||
          row.albumId||row.artistId||row.videoId||row.mvId||row.isrc)throw Error('invalid');
    }else if(!opaque(row.id))throw Error('invalid');
    for(const key of ['albumId','artistId','videoId','isrc','mvId'] as const)
      if(row[key]&&!opaque(row[key]))throw Error('invalid');
  }
  // Reuse the closed allow-list and cursor/row checks, not the v71 raw reader.
  decodeShelf(JSON.stringify({...fresh,items:[item]}));
}
function detached(s:Saved){
  const aliases=new Map<string,string>();
  const queue=s.queue.map(r=>{
    if(r.source!=='local'&&r.source!=='offline'&&r.savedAlbumAt===undefined)return r;
    const key=r.source+':'+r.id;
    if(!aliases.has(key))aliases.set(key,'lf:portable-'+aliases.size);
    // Even the relative name, metadata IDs and the generation of a local
    // file stay behind. Restoring always requires Locate, never name matching.
    return {id:aliases.get(key)!,source:'local' as const,title:r.title,artist:r.artist,artworkUrl:'',
      durationSec:r.durationSec,...(r.durationEstimated?{durationEstimated:true}:{}),
      ...(r.album?{album:r.album}:{}),_playerRow:{key:r._playerRow!.key}};
  });
  const result={...s,queue};
  check(result);
  return result;
}

export function exportSessions(items:Saved[]) {
  if(!items.length||items.length>15)throw Error('invalid');
  const payload=JSON.stringify({format,version:1,items:items.map(detached)});
  if(new TextEncoder().encode(payload).byteLength>sessionLimit)throw Error('size');
  return payload;
}
export function parseSessions(text:string):Saved[]{
  if(text.length>sessionLimit||new TextEncoder().encode(text).byteLength>sessionLimit)throw Error('size');
  const parsed=JSON.parse(text);
  if(parsed?.format!==format||parsed.version!==1||!Array.isArray(parsed.items)||!parsed.items.length||
    parsed.items.length>15)throw Error('invalid');
  // Our writer emits compact canonical JSON. Refuse unknown outer fields,
  // duplicate keys or hand-edited ambiguous data instead of guessing.
  if(text!==JSON.stringify({format,version:1,items:parsed.items}))throw Error('invalid');
  const ids=new Set<string>();
  for(const item of parsed.items as Saved[]){
    if(ids.has(item.id))throw Error('invalid');
    ids.add(item.id);
    check(item);
  }
  return parsed.items;
}
export const roomForSessions=(book:Shelf)=>12-book.items.filter(s=>!s.automatic).length;

// Pure merge. A conflicting selection creates a copy, never a replacement.
// A restored automatic slot becomes a manual one: autoKeep is a device choice.
export function addSessions(book:Shelf,selected:Saved[],playlists:readonly Playlist[]):Shelf {
  if(!selected.length||selected.length>roomForSessions(book))throw Error('full');
  let next=book;
  const copyName=(name:string)=>{
    for(let i=2;;i++){
      const suffix=' ('+i+')';
      const head=name.slice(0,64-suffix.length).replace(/[\ud800-\udbff]$/,'').trimEnd();
      const candidate=head+suffix;
      if(!next.items.some(x=>x.name===candidate))return candidate;
    }
  };
  const groups=new Map(playlists.map(p=>[p.id,new Set(p.tracks.map(t=>t.source+'\0'+t.id))]));
  for(const s of selected){
    check(s);
    const {automatic,...manual}=s;
    const duplicate=next.items.some(item=>item.id===s.id);
    const queue=s.queue.map(r=>{
      const {key,playlist}=r._playerRow!;
      // A same-named playlist, or one no longer containing this recording,
      // is not sufficient provenance for a restored visual override.
      const keep=playlist&&groups.get(playlist)?.has(r.source+'\0'+r.id);
      return {...r,_playerRow:{key,...(keep?{playlist}:{})}};
    });
    // The playback checkpoint accepts the same two-part opaque slot id
    // used by capture(). Do not mint a file-generation token as a slot id.
    const id=duplicate||!/^([a-z0-9]+)-([a-z0-9]{1,10})$/.test(manual.id)?
      Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12):manual.id;
    if(next.items.some(item=>item.id===id))throw Error('stale');
    const restored={...manual,queue,id,
      name:duplicate?copyName(s.name):s.name};
    next=replace(next,restored);
  }
  return next;
}
