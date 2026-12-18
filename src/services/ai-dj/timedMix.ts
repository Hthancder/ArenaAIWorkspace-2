// Device-only: all inputs are resolved preview records, never provider-authored IDs.
import type { Track } from '../../types/music';
import { aiDjTrackIdentity } from './curate';
export interface AiDjTimedSpec { readonly minSec:number; readonly maxSec:number; readonly closingId:string }
export function aiDjMixTiming(tracks:readonly Track[]) {
  let known=0,estimate=0,estimatedCount=0,unknown=0;
  for(const t of tracks){
    if(t.isLive||!Number.isFinite(t.durationSec)||t.durationSec<=0) unknown++;
    else if(t.durationEstimated){estimate+=Math.round(t.durationSec);estimatedCount++;}
    else known+=Math.round(t.durationSec);
  }
  return {known,estimate,estimatedCount,unknown,total:known+estimate};
}
const duration=(t:Track)=>aiDjMixTiming([t]).total;
export function planAiDjTimedMix(pool:readonly Track[],closer:Track,minSec:number,maxSec:number){
  if(!Number.isInteger(minSec)||!Number.isInteger(maxSec)||minSec<60||maxSec>7200||minSec>maxSec)return;
  const bounded=pool.slice(0,48);
  const closing=bounded.find(t=>t.id===closer.id && t.title===closer.title && t.artist===closer.artist);
  if(!closing || closing.isLive)return;
  const seen=new Set([aiDjTrackIdentity(closing)]),ids=new Set([closing.id]);
  const ordered=bounded.filter(t=>{
    const key=aiDjTrackIdentity(t);
    if(t.isLive||seen.has(key)||ids.has(t.id)||!duration(t))return false;
    seen.add(key);ids.add(t.id);return true;
  });
  // Store immutable backpointers; prefer fewer fallback estimates, then fewer rows.
  // Up to 48 rows, 7201 partial durations and one individually over-target transition per state.
  type Node={sum:number;n:number;rough:number;row?:Track;prev?:Node};
  const first:Node={sum:duration(closing),n:1,rough:closing.durationEstimated?1:0};
  let best=first;const states=new Map<number,Node>([[first.sum,first]]);
  const gap=(s:number)=>Math.max(0,minSec-s,s-maxSec);
  const mid=(minSec+maxSec)/2;
  const better=(a:Node,b:Node)=>gap(a.sum)!==gap(b.sum)?gap(a.sum)<gap(b.sum):a.rough!==b.rough?a.rough<b.rough:
    Math.abs(a.sum-mid)!==Math.abs(b.sum-mid)?Math.abs(a.sum-mid)<Math.abs(b.sum-mid):a.n<b.n;
  for(const t of ordered){
    const d=duration(t);
    for(const s of [...states.values()]){
      if(s.sum>=maxSec||s.n>=30)continue;
      const x:Node={sum:s.sum+d,n:s.n+1,rough:s.rough+(t.durationEstimated?1:0),row:t,prev:s};
      if(better(x,best))best=x;
      const prior=states.get(x.sum);
      if(x.sum<maxSec&&(!prior||x.rough<prior.rough||x.rough===prior.rough&&x.n<prior.n))states.set(x.sum,x);
    }
  }
  const tracks:Track[]=[];for(let s:Node|undefined=best;s?.row;s=s.prev)tracks.push(s.row);
  tracks.reverse();tracks.push(closing);
  return {tracks,timing:aiDjMixTiming(tracks),spec:{minSec,maxSec,closingId:closing.id} satisfies AiDjTimedSpec};
}
