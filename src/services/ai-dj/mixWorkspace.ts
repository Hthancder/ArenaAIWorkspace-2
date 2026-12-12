// Deliberately NOT a chat transcript, generic run log, or a serialization of app Track objects.
export const MIX_VIBES=['jazz','acoustic','ambient','classical','electronic','soul'] as const;
export type MixVibe=typeof MIX_VIBES[number];
export const MIX_OCCASIONS=['focus','workout','unwind'] as const;
export type MixOccasion=typeof MIX_OCCASIONS[number];
export function validMixOccasion(value:unknown):value is MixOccasion{return MIX_OCCASIONS.some(o=>o===value);}
export interface MixCriteria {readonly vibe:MixVibe;readonly count:number;readonly minutes?:10|15|20|30;readonly occasion?:MixOccasion}
export interface MixRecipe {readonly id:string;readonly revision:string;readonly name:string;readonly criteria:MixCriteria}
export interface MixPublicTrack {readonly id:number;readonly title:string;readonly artist:string;readonly durationSec?:number;readonly hasSample?:true}
export interface MixJob {readonly id:string;readonly revision:string;readonly recipient:string;readonly grantStamp:string;readonly criteria:MixCriteria;
 readonly createdAt:number;readonly expiresAt:number;readonly stage:'collecting'|'ranking'|'ready'|'saving';
 readonly candidates:readonly MixPublicTrack[];readonly chosenIds:readonly number[];readonly busyUntil?:number}
