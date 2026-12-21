// HolySic currently has one local listener profile, not a signed-in account.
// This random local epoch survives a nickname change, never travels in backups or prompts,
// and is deliberately replaced after an AI wipe. A name, even an unusual one, is not an ID.
import {appDurable} from '../storage/store';
import {sha256Hex} from '../crypto/sha2';
import {newAiDjNoteRevision} from './memoryNotes';

export const DJ_MEMORY_OWNER_KEY='@holysic/ai/dj_memory_owner_v1';
const PREFS='@holysic/preferences_v1';
const valid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const listener=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  ((v as {guestMode?:unknown}).guestMode===undefined||(v as {guestMode?:unknown}).guestMode===false);
const web=()=>typeof window!=='undefined' && typeof document!=='undefined';
let serial:Promise<unknown>=Promise.resolve();
async function lock<T>(work:()=>Promise<T>):Promise<T>{
  if(web()){
    if(!globalThis.navigator?.locks?.request) return Promise.reject(new Error('No profile lock'));
    return await navigator.locks.request('holysic.ai.memory-owner.v1',work);
  }
  const next=serial.then(work,work);
  serial=next.catch(()=>undefined);
  return next;
}

export function djMemoryOwnerAtCommit(previous?:string){
  if(!valid(previous))return;
  if(!web())return previous;
  try{
    const owner=JSON.parse(window.localStorage.getItem(DJ_MEMORY_OWNER_KEY)??'null');
    const prefs=JSON.parse(window.localStorage.getItem(PREFS)??'{}');
    return listener(prefs)&&previous===owner?previous:undefined;
  }catch{return;}
}
export async function getDjMemoryOwner(create=false):Promise<string|undefined>{
  try{
    return await lock(async()=>{
      const [row,prefs]=await Promise.all([
        appDurable.read<unknown>(DJ_MEMORY_OWNER_KEY,{fallback:null,validate:valid,primaryOnly:true}),
        appDurable.read<unknown>(PREFS,{fallback:{},validate:listener,primaryOnly:true}),
      ]);
      if((prefs.source!=='empty'&&prefs.source!=='stored')||!listener(prefs.value))return;
      if(row.source==='stored'&&valid(row.value))return djMemoryOwnerAtCommit(row.value);
      // Never reconstruct a corrupt or inaccessible identity from an older copy.
      if(row.source!=='empty'||!create)return;
      const owner=sha256Hex(newAiDjNoteRevision()+':'+newAiDjNoteRevision());
      if(await appDurable.writeChecked(DJ_MEMORY_OWNER_KEY,owner))return djMemoryOwnerAtCommit(owner);
    });
  }catch{return;}
}
export function clearDjMemoryOwner():Promise<void>{
  const erase=async()=>{
    for(const k of [DJ_MEMORY_OWNER_KEY+'::bak',DJ_MEMORY_OWNER_KEY+'::corrupt',DJ_MEMORY_OWNER_KEY])
      if(!await appDurable.removeChecked(k))throw Error('Could not clear the listener identity');
  };
  return web()&&!globalThis.navigator?.locks?.request?erase():lock(erase);
}
