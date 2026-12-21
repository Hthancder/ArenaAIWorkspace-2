import type {AiDjMemoryNote} from './memoryNotes';
import {selectMemoryNotes} from './memoryNotes';
import {sha256Hex} from '../crypto/sha2';

/** Local partition only. A grant does not silently export automatic notes from
 * an earlier build, another saved endpoint/model or a different listener. */
export function requestedMemoryPartition(route:string|undefined,live:unknown,stored:string|null,owner?:string) {
  if(!owner || !/^[a-f0-9]{64}$/.test(owner) || !route || !live || typeof live!=='object')return;
  try {
    const key=(v:{profileName?:unknown;guestMode?:unknown})=>
      !v || typeof v!=='object' || Array.isArray(v) || (v.guestMode!==undefined&&v.guestMode!==false)
        ? undefined : v.profileName===undefined?'':typeof v.profileName==='string'?v.profileName.trim():undefined;
    const a=key(live), b=key(stored===null?{}:JSON.parse(stored));
    return a!==undefined && a===b ? sha256Hex(JSON.stringify(['dj:requested:v2',route,owner])) : undefined;
  } catch {return;}
}

/** Rank a separate, explicitly released collection. Keep the original object references
 * for the final revision/erasure check. No IDs, dates or provenance leave the device. */
export function selectRequestedNotes(rows:readonly AiDjMemoryNote[],partition:string|undefined,language:'vi'|'en',query:string) {
  if(!partition)return [];
  const allowed=rows.filter(n=>n.autoLocalOnly && n.origin!=='imported' && n.requestedFor===partition);
  const byId=new Map(allowed.map(n=>[n.id,n]));
  return selectMemoryNotes(allowed.map(({autoLocalOnly:_,...n})=>n),900,language,query)
    .map(n=>byId.get(n.id)!).slice(0,12);
}
