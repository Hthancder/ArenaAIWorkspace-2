import type {Track} from '../../types/music';
import {origin} from './playerLook';

// Slots are occurrences, not song IDs. A listener may queue two versions of a
// track or deliberately insert a second copy. Never permute the editable list.
export interface ShuffleRound {
  queue: readonly Track[];
  at: number;
  past: number[];
  pending: number[];
  bridge?:number;
}
function draw(slots: number[], random: () => number) {
  for (let i=slots.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1));
    [slots[i],slots[j]]=[slots[j],slots[i]];
  }
  return slots;
}
const identity=(row:Track)=>origin(row)?.key ?? row;
export function reconcileRound(old:ShuffleRound|undefined, queue:readonly Track[], at:number,
  random=Math.random):ShuffleRound {
  if(old?.queue===queue && old.at===at)return old;
  if(old && old.queue!==queue && old.queue[old.at] && queue[at] &&
     identity(old.queue[old.at])===identity(queue[at])){
    const slots=new Map(queue.map((t,i)=>[identity(t),i]));
    if(slots.size!==queue.length)return reconcileRound(undefined,queue,at,random);
    const seen=new Set([at]);
    const remap=(indices:number[])=>indices.flatMap(i=>{
      const target=slots.get(identity(old.queue[i]));
      if(target===undefined||seen.has(target))return [];
      seen.add(target);
      return [target];
    });
    const past=remap(old.past),pending=remap(old.pending);
    // Honor newly inserted Play Next entries, including a batch.
    const priority:number[]=[];
    for(let i=at+1;i<queue.length&&!seen.has(i);i++){priority.push(i);seen.add(i)}
    const extra=queue.map((_,i)=>i).filter(i=>!seen.has(i));
    const pinned=new Set(priority);
    const bridge=old.bridge===undefined?undefined:slots.get(identity(old.queue[old.bridge]));
    return {queue,at,bridge,past:past.filter(i=>!pinned.has(i)),
      pending:[...priority,...pending.filter(i=>!pinned.has(i)),...draw(extra,random)]};
  }
  if(old?.queue===queue && queue[old.at]){
    // Directly choosing a later song should not consume the songs in between.
    const past=[...old.past.filter(i=>i!==at),old.at];
    return {queue,at,past,bridge:old.bridge===at?undefined:old.bridge,pending:old.pending.filter(i=>i!==at)};
  }
  return {queue,at,past:[],pending:draw(queue.map((_,i)=>i).filter(i=>i!==at),random)};
}

// Keep unavailable entries in the deck. Coming back online restores them in
// place without replaying entries already heard while offline.
export function nextRoundSlot(round:ShuffleRound, eligible:(i:number)=>boolean, loop:boolean){
  const slot=round.pending.find(eligible);
  if(slot!==undefined)return slot;
  if(!loop)return -1;
  return round.past.find(eligible) ?? (eligible(round.at)?round.at:-1);
}
export function selectSlot(round:ShuffleRound, at:number, wrap:boolean, random=Math.random):ShuffleRound {
  if(!wrap || round.pending.includes(at))return reconcileRound(round,round.queue,at,random);
  const next=reconcileRound(undefined,round.queue,at,random);
  return {...next,bridge:round.at===at?undefined:round.at};
}
export function backOne(round:ShuffleRound, eligible:(i:number)=>boolean):ShuffleRound|undefined {
  for(let i=round.past.length-1;i>=0;i--){
    const at=round.past[i];
    if(!eligible(at))continue;
    const pending=[...round.past.slice(i+1),round.at,...round.pending];
    return {queue:round.queue,at,bridge:round.bridge,past:round.past.slice(0,i),
      pending:[...new Set(pending)].filter(index=>index!==at)};
  }
  if(round.bridge!==undefined && eligible(round.bridge)){
    const at=round.bridge;
    return {queue:round.queue,at,past:[],pending:[...round.past,round.at,...round.pending.filter(i=>i!==at)]};
  }
}

// Only the normal resume checkpoint persists the deck. No track metadata or
// provider data is duplicated. Never interpret stale offsets after truncation.
export function packRound(deck:ShuffleRound|undefined,queue:readonly Track[],at:number) {
  if(!deck || deck.queue!==queue || deck.at!==at || queue.length>300)return;
  return [...deck.past,at,...deck.pending];
}
export function readRound(queue:readonly Track[],at:number,order:unknown):ShuffleRound|undefined {
  if(!Array.isArray(order)||!queue[at]||queue.length>300||order.length!==queue.length ||
    order.some(i=>!Number.isInteger(i)||i<0||i>=queue.length)||new Set(order).size!==queue.length)return;
  const index=order.indexOf(at);
  return {queue,at,past:order.slice(0,index),pending:order.slice(index+1)};
}
// Reordering the editable list must not silently change what plays next.
// Only a move *to* the next slot explicitly pins an existing occurrence.
// Undo restores the old permutation, even when the removed song was in history.
export function editedRound(before:ShuffleRound, rows:readonly Track[], at:number, from:number, to?:number):ShuffleRound {
  // Mirror editRows by slot. Even two occurrences sharing a Track object stay distinct.
  const slot=(i:number)=>{
    if(i===from)return to;
    const shifted=i-Number(i>from);
    return shifted+Number(to!==undefined && shifted>=to);
  };
  const pin=to===at+1?to:undefined;
  const remap=(slots:number[])=>slots.map(slot).filter((i):i is number=>i!==undefined&&i!==pin);
  const pending=remap(before.pending);
  if(pin!==undefined)pending.unshift(pin);
  return {queue:rows,at,past:remap(before.past),pending,
    bridge:before.bridge===undefined?undefined:slot(before.bridge)};
}
export function withoutBlocked(queue:Track[], at:number, id:string) {
  let index=at;
  const rows=queue.filter((t,i)=>{
    if(i===at || t.id!==id)return true;
    if(i<at)index--;
    return false;
  });
  return {queue:rows.length===queue.length?queue:rows,queueIndex:index};
}
