// Device-only, primary-only. No migration, backup repair or writes while a person
// types a search or uses the clipboard. Never navigate/export a stale chat snapshot.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeSession, normalizeSessions, pruneSessions, type AiDjSession } from './sessions';
const KEY='@holysic/ai/ai_dj_sessions_v1';
async function currentRows(){
  const raw=await AsyncStorage.getItem(KEY);
  const parsed:unknown=raw===null?[]:JSON.parse(raw);
  if(!Array.isArray(parsed))throw new Error('Cannot verify local conversations');
  return pruneSessions(normalizeSessions(parsed)).kept;
}
export async function verifiedSearchRows(expected: readonly AiDjSession[]): Promise<readonly AiDjSession[]> {
  const current=new Map((await currentRows()).map(s=>[s.id,s]));
  return expected.filter(s=>{const row=current.get(s.id);return !!row&&sameContent(s,row);});
}
function sameContent(a:AiDjSession,b:AiDjSession){
  // Compare the underlying text as well as the revision (legacy rows have no revision).
  return JSON.stringify(normalizeSession(a))===JSON.stringify(normalizeSession(b));
}
export async function storedChatStillMatches(expected: AiDjSession): Promise<boolean> {
  try{const row=(await currentRows()).find(s=>s.id===expected.id);return !!row&&sameContent(expected,row);}catch{return false;}
}

/** Final web gesture fence if the storage event announcing a rewind/erase is still queued. */
export function storedChatAtCommit(expected:AiDjSession):boolean{
  if(typeof window==='undefined'||typeof document==='undefined')return true;
  try{
    const raw:unknown=JSON.parse(window.localStorage.getItem(KEY)??'[]');
    const row=pruneSessions(normalizeSessions(raw)).kept.find(s=>s.id===expected.id);
    return !!row&&sameContent(expected,row);
  }catch{return false;}
}
