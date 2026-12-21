// One radio state for the player and the AI lifecycle. Playback keeps its optimistic
// native startup; AI waits for a positive system signal. No provider/URL is probed.
import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { publishAiConnection } from './aiAvailability';

// This release of iOS NetInfo reports SCNetworkReachability as isConnected,
// then synthesizes isInternetReachable via periodic HTTP requests. Suppress that
// fallback globally (the MV module only reads the interface type). No Google
// ping on launch, foreground, or Wi-Fi changes. Web uses browser signals below.
if(Platform.OS==='ios'||Platform.OS==='web')NetInfo.configure({reachabilityShouldRun:()=>false});
const browserState=()=>typeof navigator==='undefined'||typeof navigator.onLine!=='boolean'?null:navigator.onLine;
export function useConnectivity() {
  const [online,setOnline]=useState<boolean|null>(()=>Platform.OS==='web'?browserState():null);
  useEffect(()=>{
    let active=true;
    const deliver=(next:boolean|null)=>{
      if(!active)return;
      publishAiConnection(next===true);
      if(next!==null)setOnline(next);
    };
    let detach:()=>void;
    if(Platform.OS==='web' && typeof window!=='undefined'){
      // NetInfo web can miss changes and its reachability fallback can initiate a
      // separate network request. Use the browser's own link events instead.
      const refresh=()=>deliver(browserState());
      const down=()=>deliver(false);
      const up=()=>deliver(browserState()!==false);
      window.addEventListener('online',up);
      window.addEventListener('offline',down);
      window.addEventListener('pageshow',refresh);
      document.addEventListener('visibilitychange',refresh);
      refresh();
      detach=()=>{
        window.removeEventListener('online',up);
        window.removeEventListener('offline',down);
        window.removeEventListener('pageshow',refresh);
        document.removeEventListener('visibilitychange',refresh);
      };
    }else{
      const stop=NetInfo.addEventListener(s=>{
        if(Platform.OS==='ios'){
          // With fallback disabled, NetInfo's JS-only isInternetReachable is
          // always false on iOS, even when the native route is connected.
          deliver(s.type==='unknown'?null:s.type==='none'?false:s.isConnected);
        }else if(s.isConnected===false || s.isInternetReachable===false)deliver(false);
        else deliver(s.isConnected===true || s.isInternetReachable===true ? true : null);
      });
      const state=AppState.addEventListener('change',event=>{
        if(event==='active' && Platform.OS==='ios')void NetInfo.refresh().catch(()=>{});
      });
      detach=()=>{state.remove();stop();};
    }
    return ()=>{active=false;detach();publishAiConnection(false);};
  },[]);
  return {isOnline:online!==false,networkReady:online!==null};
}
