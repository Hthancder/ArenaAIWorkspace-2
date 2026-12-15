import {aiAvailableNow,aiOnlineEpoch,sameAiConnection,onAiOffline} from '../net/aiAvailability';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { onAiDjErase } from './erasure';
import { readAiDjMasterEnabled } from './entryVisibility';
import { musicShareIngress, type IncomingMusicShare } from './musicShareIngress';

export type { IncomingMusicShare } from './musicShareIngress';

export function useSharedMusicInbox(enabled:boolean,networkReady:boolean) {
  const [incoming,setIncoming]=useState<IncomingMusicShare>();
  const wasEnabled=useRef(enabled);
  const inbox=useMemo(()=>musicShareIngress({
    enabled:async()=>{
      const ticket=aiOnlineEpoch();
      return sameAiConnection(ticket)&&await readAiDjMasterEnabled()&&sameAiConnection(ticket);
    }, read:getSharedPayloads, clear:clearSharedPayloads, publish:setIncoming,
  }),[]);
  useEffect(()=>{
    if (Platform.OS!=='ios') return;
    if (wasEnabled.current && !enabled) inbox.reset(true);
    wasEnabled.current=enabled;
  },[inbox,enabled]);
  useEffect(()=>{
    if (Platform.OS!=='ios'||!networkReady) return;
    let mounted=true;
    const initialEpoch=aiOnlineEpoch(), initialOnline=aiAvailableNow();
    let sawUrl=false;
    const disconnect=onAiOffline(()=>inbox.reset(true));
    inbox.foreground(AppState.currentState==='active');
    const foreground=AppState.addEventListener('change',state=>inbox.foreground(state==='active'));
    const erase=onAiDjErase(part=>{if (part==='sessions') inbox.reset(true);});
    const deepLink=Linking.addEventListener('url',event=>{
      sawUrl=true;inbox.signal(event.url,aiAvailableNow());
    });
    void Linking.getInitialURL().then(url=>{
      if(mounted && !sawUrl)inbox.signal(url,initialOnline&&sameAiConnection(initialEpoch));
    },()=>{});
    return ()=>{mounted=false; disconnect(); foreground.remove(); deepLink.remove(); erase(); inbox.reset(false);};
  },[inbox,networkReady]);
  const dismiss=useCallback((id:number)=>inbox.dismiss(id),[inbox]);
  return {incoming:enabled?incoming:undefined,dismiss};
}
