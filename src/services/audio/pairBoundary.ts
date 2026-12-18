import {AppState,Platform} from 'react-native';
import {HolySicAudioSessionModule as bridge} from '../../../modules/holysic-audio-session';

export type PairBoundaryLoss = 'output-changed' | 'left';

export function pairForeground() {
  return (!AppState.currentState || AppState.currentState==='active') &&
    (typeof document==='undefined' || !document.hidden);
}

/** Opaque counter, never the route's name, UID or list of audio devices. */
export function pairOutputStamp():number|undefined {
  if(Platform.OS!=='ios')return;
  try {
    const value=bridge?.scheduledAudioState?.().outputEpoch;
    return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:undefined;
  } catch{return}
}

/** Verify user-directed return against the current route, never activate it. */
export function pairOutputCanResume(){
  if(!pairForeground())return false;
  if(Platform.OS!=='ios')return true;
  try{
    const s=bridge?.scheduledAudioState?.();
    return !!s&&!s.interrupted&&s.hasOutput&&s.volume>0;
  }catch{return false}
}

/** Observe only events the platform already exposes. No device enumeration,
 * microphone permission, output picker, audio routing or auto-resume. */
export function watchPairBoundary(lose:(why:PairBoundaryLoss)=>void) {
  const leave=()=>lose('left');
  const hidden=()=>{if(document.hidden)leave()};
  const moved=()=>lose('output-changed');
  const state=AppState.addEventListener('change',value=>{if(value!=='active')leave()});
  if(Platform.OS==='web'&&typeof window!=='undefined'&&typeof document!=='undefined'){
    const devices=typeof navigator==='undefined'?undefined:navigator.mediaDevices;
    document.addEventListener('visibilitychange',hidden);
    window.addEventListener('pagehide',leave);
    devices?.addEventListener?.('devicechange',moved);
    return ()=>{
      state.remove();
      document.removeEventListener('visibilitychange',hidden);
      window.removeEventListener('pagehide',leave);
      devices?.removeEventListener?.('devicechange',moved);
    };
  }
  let output=pairOutputStamp();
  let listener:{remove:()=>void}|undefined;
  try{
    if(Platform.OS==='ios')listener=bridge?.addListener('onRouteChange',()=>{
      const next=pairOutputStamp();
      // A notification can arrive before the native observer increments its epoch.
      // The native loan independently mutes active output, and resume rechecks current route.
      if(next===undefined||next!==output)moved();
      output=next;
    });
  }catch{/* Older builds still have the native loan revocation, if supported. */}
  return ()=>{state.remove();listener?.remove()};
}
