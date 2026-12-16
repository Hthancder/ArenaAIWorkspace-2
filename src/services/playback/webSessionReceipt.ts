// Web AsyncStorage is localStorage: read-after-write does not mean Chromium
// has flushed a handover. Keep one strict transaction, not another queue
// database. The target must still be on the original shelf. Only its pointer,
// an optional sanitized outgoing rotation and predecessor hashes are durable.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Platform} from 'react-native';
import {appDurable} from '../storage/store';
import type {PlaybackSession} from '../storage/storageService';
import {decodeShelf,resolveRotation,type PendingShelf} from './savedSessions';

const ownerKey='@holysic/playback_session_v1',shelfKey='@holysic/manual_sessions_v1';
const store='transfer';
type Anchor={owner:string;prepared:string;shelf:string};
type Receipt=Anchor & {version:1;target:string;index:number;cursor:string;positionSec:number;
  savedAt:number;rotation?:PendingShelf['pendingRotation']};
let anchor:Anchor|undefined;

function supported(){
  try{
    return Platform.OS==='web'&&typeof indexedDB!=='undefined'&&typeof IDBTransaction!=='undefined'&&
      'durability' in IDBTransaction.prototype&&!!globalThis.crypto?.subtle;
  }catch{return false}
}
async function digest(value:string){
  const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(data),b=>b.toString(16).padStart(2,'0')).join('');
}

// A request's onsuccess fires before commit, so only transaction.oncomplete
// counts as success. Never keep a database connection or a live player open.
async function transact(write?:Receipt|null):Promise<Receipt|undefined>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('holysic-session-receipt-v1',1);
    let blocked=false;
    req.onblocked=()=>{blocked=true;reject(Error('busy'))};
    req.onupgradeneeded=()=>req.result.createObjectStore(store);
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>blocked?req.result.close():resolve(req.result);
  });
  try{
    return await new Promise<Receipt|undefined>((resolve,reject)=>{
      const tx=write===undefined?db.transaction(store):
        db.transaction(store,'readwrite',{durability:'strict'});
      const bucket=tx.objectStore(store);
      const get=write===undefined?bucket.get('latest'):undefined;
      if(write===null)bucket.delete('latest');
      else if(write)bucket.put(write,'latest');
      tx.oncomplete=()=>resolve(get?.result);
      tx.onabort=()=>reject(tx.error??Error('disk'));
    });
  }finally{db.close()}
}
export async function forgetReceipt(){
  anchor=undefined;
  if(supported())await transact(null);
}

export async function anchorTransfer(prepared:string){
  anchor=undefined;
  if(!supported())return;
  const [owner,shelf]=await Promise.all([AsyncStorage.getItem(ownerKey),AsyncStorage.getItem(shelfKey)]);
  if(!owner||owner==='null'||!shelf)return;
  const [a,b,c]=await Promise.all([digest(owner),digest(prepared),digest(shelf)]);
  anchor={owner:a,prepared:b,shelf:c};
}

export async function persistTransfer(next:PlaybackSession){
  const source=anchor;
  anchor=undefined;
  if(!supported())return;
  // A deliberately partial queue, forgotten predecessor or a fresh install
  // has no replayable previous pair. Never guess the skipped rows.
  if(!source||!next.savedSessionId||!next.cursor)return forgetReceipt();
  const raw=await AsyncStorage.getItem(shelfKey);
  if(!raw)throw Error('stale');
  const {pendingRotation:rotation,...before}=JSON.parse(raw) as PendingShelf;
  if(rotation?.ticket!==next.rotationTicket||
    await digest(rotation?JSON.stringify(before):raw)!==source.shelf)throw Error('stale');
  const receipt:Receipt={...source,version:1,target:next.savedSessionId,index:next.index,
    cursor:next.cursor,positionSec:next.positionSec,savedAt:next.savedAt,rotation};
  // Also checks the payload against the closed schema prior to persistence.
  checkedOwner(before,receipt);
  await transact(receipt);
}

function checkedOwner(before:Omit<PendingShelf,'pendingRotation'>,r:Receipt){
  if(r.rotation)resolveRotation({...before,pendingRotation:r.rotation},r.rotation.ticket);
  const item=decodeShelf(JSON.stringify(before)).items.find(t=>t.id===r.target);
  if(!item||item.id===r.rotation?.retire||!Number.isInteger(r.index)||
      !r.cursor||item.queue[r.index]?._playerRow?.key!==r.cursor||
      !Number.isFinite(r.positionSec)||r.positionSec<0||!Number.isFinite(r.savedAt))throw Error('stale');
  return {phase:'committed',savedSessionId:item.id,rotationTicket:r.rotation?.ticket,
    queue:item.queue,index:r.index,cursor:r.cursor,positionSec:r.positionSec,savedAt:r.savedAt,
    stopAfterQueue:item.stopAfterQueue,shuffle:item.shuffle,repeat:item.repeat,look:item.look};
}

let boot=true;
// Once per document, before loading the shelf and owner, inside the shelf
// lock. A stale marker cannot override another tab's seek, deletion or edit.
export async function recoverTransfer(){
  if(!boot||!supported())return;
  boot=false;
  const [owner,shelf,settings]=await Promise.all([AsyncStorage.getItem(ownerKey),
    AsyncStorage.getItem(shelfKey),AsyncStorage.getItem('@holysic/preferences_v1')]);
  if(!owner||owner==='null'||!shelf||settings&&JSON.parse(settings)?.resumeQueue===false)return;
  const r=await transact();
  if(r?.version!==1)return;
  const fingerprint=await digest(owner);
  if(fingerprint!==r.owner&&fingerprint!==r.prepared)return;
  const {pendingRotation,...before}=JSON.parse(shelf) as PendingShelf;
  if(pendingRotation&&JSON.stringify(pendingRotation)!==JSON.stringify(r.rotation))return;
  if(await digest(pendingRotation?JSON.stringify(before):shelf)!==r.shelf)return;
  const target=checkedOwner(before,r);
  if(await AsyncStorage.getItem(ownerKey)!==owner||await AsyncStorage.getItem(shelfKey)!==shelf||
      await AsyncStorage.getItem('@holysic/preferences_v1')!==settings)return;
  // Use the existing two-phase owner, never write a rotated shelf on its own.
  // If interrupted here, archive.load still resolves against the prior owner.
  if(r.rotation&&!pendingRotation&&
    !await appDurable.writeChecked(shelfKey,{...before,pendingRotation:r.rotation}))return;
  if(await AsyncStorage.getItem(ownerKey)===owner)await appDurable.writeChecked(ownerKey,target);
}