export interface MixWorkspace {readonly recipes:readonly MixRecipe[];readonly job?:MixJob}
export const MIX_JOB_TTL_MS=24*60*60_000, MIX_LEASE_MS=90_000, MIX_MAX_CANDIDATES=24,MIX_MAX_RECIPES=16;
export type MixStoreErrorCode='invalid'|'stale'|'busy'|'storage'|'unavailable'|'capacity'|'expired';
export class MixStoreError extends Error {constructor(readonly code:MixStoreErrorCode){super('Mix workspace: '+code);}}
export function mixFail(code:MixStoreErrorCode):never{throw new MixStoreError(code);}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const int=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9-]{1,96}$/i.test(v);
const unsafe=/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:^|[\s(])(?:[A-Z]:[\\/]|~?\/|\\\\)|[\u0000-\u001f\u007f]|-----BEGIN|\bBearer\s+|\bsk-[A-Za-z0-9_-]{12,}|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i;
function label(x:unknown,max:number){if(typeof x!=='string'||!x.trim()||x.trim().length>max||unsafe.test(x))return mixFail('invalid');return x.trim();}
export function mixCriteria(input:unknown):MixCriteria{
 if(!record(input)||!fields(input,['vibe','count','minutes','occasion'])||(input.occasion!==undefined&&!validMixOccasion(input.occasion))||(input.minutes!==undefined&&![10,15,20,30].includes(input.minutes as number))||!MIX_VIBES.includes(input.vibe as MixVibe)||!int(input.count)||input.count<3||input.count>8)return mixFail('invalid');
 return {vibe:input.vibe as MixVibe,count:input.count,...(input.minutes===undefined?{}:{minutes:input.minutes as MixCriteria['minutes']}),...(input.occasion===undefined?{}:{occasion:input.occasion})};
}
export const mixRecipeName=(x:unknown)=>label(x,48);
export function mixGrantStamp(x:unknown):string{
 if(typeof x!=='string'||!/^mix-v1:\d{1,16}:\d{1,16}:\d{1,16}$/.test(x))return mixFail('invalid');return x;
}
export function mixRecipient(x:unknown):string{
 if(typeof x!=='string'||x.length>500||/[\u0000-\u0020\u007f]/.test(x))return mixFail('invalid');
 let u:URL;try{u=new URL(x);}catch{return mixFail('invalid');}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||!u.hostname||
    /(?:\bsk-[\w-]{12,}|%[A-F0-9]{2}|[A-Za-z0-9_-]{48,})/i.test(u.pathname) ||
    u.toString().replace(/\/$/,'')!==x)return mixFail('invalid');
 return x;
}
export function mixPublicTrack(v:unknown):MixPublicTrack{
 if(!record(v)||!fields(v,['id','title','artist','durationSec','hasSample'])||(v.hasSample!==undefined&&v.hasSample!==true)||!int(v.id)||v.id<1)return mixFail('invalid');
 if(v.durationSec!==undefined&&(typeof v.durationSec!=='number'||!Number.isFinite(v.durationSec)||v.durationSec<=0||v.durationSec>86400))return mixFail('invalid');
 return {id:v.id,title:label(v.title,120),artist:label(v.artist,120),...(v.durationSec!==undefined?{durationSec:v.durationSec as number}:{}),...(v.hasSample===true?{hasSample:true}:{})};
}
export function mixCandidates(v:unknown):readonly MixPublicTrack[]{
 if(!Array.isArray(v)||v.length>MIX_MAX_CANDIDATES)return mixFail('invalid');
 const rows=v.map(mixPublicTrack);if(new Set(rows.map(t=>t.id)).size!==rows.length)return mixFail('invalid');return rows;
}
export function mixSelection(v:unknown,rows:readonly MixPublicTrack[],count:number):readonly number[]{
 if(!Array.isArray(v)||v.length!==count||new Set(v).size!==v.length||v.some(id=>!rows.some(row=>row.id===id)))return mixFail('invalid');
 return [...v] as number[];
}
export function decodeMixWorkspace(raw:string|null):MixWorkspace{
 if(raw===null)return {recipes:[]};if(raw.length>48_000)return mixFail('invalid');
 let obj:unknown;try{obj=JSON.parse(raw);}catch{return mixFail('invalid');}
 if(!record(obj)||obj.version!==1||!fields(obj,['version','recipes','job'])||!Array.isArray(obj.recipes)||obj.recipes.length>MIX_MAX_RECIPES)return mixFail('invalid');
 const recipes=obj.recipes.map((r:unknown):MixRecipe=>{
   if(!record(r)||!fields(r,['id','revision','name','criteria'])||!identifier(r.id)||!identifier(r.revision))return mixFail('invalid');
   return {id:r.id,revision:r.revision,name:mixRecipeName(r.name),criteria:mixCriteria(r.criteria)};
 });
 if(new Set(recipes.map(r=>r.id)).size!==recipes.length)return mixFail('invalid');
 if(obj.job===undefined)return {recipes};
 const j=obj.job;if(!record(j)||!fields(j,['id','revision','recipient','grantStamp','criteria','createdAt','expiresAt','stage','candidates','chosenIds','busyUntil'])||
   !identifier(j.id)||!identifier(j.revision)||!int(j.createdAt)||!int(j.expiresAt)||j.expiresAt<=j.createdAt||j.expiresAt-j.createdAt>MIX_JOB_TTL_MS||
   !['collecting','ranking','ready','saving'].includes(j.stage as string)||!Array.isArray(j.chosenIds))return mixFail('invalid');
 const stage=j.stage as MixJob['stage'],criteria=mixCriteria(j.criteria),candidates=mixCandidates(j.candidates);
 const selected=stage==='ready'||stage==='saving';
 if((stage==='collecting'&&candidates.length)||(stage!=='collecting'&&candidates.length<criteria.count)||
   (!selected&&j.chosenIds.length)||(j.busyUntil!==undefined&&(!int(j.busyUntil)||j.busyUntil>j.expiresAt||j.busyUntil<=j.createdAt||stage==='saving')))return mixFail('invalid');
 return {recipes,job:{id:j.id,revision:j.revision,criteria,recipient:mixRecipient(j.recipient),grantStamp:mixGrantStamp(j.grantStamp),
  createdAt:j.createdAt,expiresAt:j.expiresAt,stage,candidates,chosenIds:selected?mixSelection(j.chosenIds,candidates,criteria.count):[],
  ...(j.busyUntil===undefined?{}:{busyUntil:j.busyUntil as number})}};
}
