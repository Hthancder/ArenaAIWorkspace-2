import AsyncStorage from '@react-native-async-storage/async-storage';
import {useEffect,useSyncExternalStore} from 'react';
import {LocalLibrary} from '../local/localLibrary';
import {appDurable} from '../storage/store';
import type {Track} from '../../types/music';
import {remapShelf,resumeOwner,advanceSaved,archive,keepOutgoing,type Capture,type Saved,type Shelf} from './savedSessions';
import {recoverTransfer,forgetReceipt} from './webSessionReceipt';
import {onQueueReplacement,queueWork} from './queueReplacement';

const key='@holysic/manual_sessions_v1';
const db=archive(()=>AsyncStorage.getItem(key),v=>appDurable.writeChecked(key,v),async()=>{
  const raw=await AsyncStorage.getItem('@holysic/playback_session_v1');
  const owner=raw&&JSON.parse(raw);
  return owner?.phase==='committed'?owner.rotationTicket:undefined;
});
// Coordinate shelf reads and writes in web tabs. A renderer crash releases
// this lock; the next reader resolves any pending rotation against its receipt.
async function exclusive<T>(f:()=>Promise<T>):Promise<T>{
  const locks=typeof navigator==='undefined'?undefined:navigator.locks;
  if(!locks?.request)return f();
  return await locks.request(key,{mode:'exclusive'},f);
}
let unresolved=false;
export const shelfNeedsRecovery=()=>unresolved;
let staging=false;
export async function stageKeep(book:Shelf,next:Shelf,item:Saved){
  if(pending||staging||unresolved)throw Error('busy');
  staging=true;
  // Hold the tab lock across the write of the separate playback receipt.
  let release!:()=>void;
  const finished=new Promise<void>(resolve=>{release=resolve});
  return new Promise<{ticket:string;settle:(committed:boolean)=>Promise<void>}>((resolve,reject)=>{
    void exclusive(async()=>{
      try{
        await LocalLibrary.attest(item.queue);
        const op=await db.stage(book,next,item);
        resolve({ticket:op.ticket,async settle(committed){
          try{
            const saved=await op.settle(committed);
            if(committed)emit({book:saved});
          }catch(e){
            unresolved=true;
            emit({failed:true,book:undefined});
            throw e;
          }finally{release()}
        }});
        await finished;
      }finally{staging=false}
    }).catch(e=>{staging=false;reject(e)});
  });
}
const listeners=new Set<()=>void>();
const subscribe=(f:()=>void)=>{listeners.add(f);return ()=>{listeners.delete(f)}};
let state:{book?:Shelf;active?:string;failed?:boolean}={};
const get=()=>state;
function emit(change:Partial<typeof state>){
  state={...state,...change};
  listeners.forEach(f=>f());
}
export function bindSaved(id?:string){emit({active:id})}
export const activeSavedId=()=>state.active;
const manualListeners=new Set<()=>void>();
export function onManualSave(f:()=>void){
  manualListeners.add(f);
  return ()=>{manualListeners.delete(f)};
}
let forgotten=false;
export const isPlaybackForgotten=()=>forgotten;
export async function forgetPlayback(clear:()=>Promise<boolean>){
  forgotten=true;
  if(!await clear()){forgotten=false;throw Error('disk')}
}
export function bindManualSave(id:string){
  forgotten=false;
  bindSaved(id);
  manualListeners.forEach(f=>f());
}
onQueueReplacement(()=>{forgotten=false;bindSaved()});
let pending=false;
let loading:Promise<void>|undefined;
export function refreshShelf(){
  if(!loading)loading=loadBook().finally(()=>{loading=undefined});
  return loading;
}
async function loadBook(){
  if(pending)return;
  pending=true;
  try{
    const book=await exclusive(async()=>{
      // A corrupt/unsupported optional web receipt cannot hide a good shelf.
      await recoverTransfer().catch(()=>{});
      return db.load();
    });
    unresolved=false;
    emit({book,failed:false,active:book.items.find(x=>x.id===state.active)?.id});
  }catch{
    try{if(JSON.parse(await AsyncStorage.getItem(key)??'null')?.pendingRotation)unresolved=true}catch{}
    emit({book:undefined,failed:true})
  }
  finally{pending=false}
}
const legacyVisibility=()=>!state.book?.hidden;
export function useLegacySessionVisibility(){
  return useSyncExternalStore(subscribe,legacyVisibility,legacyVisibility);
}
export function useShelf(){
  const s=useSyncExternalStore(subscribe,get,get);
  useEffect(()=>{if(!state.book&&!state.failed)void refreshShelf()},[]);
  return s;
}
let writing:Promise<void>|undefined;
export async function changeShelf(book:Shelf,next:Shelf){
  if(pending||staging)throw Error('busy');
  // Stop an in-flight decision before the asynchronous write. A cursor
  // checkpoint, rename, pin or change to another slot is not a revocation.
  const attached=book.items.find(x=>x.id===state.active);
  const replacing=attached&&next.items.find(x=>x.id===attached.id)?.queue!==attached.queue;
  const release=replacing?queueWork.hold():undefined;
  try{writing=writeBook(book,next);await writing}
  finally{writing=undefined;release?.()}
}
async function writeBook(book:Shelf,next:Shelf){
  if(pending)throw Error('busy');
  pending=true;
  try{
    const saved=await exclusive(async()=>{
      if(book.autoKeep&&!next.autoKeep||
          book.items.some(s=>!next.items.some(n=>n.id===s.id&&n.queue===s.queue))){
        await db.checked(book);
        await forgetReceipt();
      }
      return db.update(book,next);
    });
    emit({book:saved,active:saved.items.find(x=>x.id===state.active)?.id});
  }finally{pending=false}
}
export async function verifyShelf(book:Shelf){
  if(pending)throw Error('busy');
  await db.checked(book);
  if(pending||state.book!==book)throw Error('stale');
}

