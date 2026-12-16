import {useEffect,useState} from 'react';
import {readRhythm,watchRhythm} from '../../services/ai-dj/miuRhythmStore';
import type {Rhythm} from '../../services/ai-dj/miuRhythm';
import {useDjForeground} from './useDjAppearance';

// No long-running listening collector. Only active DJ surfaces observe
// settings / revocation. No timer is running while a screen is hidden.
export function useMiuRhythm(active:boolean){
  const foreground=useDjForeground();
  const [row,update]=useState<Rhythm>();
  const [unavailable,failed]=useState(false);
  const [retry,refresh]=useState(0);
  useEffect(()=>{
    if(!active||!foreground){update(undefined);return;}
    let generation=0;
    const load=()=>{
      const id=++generation;
      void readRhythm().then(r=>{
        if(id===generation){update(old=>old?.revision===r.revision?old:r);failed(false);}
      },()=>{if(id===generation){update(undefined);failed(true);}});
    };
    const off=watchRhythm(load);load();
    return ()=>{++generation;off();};
  },[active,foreground,retry]);
  return {row:active&&foreground?row:undefined,unavailable,retry:()=>refresh(v=>v+1)};
}
