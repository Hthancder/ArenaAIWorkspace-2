// App-owned, read-only projection of upcoming occurrences. Actual playback IDs, device
// paths and the rest of the queue never enter this result. Positions count eligible rows,
// not blocked/skipped tracks; duplicate editions/occurrences intentionally stay distinct.
import type { Track } from '../../types/music';
import type { RuntimeSchema } from '../ai/contracts/types';
import { isPlainRecord } from '../ai/contracts/validation';
import { aiDjQueryFromRequest } from './savedCollection';

const MAX_SCAN=4096, MAX_SHOWN=3, MAX_LABELS=8;
export type DjQueueLabel = { title:string; artist:string; album?:string };
export type DjQueueOccurrence = { position:number; track:DjQueueLabel; next:DjQueueLabel|null };
export type DjQueueLookup =
  | {status:'unavailable'|'query_required'|'cursor_required'|'scope_limit'}
  | {status:'ok'|'empty'|'partial'; matches:DjQueueOccurrence[]; matchCount:number; complete:boolean; variableOrder:boolean;
      afterPosition?:number; nextAfterPosition?:number; limited?:true};
export type DjQueueFind = {edition?:string;afterPosition?:number;includeNext?:boolean};
// Rebuild the same restricted page for revalidation. These positions are local only,
// never tool parameters. The host checks the playback generation before each transfer.
export type DjQueuePage = DjQueueFind & {readonly disclosed?:readonly number[]};
export type DjQueueArgs = DjQueueFind & {view:'tracks'|'duration'|'find'; query:string};
const validPhrase=(q:unknown):q is string=>typeof q==='string'&&q.length<=96&&!/\p{C}/u.test(q);

export const queueArgs:RuntimeSchema<DjQueueArgs>={
  id:'dj-queue-view',version:2,
  jsonSchema:{type:'object',additionalProperties:false,required:['view'],properties:{
    view:{type:'string',enum:['tracks','duration','find']},
    query:{type:'string',maxLength:96,description:'find: exact title/artist from request.'},
    edition:{type:'string',maxLength:96,description:'find: exact edition phrase, e.g. Live 2024. Title/album only.'},
    includeNext:{type:'boolean',description:'find: false for matches only; default adds next playable.'},
    afterPosition:{type:'integer',minimum:0,maximum:MAX_SCAN-1,description:'find: nextAfterPosition for same query + edition. Start 0/null.'},
  }},
  parse(input){
    if(isPlainRecord(input)&&Object.keys(input).every(k=>['view','query','edition','afterPosition','includeNext'].includes(k))){
      const {view='tracks',query='',edition='',afterPosition=0,includeNext}=input;
      if((view==='tracks'||view==='duration')&&query===''&&edition===''&&afterPosition===0&&(includeNext===undefined||includeNext===false))
        return {ok:true,value:{view,query:''}};
      if(view==='find'&&(includeNext===undefined||typeof includeNext==='boolean')&&validPhrase(query)&&query.trim()&&validPhrase(edition)&&(!edition||edition.trim())&&
          typeof afterPosition==='number'&&Number.isSafeInteger(afterPosition)&&afterPosition>=0&&afterPosition<MAX_SCAN)
        return {ok:true,value:{view,query,...(edition?{edition}:{}),...(afterPosition?{afterPosition}:{}),...(includeNext===false?{includeNext}:{})}};
    }
    return {ok:false,issues:[{path:'view',code:'invalid_value',message:'Use tracks/duration alone, or find with a literal phrase and an optional returned cursor'}]};
  },
};

// A fresh scope per turn. Count distinct positions, not names, across both views.
// A neighbour costs a label but cannot be promoted until actually returned as a match.
export function createQueueScope(){
  const disclosed=new Set<number>(),cursors=new Map<string,number>();
  return {
    prefix(){
      let room=MAX_LABELS-disclosed.size;
      for(let p=1;p<=MAX_LABELS;p++){
        if(disclosed.has(p))continue;
        if(!room)return p-1;
        room--;
      }
      return MAX_LABELS;
    },
    rememberPrefix(count:number){
      for(let p=1;p<=count;p++)disclosed.add(p);
    },
    async find(query:string,params:DjQueueFind,read:(page:DjQueuePage)=>Promise<DjQueueLookup>):Promise<DjQueueLookup>{
      const {edition,afterPosition,includeNext}=params,key=JSON.stringify([query,edition||'',includeNext!==false]);
      if(afterPosition&&cursors.get(key)!==afterPosition)return {status:'cursor_required'};
      if(disclosed.size>=MAX_LABELS)return {status:'scope_limit'};
      const result=await read({edition,afterPosition,includeNext,disclosed:[...disclosed]});
      if('matches' in result){
        cursors.delete(key);
        if(result.nextAfterPosition)cursors.set(key,result.nextAfterPosition);
        for(const row of result.matches){
          disclosed.add(row.position);
          if(row.next)disclosed.add(row.position+1);
        }
      }
      return result;
    },
  };
}

