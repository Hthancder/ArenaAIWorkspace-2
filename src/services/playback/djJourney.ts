import type {Track} from '../../types/music';
import {entry,withOrigin} from './playerLook';
import {sameScheduleEdition} from '../ai-dj/scheduledTrack';

// The player owns one finite splice, never a copy of the entire library. A
// borrowed occurrence is identified by its original position, not by title
// or id alone. Two intentional occurrences in the listener's queue stay two.
export interface DjJourney {
  readonly id:string;
  readonly source:JourneySource;
  /** Absolute position of the first track in the finite set. */
  readonly start:number;
  readonly total:number;
  /** Includes a journey row currently on air. */
  readonly played:number;
  readonly remaining:readonly Track[];
  readonly tracks:readonly Track[];
  readonly end:'return'|'stop';
  readonly skips:readonly number[];
  readonly failed:readonly number[];
  readonly borrowed:number;
  readonly tail:readonly Track[];
}
export interface DjJourneyEnd extends DjJourney {
  readonly reason:'finished'|'stopped'|'changed'|'unavailable'|'disabled'|'offline';
}
export type JourneySource='device'|'queue';
export type JourneyChange={
  source?:JourneySource;
  queue:readonly Track[];index:number;token:number;tracks:readonly Track[];
  end:DjJourney['end'];guard:()=>boolean;journey?:DjJourney;
};
export type JourneyResult='done'|'changed'|'blocked'|'invalid';

// The active splice's private ledger never goes into the player queue, a
// recap, disk, a profile or a model request. A new/restored array has no lease.
const ledger=Symbol('live queue seats');
export interface LiveJourney extends DjJourney {
  readonly [ledger]:{original:readonly Track[];seats:readonly number[]};
}
export type JourneyFrame={queue:Track[];queueIndex:number;journey?:LiveJourney;journeyEnd?:DjJourneyEnd};

function sameSlot(a:Track,b:Track){
  return !a.exactAppleRecording&&sameScheduleEdition(a,b)&&
    (a.savedAlbumAt===undefined||a.savedAlbumAt===b.savedAlbumAt);
}
const ref=(track:Track)=>JSON.stringify([track.source,track.id]);
function arrange(queue:readonly Track[],index:number,tracks:readonly Track[],active?:DjJourney,source=active?.source??'device'){
  const existing=active as LiveJourney|undefined;
  if((source!=='device'&&source!=='queue')||existing&&existing.source!==source||
      !queue[index]||!Number.isInteger(index)||!tracks.length||tracks.length>8||
      existing&&(!existing[ledger]||index!==existing.start+existing.played-1||
        queue.length!==existing.start+existing.total+existing.tail.length||
        existing.tracks.some((t,i)=>queue[existing.start+i]!==t)))return;
  const start=existing?.start??index+1, played=existing?.played??0;
  if(played+tracks.length>8)return;
  const seen=new Set(queue.slice(start-1,index+1).map(ref));
  const original=existing?.[ledger].original??queue.slice(index+1);
  const seats=existing?.[ledger].seats.slice(0,played)??[];
  const used=new Set(seats);
  for(const track of tracks){
    if(!track?.id||seen.has(ref(track)))return;
    seen.add(ref(track));
    // In queue mode even a matching id, title and release are insufficient:
    // the proposal must carry the actual queued occurrence. A reconstructed
    // object cannot introduce a stream URL, a source change or an extra song.
    const seat=original.findIndex((row,i)=>!used.has(i)&&(source==='queue'?row===track:sameSlot(row,track)));
    if(source==='queue'&&seat<0)return;
    used.add(seat);seats.push(seat);
  }
  const tail=original.filter((_,i)=>!used.has(i));
  return {start,played,original,seats,borrowed:seats.filter(i=>i>=0).length,tail};
}

export function previewJourney(queue:readonly Track[],index:number,tracks:readonly Track[],active?:DjJourney,source=active?.source??'device'){
  const result=arrange(queue,index,tracks,active,source);
  return result&&{borrowed:result.borrowed,tail:result.tail};
}

/** Build only the future; a pinned download must remain a pinned download
 * even if its borrowed queue occurrence came from a streaming album. */
