// App-owned, read-only projection of upcoming occurrences. Actual playback IDs, device
// paths and the rest of the queue never enter this result. Positions count eligible rows,
// not blocked/skipped tracks; duplicate editions/occurrences intentionally stay distinct.
import type { Track } from '../../types/music';
import { aiDjQueryFromRequest } from './savedCollection';

export type DjQueueLabel = { title:string; artist:string; album?:string };
export type DjQueueOccurrence = { position:number; track:DjQueueLabel; next:DjQueueLabel|null };
export type DjQueueLookup =
  | {status:'unavailable'|'query_required'}
  | {status:'ok'|'empty'|'partial'; matches:DjQueueOccurrence[]; matchCount:number; complete:boolean; variableOrder:boolean};

const MAX_SCAN=4096, MAX_SHOWN=3;
const pathLike=/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:^|[\s(])(?:[a-z]:[\\/]|~?\/|\\\\)|[\u0000-\u001f])/i;
const field=(v:unknown)=>typeof v==='string'&&!pathLike.test(v)&&v.length<=384?v.trim().slice(0,96):'';
const words=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').match(/[\p{L}\p{N}]+/gu)??[];
function describe(t:Track):DjQueueLabel|null{
  const title=field(t.title);
  if(!title)return null;
  const artist=field(t.artists?.[0]||t.artist),album=field(t.album);
  return {title,artist,...(album?{album}:{})};
}
export function findUpcomingOccurrences(query:string,request:string,queue:readonly Track[],currentIndex:number,eligible:(t:Track)=>boolean,variableOrder:boolean, onMatch?:(match:DjQueueOccurrence,index:number)=>void):DjQueueLookup{
  const original=aiDjQueryFromRequest(query,request);
  if(!original||original.length>96)return {status:'query_required'};
  if(!Number.isInteger(currentIndex)||currentIndex < -1 || currentIndex >= queue.length)return {status:'unavailable'};
  const terms=words(original);
  if(!terms.length)return {status:'query_required'};
  const start=currentIndex+1, end=Math.min(queue.length,start+MAX_SCAN),complete=end===queue.length;
  const matches:DjQueueOccurrence[]=[];let count=0,position=0,waiting:DjQueueOccurrence|null=null;
  for(let i=start;i<end;i++){
    const t=queue[i];if(!t||!eligible(t))continue;
    // An unlabelled eligible row still occupies its position. Do not invent or skip
    // over its missing label to claim that an unrelated later track comes immediately next.
    position++;const label=describe(t);
    if(waiting){waiting.next=label;waiting=null;}
    if(!label)continue;
    const tokens=new Set(words([label.title,label.artist,label.album??''].join(' ')));
    if(!terms.every(w=>tokens.has(w)))continue;
    count++;
    if (matches.length < MAX_SHOWN) {
      waiting = {position, track:label, next:null};
      matches.push(waiting);
      onMatch?.(waiting, i);
    }
  }
  return {status:complete?(count?'ok':'empty'):'partial',matches,matchCount:count,complete,variableOrder};
}