const pathLike=/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:^|[\s(])(?:[a-z]:[\\/]|~?\/|\\\\)|[\u0000-\u001f])/i;
const field=(v:unknown)=>typeof v==='string'&&!pathLike.test(v)&&v.length<=384?v.trim().slice(0,96):'';
const words=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').match(/[\p{L}\p{N}]+/gu)??[];
function describe(t:Track):DjQueueLabel|null{
  const title=field(t.title);
  if(!title)return null;
  const artist=field(t.artists?.[0]||t.artist),album=field(t.album);
  return {title,artist,...(album?{album}:{})};
}
const contains=(label:string,edition:string)=>(' '+words(label).join(' ')+' ').includes(' '+edition+' ');

export function findUpcomingOccurrences(query:string,request:string,queue:readonly Track[],currentIndex:number,
    eligible:(t:Track)=>boolean,variableOrder:boolean,onMatch?:(match:DjQueueOccurrence,index:number)=>void,
    page:DjQueuePage={}):DjQueueLookup{
  const original=aiDjQueryFromRequest(query,request);
  const edition=page.edition&&aiDjQueryFromRequest(page.edition,request);
  if(!original||original.length>96||page.edition&&(!edition||edition.length>96))return {status:'query_required'};
  if(!Number.isInteger(currentIndex)||currentIndex < -1 || currentIndex >= queue.length)return {status:'unavailable'};
  const terms=words(original),version=edition?words(edition).join(' '):'';
  if(!terms.length||page.edition&&!version)return {status:'query_required'};
  const start=currentIndex+1, end=Math.min(queue.length,start+MAX_SCAN),complete=end===queue.length;
  const matches:DjQueueOccurrence[]=[],used=new Set(page.disclosed),after=page.afterPosition??0;
  let count=0,position=0,waiting:DjQueueOccurrence|null=null,more=false;
  for(let i=start;i<end;i++){
    const t=queue[i];if(!t||!eligible(t))continue;
    // An unlabelled eligible row still occupies its position. Do not invent or skip
    // over its missing label to claim that an unrelated later track comes immediately next.
    position++;const label=describe(t);
    if(waiting){waiting.next=label;waiting=null;}
    if(!label)continue;
    const tokens=new Set(words([label.title,label.artist,label.album??''].join(' ')));
    if(!terms.every(w=>tokens.has(w)))continue;
    // A band called "Live" or an internet radio stream (isLive) isn't an edition.
    if(version&&!contains(label.album??'',version)){
      // "Live" inside a full title like "I Live Here" is not corroboration.
      if(terms.join(' ')===words(label.title).join(' ')||!contains(label.title,version))continue;
    }
    count++;
    if(position<=after)continue;
    if(matches.length===MAX_SHOWN||more||(!used.has(position)&&used.size>=MAX_LABELS)){more=true;continue;}
    const match={position,track:label,next:null};
    if(page.includeNext!==false)waiting=match;
    matches.push(match);
    used.add(position);
    onMatch?.(match,i);
  }
  if(after&&!matches.length)return {status:'cursor_required'};
  // Prioritise actual matches. Do not double charge a neighbour which is itself a match.
  let limited=false;
  for(const match of matches){
    if(!match.next)continue;
    if(used.has(match.position+1)||used.size<MAX_LABELS)used.add(match.position+1);
    else {match.next=null;limited=true;}
  }
  const cursor=more&&used.size<MAX_LABELS?matches.at(-1)?.position:undefined;
  return {status:complete?(count?'ok':'empty'):'partial',matches,matchCount:count,complete,variableOrder,
    ...(after?{afterPosition:after}:{}),...(cursor?{nextAfterPosition:cursor}:{}),
    ...(limited||more&&!cursor?{limited:true}:{}),
  };
}