export const currentShelf=()=>pending?undefined:state.book;

let panels=0;
export function holdProgress(){
  panels++;
  return ()=>{panels--};
}

export async function updateLinked(c:Capture,remember:boolean){
  const book=currentShelf();
  if(!book||!state.active||panels)return;
  const next=advanceSaved(book,state.active,c,remember);
  if(next!==book)await changeShelf(book,next);
}

// Capture before switching (including provisional links). Write only once
// playback actually starts. Forgetting the shelf invalidates the old ticket.
export function planReplacement(c:Capture,remember:boolean){
  const book=currentShelf(),id=state.active;
  if(!book||!remember||forgotten||(!book.autoKeep&&!id))return;
  return async (stillAllowed:boolean)=>{
    if(!stillAllowed||currentShelf()!==book)return;
    if(book.autoKeep){
      const {next,item}=keepOutgoing(book,c,id,true);
      await LocalLibrary.attest(item.queue);
      if(currentShelf()===book&&!forgotten)await changeShelf(book,next);
    }else{
      const next=advanceSaved(book,id,c,true);
      if(next!==book)await changeShelf(book,next);
    }
  };
}

export async function recoverSavedOwner(id:unknown,queue:Track[],index:number,cursor?:string){
  if(!id)return;
  if(!state.book)await refreshShelf();
  return resumeOwner(currentShelf(),id,queue,index,cursor);
}

// Serialize consecutive renames (A → B → C) with saves already in flight.
// Never retry a write against stale bytes from another window.
let renaming=Promise.resolve();
export function applyLocalMoves(map:Record<string,Track>){
  const moves=new Map(Object.entries(map).filter(([id,t])=>t.source==='local'&&(id!==t.id||!!t.localIdentity)));
  if(!moves.size)return Promise.resolve();
  const task=renaming.then(async()=>{
    if(!state.book)await refreshShelf();
    if(writing)await writing;
    const book=currentShelf();
    if(!book)throw Error('busy');
    const next=remapShelf(book,moves);
    if(next!==book)await changeShelf(book,next);
  });
  renaming=task.catch(()=>{});
  return task;
}

// Web storage events are delivered only to *other* documents. Keep the
// player alive if another window forgets its saved reference.
export function watchSavedRemoval(){
  if(typeof window==='undefined'||!window.addEventListener)return;
  const changed=(e:StorageEvent)=>{
    if(!state.active||(e.key!==key&&e.key!==null))return;
    try{
      const value=e.newValue&&JSON.parse(e.newValue);
      if(value?.items?.some((s:Saved)=>s.id===state.active))return;
    }catch{/* unreadable references are no longer authoritative */}
    queueWork.invalidate();
    bindSaved();
    void refreshShelf();
  };
  window.addEventListener('storage',changed);
  return ()=>window.removeEventListener('storage',changed);
}
