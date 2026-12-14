// Model picks music and states the brief. HolySic checks the combination locally.
// Only temporary handles + bounded numbers travel back, never Track IDs or credits.
import type {Track} from '../../types/music';
import type {RuntimeSchema,ValidationResult} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {aiDjTrackIdentity} from './curate';
import {verifiedPrimaryArtist,type AiDjQueueGoal} from './queueGoal';

type Pin={id:string;position:number};
export type FitRequest={trackIds:string[];count:number;minSeconds:number;maxSeconds:number;
  distinctArtists:boolean;pins:Pin[]};
export type FitSuccess={status:'matched';trackIds:string[];seconds:number;positions:number[];distinctArtists:boolean};
export type FitResult=FitSuccess|{status:'unavailable'|'changed'|'pinned'|'no_fit'|'limited'|'metadata'};
const isInt=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const pattern='^t[1-9][0-9]{0,2}$';
const handle=new RegExp(pattern);
const validIds=(a:unknown):a is string[]=>Array.isArray(a)&&isInt(a.length,1,40)&&new Set(a).size===a.length&&
  a.every(id=>typeof id==='string'&&handle.test(id));
const invalid=():ValidationResult<never>=>({ok:false,issues:[{path:'$',code:'invalid_value',message:'Expected a bounded music selection'}]});
const fields=['trackIds','count','minSeconds','maxSeconds','distinctArtists','pins'];
export const fitArgs:RuntimeSchema<FitRequest>={
  id:'dj-fit-selection-args',version:1,
  jsonSchema:{type:'object',additionalProperties:false,required:fields,properties:{
    trackIds:{type:'array',minItems:1,maxItems:40,items:{type:'string',pattern}},
    count:{type:'integer',minimum:1,maximum:40},
    minSeconds:{type:'integer',minimum:0,maximum:86400},
    maxSeconds:{type:'integer',minimum:1,maximum:86400},
    distinctArtists:{type:'boolean'},
    pins:{type:'array',maxItems:40,items:{type:'object',additionalProperties:false,required:['id','position'],
      properties:{id:{type:'string',pattern},position:{type:'integer',minimum:1,maximum:40}}}},
  }},
  parse(x){
    if(!isPlainRecord(x)||Object.keys(x).length!==fields.length||!fields.every(f=>Object.prototype.hasOwnProperty.call(x,f)))return invalid();
    const {trackIds,count,minSeconds,maxSeconds,distinctArtists,pins}=x;
    if(!validIds(trackIds)||!isInt(count,1,40)||!isInt(minSeconds,0,86400)||!isInt(maxSeconds,Math.max(1,minSeconds),86400)||
        typeof distinctArtists!=='boolean'||!Array.isArray(pins)||pins.length>count)return invalid();
    const checked:Pin[]=[];
    for(const p of pins){
      if(!isPlainRecord(p)||Object.keys(p).length!==2||typeof p.id!=='string'||!trackIds.includes(p.id)||
        !isInt(p.position,1,count)||checked.some(old=>old.id===p.id||old.position===p.position))return invalid();
      checked.push({id:p.id,position:p.position});
    }
    return {ok:true,value:{trackIds,count,minSeconds,maxSeconds,distinctArtists,pins:checked.sort((a,b)=>a.position-b.position)}};
  },
};
export const fitResults:RuntimeSchema<FitResult>={
  id:'dj-fit-selection-result',version:1,
  parse(x){
    if(!isPlainRecord(x))return invalid();
    const {status,trackIds,seconds,positions,distinctArtists}=x;
    if(status==='matched'&&validIds(trackIds)&&isInt(seconds,trackIds.length,86400)&&typeof distinctArtists==='boolean'&&
      Array.isArray(positions)&&positions.length<=trackIds.length&&positions.every((n,i)=>isInt(n,1,trackIds.length)&&(!i||positions[i-1]<n)))
      return {ok:true,value:{status,trackIds,seconds,positions,distinctArtists}};
    if(status==='unavailable'||status==='changed'||status==='pinned'||status==='no_fit'||status==='limited'||status==='metadata')
      return {ok:true,value:{status}};
    return invalid();
  },
};

// The same catalogue number appearing with a different edition or a different
// file must not be silently re-bound to a previously accepted temporary handle.
export function fitStamp(t:Track):string {
  return JSON.stringify([t.source,t.id,t.localIdentity,t.title,t.artist,t.artists,t.album,t.albumId,t.isrc,t.artistId,
    t.durationSec,!!t.durationEstimated,!!t.isLive]);
}
export function fitBrief(r:FitRequest):string {
  return JSON.stringify([r.count,r.minSeconds,r.maxSeconds,r.distinctArtists,r.pins]);
}

type Candidate={id:string;duration:number;credit:string;code:string;artist?:string};
function candidate(id:string,t:Track,distinct:boolean):Candidate|undefined{
  const duration=Math.round(t.durationSec);
  const artist=verifiedPrimaryArtist(t);
  if(t.isLive||t.durationEstimated||!Number.isFinite(t.durationSec)||!isInt(duration,1,86400)||(distinct&&!artist))return;
  const identity=aiDjTrackIdentity(t);
  const credit=artist?artist+'|'+identity.split('|')[0]:identity;
  const code=typeof t.isrc==='string'?t.isrc.trim().replace(/-/g,'').toUpperCase():'';
  return {id,duration,credit,code:/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code)?code:'',artist};
}

/** Order among unpinned songs is the DJ's ranking, not lowest duration.
 * Suffix duration bounds prune impossible branches. Stop at a fixed amount of
 * local work and report 'limited', never misrepresent a partial search as proof. */
