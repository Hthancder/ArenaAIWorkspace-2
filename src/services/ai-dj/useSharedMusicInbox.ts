import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { prepareSharedMusicText, type SharedMusicDraft } from './sharedMusic';

export type IncomingMusicShare = SharedMusicDraft & {id:number};
const MAX_PENDING = 5;

export function useSharedMusicInbox() {
  const [inbox,setInbox]=useState<IncomingMusicShare[]>([]);
  const live=useRef(inbox);
  const serial=useRef(0);
  const accepted=useRef<string|undefined>(undefined);
  const read=useCallback(()=>{
    if (Platform.OS!=='ios' || AppState.currentState==='background' || live.current.length>=MAX_PENDING) return;
    try {
      // The resolved API can fetch shared URLs. Read only the raw on-device payloads.
      const raw=getSharedPayloads();
      if(!raw.length){accepted.current=undefined;return;}
      const lines=raw.filter(item=>item.shareType==='text'&&typeof item.value==='string')
        .slice(0,12).map(item=>item.value.slice(0,4000));
      const draft=prepareSharedMusicText(lines.join('\n\n'));
      const omitted=draft.omitted||raw.length!==lines.length;
      const signature=JSON.stringify([draft.text,draft.trimmed,omitted]);
      if(accepted.current!==signature){
        accepted.current=signature;
        live.current=[...live.current,{...draft,omitted,id:++serial.current}];
        setInbox(live.current);
      }
      clearSharedPayloads();
      accepted.current=undefined;
    }catch{ /* Missing native extension support leaves manual paste available. */ }
  },[]);
  useEffect(()=>{
    if(Platform.OS!=='ios')return;
    let mounted=true;
    let awaitingForeground=false;
    const fromShare=(url:string|null)=>{
      if(!mounted||!url||!/^holysic:\/\/expo-sharing\/?$/i.test(url))return;
      awaitingForeground=AppState.currentState==='background';
      if(!awaitingForeground)read();
    };
    const foreground=AppState.addEventListener('change',state=>{
      if(state==='active'&&awaitingForeground){awaitingForeground=false;read();}
    });
    const deepLink=Linking.addEventListener('url',event=>fromShare(event.url));
    void Linking.getInitialURL().then(fromShare,()=>{});
    return()=>{mounted=false;foreground.remove();deepLink.remove();};
  },[read]);
  const dismiss=useCallback((id:number)=>{
    live.current=live.current.filter(item=>item.id!==id);
    setInbox(live.current);
    read();
  },[read]);
  return {incoming:inbox[0],dismiss};
}
