// No listening or note bodies leave this device. A preview stores revision
// evidence, not a copy suitable for restoring the listener's deleted data.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {ListeningEvent} from '../../types/music';
import {JOURNAL_PREFIX,parseJournal,type JournalPage} from '../library/journal';
import {eraseReviewedDay,notifyJournalErasure} from '../library/journalStore';
import {photos} from '../library/journalFiles';
import {civilDay,dateForDay,eventTime,shiftDay} from '../library/listeningCalendar';
import {BAK,CORRUPT} from './durable';
import {CUT,HISTORY,JOURNAL_CUT,freshEpoch,historyEpoch,listeningLock,recoverySlot,refreshHistory} from './listeningAccess';
import {appDurable} from './store';

export type Span='all'|'week'|'today';
export type JournalCount={days:number;drafts:number;photos:number;revisions:string};
export type Review={span:Span;plays:number;keys:string;epoch:string;journal?:JournalCount};
export type Erasure={history:boolean;days:number;pendingPhotos:boolean;failed:boolean};

export function countJournal(pages:JournalPage[]):JournalCount{
  const ids=new Set<string>();
  let drafts=0;
  for(const p of pages){
    if(p.draft)drafts++;
    for(const id of [...(p.saved?.photos??[]),...(p.draft?.photos??[])])ids.add(id);
  }
  return {days:pages.length,drafts,photos:ids.size,revisions:JSON.stringify(pages.map(p=>[p.day,p.version]))};
}
async function inspect(span:Span,includeNotes:boolean){
  if(appDurable.isGated(HISTORY))throw Error('listening_loading');
  if(appDurable.isUnreadable(HISTORY))throw Error('listening_unavailable');
  const today=civilDay(new Date()),first=span==='today'?today:shiftDay(today,-6);
  const inside=(day:string)=>span==='all'||(first<=day&&day<=today);
  const epoch=await historyEpoch();
  const original=await AsyncStorage.getItem(HISTORY);
  const events:ListeningEvent[]=JSON.parse(original??'[]');
  if(!Array.isArray(events))throw Error('listening_unavailable');
  const kept:ListeningEvent[]=[],ids:unknown[]=[];
  for(const e of events){
    if(!e||typeof e.id!=='string'||!e.track||!Number.isFinite(e.playedAt))throw Error('listening_unavailable');
    if(inside(eventTime(e).day))ids.push([e.id,e.playedAt,e.track.source,e.track.id]);
    else kept.push(e);
  }
  const review:Review={span,epoch,plays:ids.length,keys:JSON.stringify(ids)};
  const pages:JournalPage[]=[];
  if(includeNotes)try{
    const keys=(await AsyncStorage.getAllKeys()).filter(key=>{
      if(!key.startsWith(JOURNAL_PREFIX))return false;
      const date=key.slice(JOURNAL_PREFIX.length);
      return inside(date)&&dateForDay(date);
    }).sort();
    for(let i=0;i<keys.length;i+=32){
      for(const [key,raw] of await AsyncStorage.multiGet(keys.slice(i,i+32))){
        const page=parseJournal(key.slice(JOURNAL_PREFIX.length),raw);
        if(page.saved||page.draft)pages.push(page);
      }
    }
    review.journal=countJournal(pages);
  }catch{/* A damaged journal can never block erasing history alone. */}
  return {review,kept,pages};
}

export const previewErasure=(span:Span)=>listeningLock(async()=>(await inspect(span,true)).review,true);

export function eraseListening(before:Review,includeNotes:boolean):Promise<Erasure>{
  return listeningLock(async()=>{
    const {review,kept,pages}=await inspect(before.span,includeNotes);
    if(before.epoch!==review.epoch||before.keys!==review.keys||
      (includeNotes&&(!before.journal||!review.journal||before.journal.revisions!==review.journal.revisions)))
      throw Error('listening_changed');
    const result:Erasure={history:false,days:0,pendingPhotos:false,failed:false};
    try{
      if(review.plays){
        // Change the generation before the primary write. A crash between the
        // two leaves the current primary untouched, never an old recovery path.
        const epoch=freshEpoch();
        await AsyncStorage.setItem(CUT,epoch);
        if(await historyEpoch()!==epoch)throw Error('listening_cut');
        // Retry also sweeps abandoned generations from interrupted erasures.
        const oldSlots=(await AsyncStorage.getAllKeys()).filter(k=>k.startsWith(BAK(HISTORY)+':'));
        for(const key of [BAK(HISTORY),...oldSlots,CORRUPT(HISTORY)]){
          await AsyncStorage.removeItem(key);
          if(await AsyncStorage.getItem(key)!==null)throw Error('listening_stale_copy');
        }
        const data=JSON.stringify(kept);
        await AsyncStorage.setItem(HISTORY,data);
        if(await AsyncStorage.getItem(HISTORY)!==data)throw Error('listening_write');
        result.history=true;
        if(kept.length)await appDurable.snapshot([{key:HISTORY,backupKey:recoverySlot(epoch),validate:Array.isArray}]);
      }
      if(includeNotes&&pages.length){
        const cut=freshEpoch();
        await AsyncStorage.setItem(JOURNAL_CUT,cut);
        if(await AsyncStorage.getItem(JOURNAL_CUT)!==cut)throw Error('journal_cut');
        for(const page of pages){
          await eraseReviewedDay(page);
          result.days++;
        }
        if(review.journal?.photos){
          const erased=new Set(pages.map(p=>p.day));
          try{result.pendingPhotos=(await photos.pendingDays()).some(d=>erased.has(d));}
          catch{result.pendingPhotos=true;}
        }
      }
    }catch{result.failed=true;}
    finally{
      if(review.plays)refreshHistory();
      if(result.days)notifyJournalErasure();
    }
    return result;
  },true);
}
