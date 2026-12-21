import AsyncStorage from '@react-native-async-storage/async-storage';
import {useSyncExternalStore} from 'react';
import {Platform} from 'react-native';
import {appDurable} from '../storage/store';
import {decodeControls,defaultControls,mergeControls,type Book,type Controls,type Group} from './handedness';

const key='@holysic/handedness_v1';
let state:{value:Book;ready:boolean;error:boolean}={value:defaultControls,ready:false,error:false};
const listeners=new Set<()=>void>();
function publish(value:Book,error=false){
  if(state.ready&&state.error===error&&JSON.stringify(value)===JSON.stringify(state.value))return;
  state={value,ready:true,error};listeners.forEach(f=>f());
}
const read=async()=>decodeControls(await AsyncStorage.getItem(key));
let tail=Promise.resolve();
function enqueue<T>(run:()=>Promise<T>){
  const result=tail.then(run);tail=result.then(()=>{},()=>{});return result;
}
export const reloadControls=()=>enqueue(async()=>{
  try{publish(await read());}catch{publish(state.value,true);}
});
const external=(e:StorageEvent)=>{if(e.key===null||e.key===key)void reloadControls();};
function subscribe(f:()=>void){
  if(!listeners.size){
    void reloadControls();
    if(Platform.OS==='web'&&typeof window!=='undefined')window.addEventListener('storage',external);
  }
  listeners.add(f);
  return ()=>{
    listeners.delete(f);
    if(!listeners.size&&Platform.OS==='web'&&typeof window!=='undefined')window.removeEventListener('storage',external);
  };
}
const snapshot=()=>state;
const slotSnapshot=()=>state.value.slots;
export const useHandedness=()=>useSyncExternalStore(subscribe,snapshot,snapshot);
export const useSwipeSlots=()=>useSyncExternalStore(subscribe,slotSnapshot,slotSnapshot);

type Result={ok:true}|{ok:false;fresh?:Book;conflicts?:Group[]};
export function saveControls(base:Book,want:Controls):Promise<Result>{
  async function commit():Promise<Result>{
    const fresh=await read();
    const {next,conflicts}=mergeControls(base,want,fresh);
    if(conflicts.length){publish(fresh);return {ok:false,fresh,conflicts};}
    if(next.revision!==fresh.revision){
      if(!await appDurable.writeChecked(key,next))return {ok:false};
      if(JSON.stringify(await read())!==JSON.stringify(next))return {ok:false};
    }
    publish(next);return {ok:true};
  }
  return enqueue(async():Promise<Result>=>{
    try{
      if(Platform.OS!=='web')return await commit();
      if(!navigator.locks?.request)return {ok:false};
      return await navigator.locks.request(key,{mode:'exclusive'},commit);
    }catch{return {ok:false};}
  });
}
