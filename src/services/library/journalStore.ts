import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {createJournal,JOURNAL_PREFIX,parseJournal,JournalConflict,type JournalIndex,type JournalPage} from './journal';
import {JOURNAL_CUT,listeningLock} from '../storage/listeningAccess';
import {photos} from './journalFiles';
import {dateForDay} from './listeningCalendar';

const LAST='@holysic/journal_last_day_v1';
const pages=createJournal(AsyncStorage,async (key,work)=>{
  if(Platform.OS!=='web')return work();
  if(typeof navigator==='undefined'||!navigator.locks?.request)throw Error('journal_lock_unavailable');
  return navigator.locks.request(key,{mode:'exclusive'},work);
},Date.now,photos);

// Day revisions fence saved pages. A generation also protects a tab that
// started a delayed edit on a completely blank (therefore keyless) day.
const blankReads=new WeakMap<JournalPage,string|null>();
async function readDay(day:string){
  const page=await pages.read(day);
  if(!page.saved&&!page.draft)blankReads.set(page,await AsyncStorage.getItem(JOURNAL_CUT));
  return page;
}
export const journal:typeof pages={
  read:day=>listeningLock(()=>readDay(day)),
  change:(before,action,current)=>listeningLock(async()=>{
    const blank=!before.saved&&!before.draft;
    const cut=blank?await AsyncStorage.getItem(JOURNAL_CUT):null;
    if(blank&&(blankReads.get(before)??null)!==cut)throw new JournalConflict(await readDay(before.day));
    const next=await pages.change(before,action,current);
    if(next&&!next.saved&&!next.draft)blankReads.set(next,blank?cut:await AsyncStorage.getItem(JOURNAL_CUT));
    return next;
  },true),
  collect:day=>listeningLock(()=>pages.collect(day),true),
};

// Only called under the listening lock, after checking every displayed revision.
// Keep day tombstones instead of removing keys. Interrupted photo cleanup has
// its own write-ahead marker and can be retried without restoring any text.
export async function eraseReviewedDay(before:JournalPage){
  return pages.change(before,{type:'delete'});
}

/** Finish interrupted file writes/cleanup. Each day is re-read under the same
 * exclusive lock as writers. Never reconstruct a note from detached image bytes. */
export async function reconcilePictures(){
  let failed=false;
  for(const day of await photos.pendingDays()){
    try{await journal.collect(day);}catch{failed=true;}
  }
  if(failed)throw Error('photo_cleanup');
}

export const lastJournalDay=async(today:string)=>{
  const last=await AsyncStorage.getItem(LAST);
  return last&&dateForDay(last)&&last<=today?last:today;
};
let navigation=Promise.resolve();
export function rememberDay(day:string){
  // This is only navigation, not a receipt for a saved note.
  navigation=navigation.then(()=>AsyncStorage.setItem(LAST,day)).catch(()=>{});
}
// Library tabs can stay mounted behind Settings. Invalidate their private
// previews even on this device, where storage events do not fire.
const erased=new Set<()=>void>();
export function notifyJournalErasure(){for(const fn of erased)fn();}
export function onJournalErasure(fn:()=>void){
  erased.add(fn);
  const changed=(e:StorageEvent)=>{if(e.key===JOURNAL_CUT)fn();};
  if(Platform.OS==='web')window.addEventListener('storage',changed);
  return ()=>{
    erased.delete(fn);
    if(Platform.OS==='web')window.removeEventListener('storage',changed);
  };
}
export function watchJournal(onChange:()=>void) {
  const changed=(e:StorageEvent)=>{if(!e.key||e.key.startsWith(JOURNAL_PREFIX))onChange();};
  if(Platform.OS==='web')window.addEventListener('storage',changed);
  return ()=>{if(Platform.OS==='web')window.removeEventListener('storage',changed);};
}
/** No persisted text index. Read only the visible month unless the listener is searching. */
export async function savedPages(month:string,stillHere:()=>boolean) {
  const keys=(await AsyncStorage.getAllKeys()).filter(k=>k.startsWith(JOURNAL_PREFIX+month)&&dateForDay(k.slice(JOURNAL_PREFIX.length)));
  const pages:JournalIndex=new Map();
  let incomplete=false;
  for(let i=0;i<keys.length&&stillHere();i+=32){
    const chunk=await AsyncStorage.multiGet(keys.slice(i,i+32));
    for(const [key,raw] of chunk){
      const day=key.slice(JOURNAL_PREFIX.length);
      try{
        const {saved}=parseJournal(day,raw);
        if(saved)pages.set(day,saved);
      }catch{incomplete=true;}
    }
  }
  return {pages,incomplete};
}
