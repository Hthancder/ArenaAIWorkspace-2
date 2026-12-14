import type { RepeatMode } from '../../constants/preferences';
import type { Track } from '../../types/music';
import { sameDownload, type Downloads } from './savedAlbum';
import { entry } from '../playback/playerLook';

export type Review = {
  queue: Track[]; index:number; token:number; repeat: RepeatMode; shuffle:boolean;
  current: Track | null; online:boolean; downloads?:Downloads; revision?:string;
};
export type Destination = 'end'|'next';
export type Change = {
  before: Review; after: Track[]; rows: Track[]; at:number; undo:boolean;
};

export function matches(a:Review,b:Review) {
  return a.queue===b.queue && a.index===b.index && a.token===b.token &&
    a.shuffle===b.shuffle && a.repeat===b.repeat && a.current===b.current &&
    a.online===b.online && a.downloads===b.downloads && a.revision===b.revision;
}
export function activeReview(s:Review) {
  const row=s.queue[s.index];
  return !!row && !!s.current && row.source===s.current.source && row.id===s.current.id;
}
export function albumRows(id:string, tracks:Track[], blocked:(t:Track)=>boolean) {
  return tracks.filter(t=>t.source==='itunes' && !!t.id && t.albumId===id && !t.isLive && !blocked(t));
}
// Selection uses album positions, never song IDs or the order in which the user tapped.
export function plan(before:Review, available:Track[], positions:readonly number[], dest:Destination, manual=false): Change | null {
  if (!activeReview(before) || (!before.online && !before.downloads) || !positions.length || (before.shuffle && dest==='next')) return null;
  const picked = new Set(positions);
  if(picked.size!==positions.length || positions.some(i=>!Number.isInteger(i)||i<0||i>=available.length))return null;
  const choice=manual && before.downloads ? positions.map(i=>available[i]) : available.filter((_,i)=>picked.has(i));
  if(before.downloads && !choice.every(t=>sameDownload(t,before.downloads?.[t.id])))return null;
  const rows=choice.map(t=>entry(t));
  if (rows.length!==positions.length) return null;
  const at=dest==='next' ? before.index+1 : before.queue.length;
  const after=before.queue.slice();
  after.splice(at,0,...rows);
  return {before,after,at,rows,undo:false};
}
export function confirmed(change:Change, live:Review) {
  return matches({...change.before,queue:change.after},live) &&
    (change.undo || change.rows.every((row,i)=>live.queue[change.at+i]===row));
}
export function undoPlan(change:Change, live:Review): Change|null {
  if (change.undo || !confirmed(change,live) || change.at<=live.index) return null;
  const after=live.queue.slice();
  after.splice(change.at,change.rows.length);
  return {before:live,after,at:change.at,rows:change.rows,undo:true};
}
export function claimChange(){
  const claimed=new WeakSet<Change>();
  return (change:Change,live:Review)=>{
    if(claimed.has(change) || !matches(change.before,live)) return false;
    claimed.add(change);
    return true;
  };
}
