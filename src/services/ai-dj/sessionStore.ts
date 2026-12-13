// Durable storage for DJ conversations. Shape and rules live in `sessions.ts`.
//
// One key holds all sessions: they are small, they are read together (the list), and splitting them
// would mean a partial write could leave the list and the content disagreeing.

import { aiDjStorageVersion, aiDjStorageCurrent, whileErasingAiDj } from './erasure';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { appDurable } from '../storage/store';
import {
  AI_DJ_LEGACY_CONVERSATION_KEY, AI_DJ_SESSION_MAX_COUNT, aiDjLocalMessageCap,
  adoptLegacyConversation,
  normalizeSession, normalizeSessions,
  pruneSessions,
  reportPrunedSessions,
  type AiDjSession,
} from './sessions';

const STORAGE_KEY = '@holysic/ai/ai_dj_sessions_v1';

// One key holds every conversation, so every read/modify/write must share one lock.
let serial: Promise<unknown> = Promise.resolve();
export function aiDjSessionWritesSupported(){
  return typeof window==='undefined'||typeof document==='undefined'||!!(globalThis.navigator as unknown as {locks?:unknown})?.locks;
}
function locked<T>(fn:()=>Promise<T>):Promise<T>{
  if(typeof window!=='undefined' && typeof document!=='undefined'){
    const locks=(globalThis.navigator as unknown as {locks?:{request<T>(name:string,fn:()=>Promise<T>):Promise<T>}})?.locks;
    if(!locks) return Promise.reject(new Error('Secure cross-tab conversation storage is unavailable'));
    return locks.request('holysic.ai.conversations.v1',fn);
  }
  const next=serial.then(fn,fn);serial=next.catch(()=>undefined);return next;
}
export function sameAiDjSession(a:AiDjSession|undefined,b:AiDjSession|undefined):boolean {
  if(!a || !b) return a===b;
  // A writer with a held storage event must not overwrite a corrupted/replaced local
  // recording proof just because its old textual revision survived. Compare before the
  // reservation *inside* the storage lock, before this turn can change the primary.
  const hasGoal=a.goalCheckpoint!==undefined||b.goalCheckpoint!==undefined;
  return a.id===b.id && (a.revision && b.revision ? a.revision===b.revision && (!hasGoal||
    JSON.stringify(normalizeSession(a))===JSON.stringify(normalizeSession(b))) :
    JSON.stringify(normalizeSession(a))===JSON.stringify(normalizeSession(b)));
}
export function onOtherAiDjSessionWrite(listener:()=>void){
  if(typeof window==='undefined'||typeof window.addEventListener!=='function') return ()=>{};
  const cb=(event:StorageEvent)=>{if(event.key===STORAGE_KEY || event.key===null) listener()};
  window.addEventListener('storage',cb); return ()=>window.removeEventListener('storage',cb);
}

/**
 * The transcript from before conversations existed, once.
 *
 * Read, folded into the session list and then removed: keeping it would mean the same text lives in
 * two places and "delete this conversation" would only delete one of them.
 */
async function adoptLegacyInto(sessions: readonly AiDjSession[], epoch: number): Promise<readonly AiDjSession[]> {
  let legacy: unknown;
  try {
    const result = await appDurable.read<unknown>(AI_DJ_LEGACY_CONVERSATION_KEY, {
      fallback: undefined,
      validate: (value) => value === undefined || Array.isArray(value),
      backup: false,
    });
    legacy = result.value;
  } catch {
    return sessions;
  }
  if (!aiDjStorageCurrent('sessions', epoch)) return [];
  if (legacy === undefined) return sessions;
  const adopted = adoptLegacyConversation(legacy);
  // A revised or intentionally empty migrated session is authoritative even when a
  // previous legacy-key deletion failed. Never restore the discarded transcript.
  const present = sessions.some(s => s.id === adopted?.id);
  // The legacy key remains intact until a slot is available; never evict another thread to migrate.
  if(adopted&&!present&&sessions.length>=AI_DJ_SESSION_MAX_COUNT)return sessions;
  const next = adopted && !present ? normalizeSessions([...sessions, adopted]) : sessions;
  try {
    if (adopted && !present && !(await appDurable.writeChecked(STORAGE_KEY, next))) return next;
    await appDurable.remove(AI_DJ_LEGACY_CONVERSATION_KEY);
  } catch {
    // Either write can fail on a full or locked device. The adopted session has a fixed id, so the
    // next open folds the same text in again instead of creating a second copy — and if the old key
    // could not be removed, the text is at least visible and deletable rather than hidden.
  }
  return next;
}