export function fitSelection(request:FitRequest,tracks:ReadonlyMap<string,Track>,goal?:AiDjQueueGoal):FitResult{
  const {count,minSeconds,maxSeconds,trackIds,pins}=request;
  if(goal?.exact&&goal.target!==count)return {status:'changed'};
  const distinctArtists=!!goal?.uniqueArtists||request.distinctArtists;
  const selected=new Map<number,Candidate>(),free:Candidate[]=[];
  const credits=new Set<string>(),codes=new Set<string>(),artists=new Set<string>();
  const conflicts=(c:Candidate)=>credits.has(c.credit)||!!c.code&&codes.has(c.code)||distinctArtists&&artists.has(c.artist!);
  const add=(c:Candidate)=>{credits.add(c.credit);if(c.code)codes.add(c.code);if(distinctArtists)artists.add(c.artist!);};
  const drop=(c:Candidate)=>{credits.delete(c.credit);if(c.code)codes.delete(c.code);if(distinctArtists)artists.delete(c.artist!);};
  let held=0;
  for(const id of trackIds){
    const track=tracks.get(id);
    if(!track)return {status:'unavailable'};
    const pin=pins.find(p=>p.id===id),c=candidate(id,track,distinctArtists);
    if(!pin){if(c)free.push(c);continue;}
    if(!c||conflicts(c)||held+c.duration>maxSeconds)return {status:'pinned'};
    held+=c.duration;selected.set(pin.position,c);add(c);
  }
  const need=count-selected.size;
  if(free.length<need)return {status:free.length+pins.length<trackIds.length?'metadata':'no_fit'};
  const pool=free.filter(c=>!conflicts(c));
  if(pool.length<need)return {status:'no_fit'};
  const lo:number[][]=[],hi:number[][]=[];
  for(let i=pool.length;i>=0;i--){
    lo[i]=[0];hi[i]=[0];
    for(let n=1;n<=Math.min(need,pool.length-i);n++){
      lo[i][n]=Math.min(lo[i+1][n]??Infinity,pool[i].duration+lo[i+1][n-1]);
      hi[i][n]=Math.max(hi[i+1][n]??0,pool[i].duration+hi[i+1][n-1]);
    }
  }
  const picks:Candidate[]=[];
  let budget=32_768;
  function choose(start:number,left:number,sum:number):number|undefined{
    if(left===0)return sum>=minSeconds&&sum<=maxSeconds?sum:undefined;
    if(pool.length-start<left||sum+lo[start][left]>maxSeconds||sum+hi[start][left]<minSeconds)return;
    for(let i=start;i<=pool.length-left;i++){
      if(--budget<0)return;
      const c=pool[i];
      if(conflicts(c))continue;
      picks.push(c);add(c);
      const total=choose(i+1,left-1,sum+c.duration);
      if(total!==undefined)return total;
      picks.pop();drop(c);
    }
  }
  const seconds=choose(0,need,held);
  if(seconds===undefined)return {status:budget<0?'limited':'no_fit'};
  let index=0;
  const ordered=Array.from({length:count},(_,i)=>(selected.get(i+1)??picks[index++]).id);
  return {status:'matched',seconds,trackIds:ordered,positions:pins.map(p=>p.position),distinctArtists};
}

// A proposal can be selected, re-ordered, copied or restored. A pin marker
// belongs only to the exact array the caller matched, not to the next version
// sharing a proposalId. No transcript or provider field can mint it.
const fits=new WeakMap<readonly Track[],readonly number[]>();
export function markFittedOrder(rows:readonly Track[],fit:FitSuccess){
  fits.set(rows,fit.positions.map(n=>n-1));
}
export const fittedPins=(rows:readonly Track[])=>fits.get(rows);
const clock=(n:number)=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
export function fitStepText(result:FitResult,vi:boolean):string {
  switch(result.status){
    case 'matched':{
      const locked=result.positions.length;
      return (vi?result.trackIds.length+' bài':result.trackIds.length+' tracks')+' · '+clock(result.seconds)+
        (locked?(vi?' · giữ '+locked+' vị trí':' · '+locked+' pinned'):'');
    }
    case 'limited':return vi?'Chưa kiểm hết các cách xếp':'Search incomplete';
    case 'changed':return vi?'Điều kiện đã thay đổi':'Constraints changed';
    case 'pinned':return vi?'Chưa xếp được các bản cần giữ':'Pinned versions could not fit';
    case 'metadata':return vi?'Thiếu thời lượng hoặc thông tin nghệ sĩ':'Missing durations or artist credits';
    case 'unavailable':return vi?'Không xác minh được bản thu':'Recording unavailable';
    case 'no_fit':return vi?'Chưa có tổ hợp phù hợp':'No match in these tracks';
  }
}

export function fitReply(result:FitResult,offered:boolean,vi:boolean):string{
  const pending=vi?'Chưa thay đổi hàng chờ hay playlist.':'Your queue and playlists are unchanged.';
  if(result.status!=='matched')return fitStepText(result,vi)+'. '+pending;
  if(!offered)return vi?'Đã tìm được cách xếp, nhưng chưa tạo được bản nháp. '+pending:
    'Found a possible order but could not prepare the preview. '+pending;
  const n=result.trackIds.length;
  const pinned=result.positions.length? (vi?' Ghim vị trí ':' Pinned at ')+result.positions.join(', ')+'.':'';
  const people=result.distinctArtists&&n>1?(vi?' của '+n+' nghệ sĩ':' by '+n+' artists'):'';
  return (vi?'Đã xếp '+n+' bài'+people+' trong '+clock(result.seconds)+'.':
    'Prepared '+n+(n===1?' track':' tracks')+people+' in '+clock(result.seconds)+'.')+pinned+
    (vi?' Hàng chờ vẫn như cũ.':' Your queue is unchanged.');
}
