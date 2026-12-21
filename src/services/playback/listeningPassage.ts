import type {Track,ResolvedStream} from '../../types/music';
import {validIdentity} from '../local/moveIdentity';
import {isCopy,matchingDownload,type DownloadIndex} from '../download/downloadRecord';

export type Passage = Readonly<{start:number;end:number}>;
export type Edge = keyof Passage;
export const MIN_SECONDS=2;

export function recentPassage(at:number,duration:number):Passage {
  const end=Math.min(Math.max(0,Math.floor(duration)),at<MIN_SECONDS?15:Math.floor(at));
  return {start:Math.max(0,end-15),end};
}
export function moveEdge(range:Passage,edge:Edge,seconds:number,last:number):Passage {
  if(!Number.isFinite(seconds))return range;
  const bounded=Math.max(0,Math.min(Math.floor(last),Math.round(seconds)));
  return edge==='start'?{start:Math.min(bounded,range.end-MIN_SECONDS),end:range.end}:
    {start:range.start,end:Math.max(bounded,range.start+MIN_SECONDS)};
}
export function validPassage(v:unknown,duration:number):v is Passage {
  const p=v as Passage;
  return !!p&&Number.isSafeInteger(p.start)&&Number.isSafeInteger(p.end)&&
    p.start>=0&&p.end<=duration&&p.end-p.start>=MIN_SECONDS;
}
export const samePassage=(a:Passage,b:Passage)=>a.start===b.start&&a.end===b.end;

// Never persist a path, stream URL or lyric. A re-import with the same name
// and a new download of the same song each own a different range collection.
export function passageKey(track:Track,source:ResolvedStream|null,downloads:DownloadIndex) {
  if(track.isLive||!source?.isOffline||source.failed||source.isPreview)return;
  const prefix='@holysic/passages_v1:';
  if(track.source==='local'&&track.id.startsWith('lf:')&&validIdentity(track.localIdentity))
    return prefix+'file:'+track.localIdentity;
  const m=matchingDownload(track,downloads);
  if(!m||m.ambiguousLegacy||m.localUri!==source.url||!isCopy(m.audioCopy))return;
  return prefix+'copy:'+m.audioCopy;
}

export type PassageBook=Readonly<{revision:number;items:readonly Passage[]}>;
export const emptyBook:PassageBook={revision:0,items:[]};
export function readPassages(raw:string|null):PassageBook {
  if(raw===null)return emptyBook;
  const value=JSON.parse(raw);
  if(!Number.isSafeInteger(value?.revision)||value.revision<0||!Array.isArray(value.items)||
    !value.items.every((p:unknown)=>validPassage(p,Number.MAX_SAFE_INTEGER)))throw Error('invalid time marks');
  return {revision:value.revision,items:value.items.map(({start,end}:Passage)=>({start,end}))};
}
export function changePassages(book:PassageBook,range:Passage,add:boolean):PassageBook {
  if(!validPassage(range,Number.MAX_SAFE_INTEGER))throw Error('invalid time mark');
  const has=book.items.some(p=>samePassage(p,range));
  if(has===add)return book;
  return {revision:book.revision+1,items:add?[...book.items,range].sort((a,b)=>a.start-b.start||a.end-b.end):
    book.items.filter(p=>!samePassage(p,range))};
}

// Find a saved range close to the place the listener opened, without
// writing a new order into the listening book or retaining a lyric excerpt.
export function nearbyPassages(book:PassageBook,anchor:number,last:number,limit=2) {
  const position=Number.isFinite(anchor)?Math.max(0,anchor):0;
  const distance=(p:Passage)=>Math.max(0,p.start-position,position-p.end);
  return book.items.filter(p=>validPassage(p,last)).sort((a,b)=>
    distance(a)-distance(b)||(a.end-a.start)-(b.end-b.start)||a.start-b.start).slice(0,limit);
}
