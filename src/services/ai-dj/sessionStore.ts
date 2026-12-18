import {planChatFork} from './transcriptBranch';
import {markForgotten} from './portableFence';
// Durable storage for DJ conversations. Shape and rules live in `sessions.ts`.
//
// Keep the v1 primary and its atomic single-key commit on upgrade. No duplicate
// transcript index, backup restore, count-based eviction or time-based pruning.
import { prepareDjArchive, DJ_ARCHIVE_KEY as STORAGE_KEY, forgetDjArchive, readDjArchive } from './chatArchive';
import { aiDjStorageVersion, aiDjStorageCurrent, whileErasingAiDj } from './erasure';
import { appDurable } from '../storage/store';
import {
  AI_DJ_LEGACY_CONVERSATION_KEY,
  adoptLegacyConversation,
  normalizeSession, normalizeSessions,
  type AiDjSession,
} from './sessions';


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
  if (a===b) return true;
  if (!a || !b || a.id!==b.id || a.revision!==b.revision) return false;
  // Also fence a modified/deleted text or checkpoint carrying an unchanged revision.
  return JSON.stringify(normalizeSession(a))===JSON.stringify(normalizeSession(b));
}
export function onOtherAiDjSessionWrite(listener:()=>void){
  if(typeof window==='undefined'||typeof window.addEventListener!=='function') return ()=>{};
  const cb=(event:StorageEvent)=>{if(event.key===STORAGE_KEY || event.key===null){forgetDjArchive();listener()}};
  window.addEventListener('storage',cb); return ()=>window.removeEventListener('storage',cb);
}

// Old transcript adoption: never clean up before a checked primary commit, and
// never import an obsolete backup. The fixed id makes retries after a crash idempotent.
async function readUnlocked(writeLegacy=true): Promise<readonly AiDjSession[]> {
  const epoch=aiDjStorageVersion('sessions');
  const sessions=await readDjArchive();
  if(!aiDjStorageCurrent('sessions',epoch)) return [];
  const result=await appDurable.read<unknown>(AI_DJ_LEGACY_CONVERSATION_KEY,{
    fallback:undefined,validate:value=>Array.isArray(value),backup:false,primaryOnly:true,
  });
  if(!aiDjStorageCurrent('sessions',epoch))return [];
  if(result.source!=='stored')return sessions;
  const adopted=adoptLegacyConversation(result.value);
  if(!adopted)return sessions;
  const present=sessions.some(s=>s.id===adopted.id);
  const next=present?sessions:normalizeSessions([...sessions,adopted]);
  if(!writeLegacy)return next;
  if(!present)await writeUnlocked(next,epoch);
  // A subsequent read will retry this cleanup, not replace an edited/rewound chat.
  await appDurable.removeChecked(AI_DJ_LEGACY_CONVERSATION_KEY);
  return next;
}

export const loadAiDjSessions = async()=>aiDjSessionWritesSupported()
  ? locked(()=>readUnlocked()) : readUnlocked(false);

export class DjArchiveWriteError extends Error {}
async function writeUnlocked(sessions:readonly AiDjSession[],expected:number) {
  const commit=prepareDjArchive(sessions);
  if(!aiDjStorageCurrent('sessions',expected))throw new Error('Conversation changed');
  await appDurable.writeChecked(STORAGE_KEY,commit.rows).catch(()=>false);
  forgetDjArchive();
  if(!aiDjStorageCurrent('sessions',expected))throw new Error('Conversation changed');
  if(!await commit.confirm().catch(()=>false))throw new DjArchiveWriteError('Could not verify the saved conversation');
  if(!aiDjStorageCurrent('sessions',expected)){forgetDjArchive();throw new Error('Conversation changed');}
  return commit.rows;
}

async function discardObsolete(ids:ReadonlySet<string>){
  const obsolete=[STORAGE_KEY+'::bak',STORAGE_KEY+'::corrupt'];
  if(ids.has('legacy-transcript')) obsolete.push(AI_DJ_LEGACY_CONVERSATION_KEY+'::bak',AI_DJ_LEGACY_CONVERSATION_KEY+'::corrupt',AI_DJ_LEGACY_CONVERSATION_KEY);
  for(const key of obsolete)if(!(await appDurable.removeChecked(key)))throw new Error('Could not remove obsolete transcript copy');
}

/** One lock and one replacement of the freshly read array. A missing, edited or
 * duplicate selection invalidates the whole operation; unrelated new sessions survive. */
