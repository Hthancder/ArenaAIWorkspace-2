import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {AppState,Platform} from 'react-native';
import {File} from 'expo-file-system';
import {useHolySic} from '../context/HolySicContext';
import {LocalLibrary} from '../services/local/localLibrary';
import {deviceIndex} from '../services/search/deviceSearch';
import {creditKey,deviceArtists} from '../services/library/deviceArtists';

export function useDeviceIndex(active:boolean,keys?:ReadonlySet<string>) {
  const {downloads}=useHolySic();
  const {files}=useSyncExternalStore(LocalLibrary.subscribe,LocalLibrary.getState,LocalLibrary.getState);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    if(!active)return;
    const sub=AppState.addEventListener('change',state=>{if(state==='active')refresh(n=>n+1);});
    return ()=>sub.remove();
  },[active]);
  // A stale database entry is not an audio file. Web downloads are not
  // published as blobs until the audio cache has actually restored bytes.
  return useMemo(()=>{
    if(!active)return [];
    // Scope before probing native file metadata. A pin or album visit
    // must not synchronously stat every unrelated download.
    const local=keys?files.filter(f=>keys.has(creditKey(f.track))):files;
    return deviceIndex(local,downloads,m=>{
      if(keys&&!keys.has(creditKey(m.track)))return false;
      if(Platform.OS==='web')return m.localUri.startsWith('blob:');
      try{
        if(!/^file:/i.test(m.localUri))return false;
        const file=new File(m.localUri);
        return file.exists&&file.size>0;
      }catch{return false;}
    },path=>Platform.OS==='web'?undefined:LocalLibrary.fileUri(path));
  },[active,files,downloads,revision,keys]);
}

export function useDeviceArtists(active:boolean,keys?:ReadonlySet<string>){
  const {downloads,isBlocked}=useHolySic();
  const rows=useDeviceIndex(active,keys);
  return useMemo(()=>deviceArtists(rows,downloads,isBlocked),[rows,downloads,isBlocked]);
}
