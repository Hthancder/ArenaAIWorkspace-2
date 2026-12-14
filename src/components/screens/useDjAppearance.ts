import AsyncStorage from '@react-native-async-storage/async-storage';
import {useEffect,useSyncExternalStore} from 'react';
import {AccessibilityInfo,AppState,Platform} from 'react-native';

// Presentation, not provider configuration: no key re-entry, no change to
// transport, request/receipt authority, data sharing or response deadlines.
const key='@holysic/dj_appearance_v1';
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
export async function setDjAppearance(patch:Partial<Appearance>){
  if(!state.ready||state.saving)return;
  const next={mascot:state.mascot,reveal:state.reveal,...patch};
  notify({saving:true,failed:false});
  try{await AsyncStorage.setItem(key,JSON.stringify(next));notify({...next,saving:false});}
  catch{notify({saving:false,failed:true});}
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
let reader=Platform.OS!=='web';
function subscribeReader(fn:()=>void){
  if(Platform.OS==='web')return ()=>{};
  let valid=true;
  const set=(v:boolean)=>{if(valid){reader=v;fn();}};
  const sub=AccessibilityInfo.addEventListener('screenReaderChanged',set);
  void AccessibilityInfo.isScreenReaderEnabled().then(set,()=>set(true));
  return ()=>{valid=false;sub.remove();};
}
const readerState=()=>reader;
export function useDjScreenReader(){return useSyncExternalStore(subscribeReader,readerState,readerState);}