export function deleteAiDjSessions(targets:readonly AiDjSession[],expected=aiDjStorageVersion('sessions')):Promise<readonly AiDjSession[]> {
  const selected=targets.slice();
  return locked(async()=>{
    const ids=new Set(selected.map(s=>s.id));
    if(!selected.length||ids.size!==selected.length)throw new Error('Invalid conversation selection');
    const live=await readUnlocked(),byId=new Map(live.map(s=>[s.id,s]));
    if(!aiDjStorageCurrent('sessions',expected)||selected.some(s=>!sameAiDjSession(s,byId.get(s.id))))
      throw new Error('Conversation changed');
    await markForgotten('chats',[...ids]);
    await discardObsolete(ids);
    return writeUnlocked(live.filter(s=>!ids.has(s.id)),expected);
  });
}
// Bulk initial import is never allowed to replace existing sessions from a cached list.
export function saveAiDjSessions(sessions:readonly AiDjSession[],expected=aiDjStorageVersion('sessions')){
  return locked(async()=>{const live=await readUnlocked(); if(live.length)throw new Error('Use a per-session edit');await writeUnlocked(sessions,expected);});
}
export function assertAiDjSessionCurrent(id:string,base:AiDjSession|undefined){
  return locked(async()=>{const live=await readUnlocked(); if(!sameAiDjSession(live.find(s=>s.id===id),base)) throw new Error('Conversation changed');});
}
export function mutateAiDjSession(id:string,base:AiDjSession|undefined,next:AiDjSession|undefined,
  expected=aiDjStorageVersion('sessions'),shorten=false):Promise<readonly AiDjSession[]>{
  return locked(async()=>{
    const live=await readUnlocked();
    if(!aiDjStorageCurrent('sessions',expected)||!sameAiDjSession(live.find(s=>s.id===id),base)) throw new Error('Conversation changed');
    if(!next&&base)await markForgotten('chats',[id]);
    if(shorten||!next)await discardObsolete(new Set([id]));
    const latest=live.filter(s=>s.id!==id);
    if(next){
      const revision=globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2));
      latest.unshift({...next,id,revision});
    }
    return writeUnlocked(latest,expected);
  });
}

export async function clearAiDjSessions():Promise<void>{
  const removeOnly=async()=>{
    const old=await readDjArchive().catch(()=>[]);
    await markForgotten('chats',old.map(s=>s.id));
    forgetDjArchive();
    for(const base of [AI_DJ_LEGACY_CONVERSATION_KEY,STORAGE_KEY])for(const key of [base+'::bak',base+'::corrupt',base])
      if(!(await appDurable.removeChecked(key)))throw new Error('Could not erase conversations');
  };
  await whileErasingAiDj('sessions',()=>aiDjSessionWritesSupported()?locked(removeOnly):removeOnly());
}

// Turning off the feature must not reopen old recoverable work after it is re-enabled.
// Preserve normal history, music, receipts, and concurrent writer ordering.
export function retireDjGoalCheckpoints(){
  return locked(async()=>{
    const epoch=aiDjStorageVersion('sessions'),sessions=await readUnlocked();
    if(!sessions.some(s=>s.goalCheckpoint))return;
    await writeUnlocked(sessions.map(s=>s.goalCheckpoint?{...s,goalCheckpoint:undefined,
      revision:globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))}:s),epoch);
  });
}

/** Only transcript text travels. Never hydrate tool actions, a previous grant,
 * resumable goal, active role or provider context from an external file. */
export function appendImportedChats(base:readonly AiDjSession[],rows:readonly AiDjSession[],guard:()=>void){
  const epoch=aiDjStorageVersion('sessions');
  return locked(async()=>{
    const live=await readUnlocked(false);
    if(!rows.length||!aiDjStorageCurrent('sessions',epoch)||JSON.stringify(live)!==JSON.stringify(base))throw Error('changed');
    const imported=rows.map(({id,title,createdAt,updatedAt,turns})=>{
      if(!/^p28[0-9a-f]{36}$/.test(id)||!turns.length)throw Error('invalid');
      const revision=globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
      return {id,title,createdAt,updatedAt,revision,turns:turns.map(({role,text})=>({role,text,messageOnly:true as const,fromFile:true as const}))};
    });
    guard();
    return writeUnlocked([...live,...imported],epoch);
  });
}

// Re-read the source inside the same lock as the insertion. A stale tab
// cannot resurrect a removed message or overwrite unrelated conversations.
export function forkChat(base:AiDjSession,index:number,vi:boolean,expected:number,active:()=>boolean){
  return locked(async()=>{
    const live=await readUnlocked();
    const source=live.find(s=>s.id===base.id);
    if(!source||!sameAiDjSession(source,base)||!aiDjStorageCurrent('sessions',expected))throw Error('Changed source');
    const fork=planChatFork(source,index,vi);
    if(!fork||!active()||live.some(s=>s.id===fork.session.id))throw Error('Unavailable');
    if(!fork.session.turns.length)return {...fork,rows:live};
    const rows=await writeUnlocked([fork.session,...live],expected);
    return {...fork,rows};
  });
}
