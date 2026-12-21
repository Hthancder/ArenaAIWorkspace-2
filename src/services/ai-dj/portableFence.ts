// A portable reference is intentionally not usable as an app ID/role grant.
// The device remembers only digests of retired references, never the old content.
// This negative cache is not transferred and survives "erase" like the note reset.
import {sha256Hex} from '../crypto/sha2';
const durable=()=>(require('../storage/store') as typeof import('../storage/store')).appDurable;
import type {AiDjMemoryNote} from './memoryNotes';

export const FENCE_KEY='@holysic/ai/portable_fence_v1';
type Category='notes'|'chats'|'roles'|'recipes'|'schedules';
export type Tombstones=ReadonlySet<string>;
export const portableId=(type:Category,id:string)=>{
  const imported=/^(?:role-)?p28-?([a-f0-9]{36})$/.exec(id);
  return imported ? imported[1] : sha256Hex(JSON.stringify(['dj-copy/2',type,id])).slice(0,36);
};
export const legacyNoteId=(stamp:string,index:number,at:number)=>
  portableId('notes',JSON.stringify(['v1',stamp,index,at]));
const seal=(type:Category,ref:string)=>sha256Hex('hs:retired:1:'+type+':'+ref);

export async function retiredReferences():Promise<Tombstones>{
  const read=await durable().read<string[]>(FENCE_KEY,{fallback:[],primaryOnly:true,
    validate:v=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x))});
  if(read.source!=='stored'&&read.source!=='empty')throw Error('fence');
  return new Set(read.value);
}
export const wasRetired=(retired:Tombstones,type:Category,ref:string)=>retired.has(seal(type,ref));
let serial:Promise<unknown>=Promise.resolve();
async function mark(type:Category,refs:readonly string[]){
  if(!refs.length)return;
  const write=async()=>{
    const old=await retiredReferences();
    const next=new Set(old);
    for(const ref of refs)next.add(seal(type,ref));
    if(next.size!==old.size&&!await durable().writeChecked(FENCE_KEY,[...next]))throw Error('fence');
  };
  if(typeof document!=='undefined'&&typeof window!=='undefined'&&typeof globalThis.navigator?.locks?.request==='function')
    return navigator.locks.request('holysic.ai.portable.v1',write);
  const op=serial.then(write,write);serial=op.catch(()=>{});return op;
}
export function markForgotten(type:Exclude<Category,'notes'>,ids:readonly string[]){
  return mark(type,ids.map(id=>portableId(type,id)));
}
export function markForgottenNotes(rows:readonly AiDjMemoryNote[],editing=false){
  return mark('notes',rows.flatMap(row=>editing&&!row.portableId?[]:[row.portableId??portableId('notes',row.id)]));
}
