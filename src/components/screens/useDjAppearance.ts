import AsyncStorage from '@react-native-async-storage/async-storage';
import {useEffect,useSyncExternalStore} from 'react';
import {AccessibilityInfo,AppState,Platform} from 'react-native';

// Presentation, not provider configuration: no key re-entry, no change to
// transport, request/receipt authority, data sharing or response deadlines.
export const APPEARANCE_KEY='@holysic/dj_appearance_v1';
const key=APPEARANCE_KEY;
type Appearance={mascot:boolean;reveal:boolean};
let state={mascot:true,reveal:false,ready:false,saving:false,failed:false};
const subs=new Set<()=>void>();
const notify=(partial:Partial<typeof state>)=>{
  state={...state,...partial};subs.forEach(f=>f());
};
const subscribe=(fn:()=>void)=>{subs.add(fn);return ()=>{subs.delete(fn);};};
const get=()=>state;
function load(raw:string|null){
  try{
    const parsed=JSON.parse(raw??'{}');
    notify({mascot:parsed?.mascot!==false,reveal:parsed?.reveal===true,ready:true,failed:false});
  }catch{notify({ready:true,failed:true});}
}
let loading=false;
function changed(e:StorageEvent){if((e.key===key||e.key===null)&&!state.saving)load(e.newValue);}
export function useDjAppearance(){
  const appearance=useSyncExternalStore(subscribe,get,get);
  useEffect(()=>{
    if(!loading&&!state.ready){
      loading=true;
      void AsyncStorage.getItem(key).then(v=>{if(!state.ready)load(v);},()=>notify({ready:true,failed:true}));
    }
    if(typeof document==='undefined')return;
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);
  return appearance;
}
export async function readDjAppearance():Promise<Appearance>{
  const data=JSON.parse(await AsyncStorage.getItem(key)??'{}');
  if(!data||Array.isArray(data)||typeof data!=='object'||['mascot','reveal'].some(k=>k in data&&typeof data[k]!=='boolean'))
    throw Error('Invalid Miu appearance');
  return {mascot:data.mascot!==false,reveal:data.reveal===true};
}
export async function setDjAppearance(patch:Partial<Appearance>,review?:{base:Appearance;guard:()=>void}){
  if(!state.ready||state.saving){if(review)throw Error('changed');return;}
  notify({saving:true,failed:false});
  const apply=async()=>{
    const latest=await readDjAppearance();
    if(review&&JSON.stringify(review.base)!==JSON.stringify(latest))throw Error('changed');
    const next={...latest,...patch};
    review?.guard();
    await AsyncStorage.setItem(key,JSON.stringify(next));
    notify({...next,saving:false});
  };
  try{
    if(Platform.OS==='web'&&typeof navigator!=='undefined'&&navigator.locks?.request)
      await navigator.locks.request(key,apply);
    else if(Platform.OS==='web'&&review)throw Error('changed');
    else await apply();
  }catch(e){notify({saving:false,failed:true});if(review)throw e;}
}

// RN Web and native use different visibility signals. Drop local reveal on
// hiding instead of replaying it the next time the listener returns.
function active(){
  return (AppState.currentState==null||AppState.currentState==='active')&&
    (typeof document==='undefined'||!document.hidden);
}
function watch(fn:()=>void){
  const sub=AppState.addEventListener('change',fn);
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',fn);
  return ()=>{sub.remove();if(typeof document!=='undefined')document.removeEventListener('visibilitychange',fn);};
}
export function useDjForeground(){return useSyncExternalStore(watch,active,active);}
// RN Web's isScreenReaderEnabled() always resolves true. Web instead
// exposes one stable complete accessible label while revealing visually.
// A pending first query isn't a positive result. Share one observer so
// several freshly mounted rows can't race one another or undo a later event.
let reader:boolean|undefined=Platform.OS==='web'?false:undefined;
const readerListeners=new Set<()=>void>();
let unwatch:(()=>void)|undefined;
function subscribeReader(fn:()=>void){
  if(Platform.OS==='web')return ()=>{};
  readerListeners.add(fn);
  if(!unwatch){
    let alive=true,event=false;
    const publish=(v:boolean)=>{
      if(!alive||reader===v)return;
      reader=v;readerListeners.forEach(listener=>listener());
    };
    const sub=AccessibilityInfo.addEventListener('screenReaderChanged',v=>{event=true;publish(v);});
    void AccessibilityInfo.isScreenReaderEnabled().then(v=>{if(!event)publish(v);},()=>{if(!event)publish(true);});
    unwatch=()=>{alive=false;sub.remove();reader=undefined;};
  }
  return ()=>{
    readerListeners.delete(fn);
    if(!readerListeners.size){unwatch?.();unwatch=undefined;}
  };
}
const readerState=()=>reader;
export function useDjReaderState(){return useSyncExternalStore(subscribeReader,readerState,readerState);}
export function useDjScreenReader(){return useDjReaderState()!==false;}
