// The history primary, rolling recovery copy, boot repair and queued playback
// snapshots must agree about the last explicit erasure. Keep the primary array
// compatible with day replay and DJ. Never use a clock as the generation.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Platform} from 'react-native';
import {BAK} from './durable';
import type {ListeningEvent} from '../../types/music';

export const HISTORY='@holysic/history_v1';
export const CUT='@holysic/history_clear_v1';
export const JOURNAL_CUT='@holysic/journal_clear_v1';
export type ListeningSnapshot={events:ListeningEvent[]; epoch:string};

let queue:Promise<unknown>=Promise.resolve();
export function listeningLock<T>(work:()=>Promise<T>,strict=false):Promise<T>{
  const next=queue.then(async():Promise<T>=>{
    if(Platform.OS==='web'){
      if(typeof navigator!=='undefined'&&navigator.locks?.request)
        return await navigator.locks.request('holysic-listening-v1',{mode:'exclusive'},work);
      if(strict)throw Error('listening_lock');
    }
    return work();
  });
  queue=next.catch(()=>undefined);
  return next;
}
export const flushListening=async()=>{await queue;};
export const historyEpoch=async()=>await AsyncStorage.getItem(CUT)??'';
export const recoverySlot=(epoch:string)=>BAK(HISTORY)+(epoch?':'+epoch:'');
export const freshEpoch=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);

const listeners=new Set<()=>void>();
export function refreshHistory(){
  for(const fn of listeners)fn();
}
export function watchErasure(fn:()=>void){
  const changed=(e:StorageEvent)=>{if(!e.key||e.key===CUT)fn();};
  listeners.add(fn);
  if(Platform.OS==='web')window.addEventListener('storage',changed);
  return ()=>{
    listeners.delete(fn);
    if(Platform.OS==='web')window.removeEventListener('storage',changed);
  };
}
