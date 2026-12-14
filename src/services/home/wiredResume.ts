import type {ListeningEvent,Track} from '../../types/music';
import type {Saved} from '../playback/savedSessions';
import {sameLocalFile} from '../local/moveIdentity';
import {listeningThreshold,recordingKey} from './adaptiveQuick';

// A single, ephemeral receipt for the last linked, actually progressing
// occurrence. Not a route log: no names, headset IDs, timestamps or disk writes.
// The stable port and the real output sampled at the tick must agree.
export function wired(confirmed?:string,supported?:boolean,outputs?:readonly {type:string}[]){
  return confirmed==='Headphones' && !!supported && !!outputs?.length &&
    outputs.every(o=>o?.type==='Headphones');
}

export class WiredResume {
  private last?:{id:string;cursor:string;event:string;sec:number};
  progress(id:string|undefined,cursor:string|undefined,event:string|undefined,delta:number,headphones:boolean){
    if(!id || !cursor || !event || !headphones || !(delta>0 && delta<3)){
      this.last=undefined;
      return;
    }
    const old=this.last;
    if(old && old.id===id && old.cursor===cursor && old.event===event)old.sec+=delta;
    else this.last={id,cursor,event,sec:delta};
  }
  prune(enabled:boolean, history:readonly ListeningEvent[]){
    const proof=this.last;
    if(proof && (!enabled || !history.some(e=>e.id===proof.event)))this.last=undefined;
  }
  candidate(items:readonly Saved[],history:readonly ListeningEvent[],current:Track|null,now:number){
    const proof=this.last;
    if(current || !proof || !Number.isFinite(now))return;
    const saved=items.find(s=>s.id===proof.id && s.cursor===proof.cursor && !s.pinned);
    const track=saved?.queue[saved.index];
    if(!track || track.isLive || track.synthPreset || track.exactAppleRecording)return;
    const e=history.find(e=>e.id===proof.event);
    if(!e || e.playbackKind!=='full' || !Number.isFinite(e.playedAt) || e.playedAt>now ||
       !Number.isFinite(e.listenedSec) || Math.min(e.listenedSec,proof.sec)<listeningThreshold(e.track) ||
       recordingKey(track)!==recordingKey(e.track) ||
       (track.source==='local' && !sameLocalFile(track,e.track)))return;
    const from=new Date(now); from.setHours(0,0,0,0); from.setDate(from.getDate()-27);
    if(e.playedAt>=from.getTime())return saved;
  }
}
export const wiredResume=new WiredResume();

// Projection only: Library, the pinned order and the saved shelf never move.
export function promoteUnpinned(items:Saved[],id?:string){
  const first=id && items.find(s=>s.id===id && !s.pinned);
  return first ? [...items.filter(s=>s.pinned),first,...items.filter(s=>!s.pinned && s!==first)] : items;
}
