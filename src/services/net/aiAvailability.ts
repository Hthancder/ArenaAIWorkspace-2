// One application-owned connectivity source. No AI endpoint or reachability probe here.
// Unknown connectivity must never open a door, even on the first frame of launch.
import { useSyncExternalStore } from 'react';

type Observer=()=>void;
const views=new Set<Observer>();
const stops=new Set<Observer>();
let connected=false,epoch=0;
const browserDown=()=>typeof window!=='undefined' && typeof navigator!=='undefined' && navigator.onLine===false;
export const aiAvailableNow=()=>connected && !browserDown();
export const aiOnlineEpoch=()=>epoch;
export const sameAiConnection=(id:number)=>id===epoch && aiAvailableNow();
export function observeAiAvailability(view:Observer){
  views.add(view);
  return ()=>{views.delete(view);};
}
export function onAiOffline(stop:Observer){
  stops.add(stop);
  return ()=>{stops.delete(stop);};
}
const unavailable=()=>false;
export const useAiOnline=()=>useSyncExternalStore(observeAiAvailability,aiAvailableNow,unavailable);
export const useAiOnlineEpoch=()=>useSyncExternalStore(observeAiAvailability,aiOnlineEpoch,()=>0);
// Publish *before* enqueuing a React render. Invalidate in-flight owners even for
// an offline→online pair in the same event loop tick. A prior consent or preference
// is not erased or treated as a fresh action on reconnect.
export function publishAiConnection(online:boolean){
  const next=online && !browserDown();
  if(connected===next)return;
  connected=next;
  if(!next){
    ++epoch;
    // A failing listener must not strand any other transfer.
    for(const stop of [...stops])try {stop();}catch {}
  }
  for(const view of [...views])view();
}