async function readUnlocked(strict=false): Promise<readonly AiDjSession[]> {
  const epoch = aiDjStorageVersion('sessions');
  try {
    const result = await appDurable.read<unknown>(STORAGE_KEY, {
      fallback: [],
      validate: (value) => Array.isArray(value),
      backup: false,
    });
    if (!aiDjStorageCurrent('sessions', epoch)) return [];
    if(strict && !['stored','empty'].includes(result.source))throw new Error('Conversation store could not be verified');
    const normalized = normalizeSessions(result.value);
    const { kept, dropped } = pruneSessions(normalized);
    // Write the pruned list back, or the text stays in storage while being invisible to the app —
    // which is the worst of both: the person thinks it is gone and it is not.
    if (dropped > 0) {
      // Never claim an erasure (or hide a still-stored conversation) after a failed write.
      if (!(await appDurable.writeChecked(STORAGE_KEY, kept))) return normalized;
      reportPrunedSessions(dropped);
    }
    return await adoptLegacyInto(kept, epoch);
  } catch (error) {
    if(strict) throw error;
    return [];
  }
}

export const loadAiDjSessions = async()=>{
  if(aiDjSessionWritesSupported())return locked(()=>readUnlocked());
  // Raw read only: never run migration, retention, recovery, quarantine or backups
  // on an insecure/older browser that cannot arbitrate edits between tabs.
  const [primary,legacy]=await Promise.all([AsyncStorage.getItem(STORAGE_KEY),AsyncStorage.getItem(AI_DJ_LEGACY_CONVERSATION_KEY)]);
  const parse=(raw:string|null)=>{try{return raw?JSON.parse(raw):undefined;}catch{return undefined;}};
  const existing=normalizeSessions(parse(primary));const migrated=adoptLegacyConversation(parse(legacy));
  return migrated&&existing.length<AI_DJ_SESSION_MAX_COUNT&&!existing.some(s=>s.id===migrated.id)?normalizeSessions([...existing,migrated]):existing;
};
async function writeUnlocked(sessions:readonly AiDjSession[],expected:number) {
  if(sessions.length>AI_DJ_SESSION_MAX_COUNT || sessions.some(s=>s.turns.length>aiDjLocalMessageCap(s)))throw new Error('Conversation storage limit');
  if(!aiDjStorageCurrent('sessions',expected) || !(await appDurable.writeChecked(STORAGE_KEY,normalizeSessions(sessions))))
    throw new Error('Could not save conversations');
}
// Bulk initial import is never allowed to replace existing sessions from a cached list.
export function saveAiDjSessions(sessions:readonly AiDjSession[],expected=aiDjStorageVersion('sessions')){
  return locked(async()=>{const live=await readUnlocked(true); if(live.length)throw new Error('Use a per-session edit');await writeUnlocked(sessions,expected);});
}
export function assertAiDjSessionCurrent(id:string,base:AiDjSession|undefined){
  return locked(async()=>{const live=await readUnlocked(true); if(!sameAiDjSession(live.find(s=>s.id===id),base)) throw new Error('Conversation changed');});
}
export function mutateAiDjSession(id:string,base:AiDjSession|undefined,next:AiDjSession|undefined,
  expected=aiDjStorageVersion('sessions'),shorten=false):Promise<readonly AiDjSession[]>{
  return locked(async()=>{
    const live=await readUnlocked(true);
    if(!aiDjStorageCurrent('sessions',expected)||!sameAiDjSession(live.find(s=>s.id===id),base)) throw new Error('Conversation changed');
    if(shorten){
      const obsolete=[STORAGE_KEY+'::bak',STORAGE_KEY+'::corrupt'];
      if(id==='legacy-transcript') obsolete.push(AI_DJ_LEGACY_CONVERSATION_KEY+'::bak',AI_DJ_LEGACY_CONVERSATION_KEY+'::corrupt',AI_DJ_LEGACY_CONVERSATION_KEY);
      for(const key of obsolete)if(!(await appDurable.removeChecked(key)))throw new Error('Could not remove obsolete transcript copy');
    }
    const latest=live.filter(s=>s.id!==id);
    if(next){
      if(latest.length>=AI_DJ_SESSION_MAX_COUNT || next.turns.length>aiDjLocalMessageCap(next))throw new Error('Conversation storage limit');
      const revision=globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2));
      latest.unshift({...next,id,revision});
    }
    const normalized=normalizeSessions(latest);await writeUnlocked(normalized,expected);return normalized;
  });
}

export async function clearAiDjSessions():Promise<void>{
  const removeOnly=async()=>{
    for(const base of [STORAGE_KEY,AI_DJ_LEGACY_CONVERSATION_KEY])for(const key of [base+'::bak',base+'::corrupt',base])
      if(!(await appDurable.removeChecked(key)))throw new Error('Could not erase conversations');
  };
  await whileErasingAiDj('sessions',()=>aiDjSessionWritesSupported()?locked(removeOnly):removeOnly());
}

// Turning off the feature must not reopen old recoverable work after it is re-enabled.
// Preserve normal history, music, receipts, and concurrent writer ordering.
export function retireDjGoalCheckpoints(){
  return locked(async()=>{
    const epoch=aiDjStorageVersion('sessions'),sessions=await readUnlocked(true);
    if(!sessions.some(s=>s.goalCheckpoint))return;
    await writeUnlocked(sessions.map(s=>s.goalCheckpoint?{...s,goalCheckpoint:undefined,
      revision:globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))}:s),epoch);
  });
}