export function prepareJourney(input:JourneyChange,id:string):JourneyFrame|undefined{
  const {queue,index,tracks,end,journey}=input;
  const source=input.source??journey?.source??'device';
  const seats=arrange(queue,index,tracks,journey,source);
  if(!seats||end!=='return'&&end!=='stop')return;
  const {start,played,original,borrowed,tail}=seats;
  const remaining=tracks.map((t,i)=>{
    if(source==='queue')return t;
    const old=original[seats.seats[played+i]];
    const kept=journey?.remaining.find(r=>sameSlot(r,t));
    return kept??(old?withOrigin(t,old):entry(t));
  });
  const all=[...queue.slice(start,index+1),...remaining];
  return {queue:[...queue.slice(0,index+1),...remaining,...tail],queueIndex:index,
    journey:{id:journey?.id??id,start,source,played,total:all.length,tracks:all,remaining,tail,end,borrowed,
      skips:journey?.skips??[],failed:journey?.failed??[],[ledger]:{original,seats:seats.seats}}};
}

/** A cold load or explicit stop must not silently start an unfinished mix.
 * Keep every visited slot, including the current item, and restore unused
 * original occurrences (not their pinned display copies) in original order. */
export function retireFuture(queue:Track[],journey?:LiveJourney):Track[]{
  if(!journey)return queue;
  const {original,seats}=journey[ledger];
  const used=new Set(seats.slice(0,journey.played));
  return [...queue.slice(0,journey.start+journey.played),...original.filter((_,i)=>!used.has(i))];
}

export function endJourney(row:LiveJourney,reason:DjJourneyEnd['reason']):DjJourneyEnd{
  const {[ledger]:_,...visible}=row;
  return {...visible,reason};
}

export type Departure='skip'|'finish'|'error';
/** Called for both hardware Next and the engine end event. An error is not
 * negative feedback. Missing rows count as unavailable, never as dislikes. */
export function journeyStep(previous:JourneyFrame,at:number|undefined,source:Departure,early:boolean):JourneyFrame{
  const row=previous.journey;
  if(!row)return at===undefined?previous:{...previous,queueIndex:at};
  const completed=row.played-1;
  const skips=completed>=0&&source==='skip'&&early?[...row.skips,completed]:row.skips;
  const failed=source==='error'&&completed>=0?[...row.failed,completed]:[...row.failed];
  const next=at===undefined?row.total:Math.min(row.total,at-row.start);
  for(let i=row.played;i<next;i++)failed.push(i);
  if(at!==undefined&&next>=row.played&&next<row.total){
    const played=next+1;
    return {...previous,queueIndex:at,journey:{...row,played,skips,failed,remaining:row.tracks.slice(played)}};
  }
  const reason=failed.length===row.total?'unavailable':'finished';
  return {queue:at===undefined?retireFuture(previous.queue,row):previous.queue,queueIndex:at??previous.queueIndex,
    journeyEnd:endJourney({...row,skips,failed,remaining:[]},reason)};
}

export function closeJourney(prev:JourneyFrame,reason:DjJourneyEnd['reason'],began=true):JourneyFrame{
  const row=prev.journey;
  if(!row)return prev;
  // Preserve a paused item for explicit retry, but don't include an unheard
  // selection among the songs offered for saving in a voluntary recap.
  const recap=reason==='stopped'&&!began&&row.played?
    {...row,played:row.played-1,remaining:row.tracks.slice(row.played-1)}:row;
  return {queue:retireFuture(prev.queue,row),queueIndex:prev.queueIndex,
    journeyEnd:reason==='disabled'||reason==='offline'?undefined:endJourney(recap,reason)};
}

// A manual edit is authoritative. Do not reinstall a saved old tail over a
// user's reorder/deletion. A plain append can keep the active block untouched.
export function manualQueueChange(prev:JourneyFrame,next:Track[]):JourneyFrame{
  if(prev.queue===next)return prev;
  const run=prev.journey;
  if(!run)return {queue:next,queueIndex:prev.queueIndex};
  if(next.length>prev.queue.length&&prev.queue.every((t,i)=>next[i]===t)){
    const additions=next.slice(prev.queue.length);
    return {...prev,queue:next,journey:{...run,tail:[...run.tail,...additions],
      [ledger]:{...run[ledger],original:[...run[ledger].original,...additions]}}};
  }
  return {queue:next,queueIndex:prev.queueIndex,journeyEnd:endJourney(run,'changed')};
}
