import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { onAiDjErase } from './erasure';
import { readAiDjMasterEnabled } from './entryVisibility';
import { musicShareIngress, type IncomingMusicShare } from './musicShareIngress';

export type { IncomingMusicShare } from './musicShareIngress';

export function useSharedMusicInbox(enabled:boolean) {
  const [incoming,setIncoming]=useState<IncomingMusicShare>();
  const wasEnabled=useRef(enabled);
  const inbox=useMemo(()=>musicShareIngress({
    enabled:readAiDjMasterEnabled, read:getSharedPayloads, clear:clearSharedPayloads, publish:setIncoming,
  }),[]);
  useEffect(()=>{
    if (Platform.OS!=='ios') return;
    if (wasEnabled.current && !enabled) inbox.reset(true);
    wasEnabled.current=enabled;
  },[inbox,enabled]);
  useEffect(()=>{
    if (Platform.OS!=='ios') return;
    let mounted=true;
    inbox.foreground(AppState.currentState==='active');
    const foreground=AppState.addEventListener('change',state=>inbox.foreground(state==='active'));
    const erase=onAiDjErase(part=>{if (part==='sessions') inbox.reset(true);});
    const deepLink=Linking.addEventListener('url',event=>inbox.signal(event.url));
    void Linking.getInitialURL().then(url=>{if (mounted) inbox.signal(url);},()=>{});
    return ()=>{mounted=false; foreground.remove(); deepLink.remove(); erase(); inbox.reset(false);};
  },[inbox]);
  const dismiss=useCallback((id:number)=>inbox.dismiss(id),[inbox]);
  return {incoming:enabled?incoming:undefined,dismiss};
}
