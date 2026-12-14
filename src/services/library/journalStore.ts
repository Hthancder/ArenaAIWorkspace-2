import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {createJournal,JOURNAL_PREFIX,parseJournal,type JournalIndex} from './journal';
import {photos} from './journalFiles';
import {dateForDay} from './listeningCalendar';

const LAST='@holysic/journal_last_day_v1';
export const journal=createJournal(AsyncStorage,async (key,work)=>{
  if(Platform.OS!=='web')return work();
  if(typeof navigator==='undefined'||!navigator.locks?.request)throw Error('journal_lock_unavailable');
  return navigator.locks.request(key,{mode:'exclusive'},work);
},Date.now,photos);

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
