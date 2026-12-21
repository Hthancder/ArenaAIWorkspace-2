import {useEffect} from 'react';
import {activateKeepAwakeAsync,deactivateKeepAwake} from 'expo-keep-awake';

let nextWake=0;

/** Own only this visible foreground view's grant, including a late browser or OS grant. */
export function useOwnedScreenWake(prefix:string, enabled:boolean) {
  useEffect(()=>{
    if(!enabled)return;
    const tag=prefix+':'+(++nextWake);
    let closed=false, acquired=false;
    const release=()=>{
      if(!acquired)return;
      acquired=false;
      void deactivateKeepAwake(tag).catch(()=>{});
    };
    void activateKeepAwakeAsync(tag).then(()=>{
      acquired=true;
      if(closed)release();
    }).catch(()=>{});
    return ()=>{closed=true;release();};
  },[prefix,enabled]);
}
