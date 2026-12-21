// Pure local preview editor. Slot identity is separate from track identity: two equal rows are
// independent occurrences. A replacement keeps its slot, but gets a new edit token (ABA-safe).
import type { Track } from '../../types/music';
export interface PreviewSlot {readonly key:string;readonly edit:number;readonly track:Track}
export interface PreviewBoard {readonly owner:string;readonly slots:readonly PreviewSlot[];readonly nextEdit:number}
export interface PreviewInverse {readonly owner:string;readonly key:string;readonly edit:number;readonly previous:Track;readonly replacement:Track}
export const startPreview=(owner:string,tracks:readonly Track[]):PreviewBoard=>({owner,nextEdit:1,
  slots:tracks.map((track,i)=>({key:owner+':'+i,edit:0,track}))});
export function swapPreview(board:PreviewBoard, key:string, expected:PreviewSlot, alternate:Track,
  verified:readonly Track[], eligible:(t:Track)=>boolean){
  const i=board.slots.findIndex(s=>s.key===key);
  const at=board.slots[i];
  if(!at || at!==expected || !verified.includes(alternate) || at.track.id===alternate.id ||
    !eligible(at.track) || !eligible(alternate))return;
  const id=board.nextEdit;
  return {board:{...board,nextEdit:id+1,slots:board.slots.map((s,j)=>j===i?{...s,edit:id,track:alternate}:s)},
    inverse:{owner:board.owner,key,edit:id,previous:at.track,replacement:alternate} satisfies PreviewInverse};
}
export function undoPreview(board:PreviewBoard,inverse:PreviewInverse,eligible:(t:Track)=>boolean):PreviewBoard|undefined {
  const same=board.slots.filter(s=>s.key===inverse.key);
  if(board.owner!==inverse.owner||same.length!==1||same[0].edit!==inverse.edit||same[0].track!==inverse.replacement||
     !eligible(inverse.previous)||!eligible(inverse.replacement))return;
  return {...board,nextEdit:board.nextEdit+1,slots:board.slots.map(s=>s===same[0]?{...s,edit:board.nextEdit,track:inverse.previous}:s)};
}
/** Bound alternates to real catalogue objects. Never guess replacement IDs from the title or use
 * private library rows as implicit public alternatives. A replacement may not duplicate another song. */
export function previewAlternates(rows:readonly Track[],board:PreviewBoard,privateIds:readonly string[],blocked:(t:Track)=>boolean){
 const used=new Set([...board.slots.map(s=>s.track.id),...privateIds]);
 return rows.filter(t=>{if(!t.id||!t.title||used.has(t.id)||blocked(t))return false;used.add(t.id);return true;}).slice(0,12);
}
// Another local editor can insert/remove rows. Carry forward only demonstrably identical
// occurrences. Ambiguous duplicates get fresh keys, so Undo can never hit the wrong one.
export function reconcilePreview(board:PreviewBoard,tracks:readonly Track[]):PreviewBoard{
 const before=new Map<string,number[]>(),after=new Map<string,number[]>();
 board.slots.forEach((s,i)=>before.set(s.track.id,[...(before.get(s.track.id)??[]),i]));
 tracks.forEach((t,i)=>after.set(t.id,[...(after.get(t.id)??[]),i]));
 return {...board,nextEdit:board.nextEdit+1,slots:tracks.map((t,i)=>{
   const old=before.get(t.id)??[],fresh=after.get(t.id)??[];
   const ix=old.length===1 && fresh.length===1?old[0]:old.length===fresh.length&&old.every((j,k)=>j===fresh[k])?i:-1;
   const candidate=board.slots[ix];
   if(candidate && candidate.track===t)return candidate;
   return {key:board.owner+':external:'+board.nextEdit+':'+i,edit:board.nextEdit,track:t};
 })};
}
