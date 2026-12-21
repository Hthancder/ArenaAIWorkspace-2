import {useEffect,useRef,useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {DJ_ARCHIVE_KEY,decodeDjArchive} from '../../services/ai-dj/chatArchive';
import {PLAYLIST_KEY} from '../../services/storage/playlistMutations';
import {echoStamps,matchEcho} from '../../services/ai-dj/miuEcho';
import {readRhythm,watchRhythm} from '../../services/ai-dj/miuRhythmStore';
import {onMixStorageEvent} from '../../services/ai-dj/mixStorageEvents';
import type {Rhythm} from '../../services/ai-dj/miuRhythm';
import type {Track} from '../../types/music';
export type Picks={rhythm:Rhythm;validate:()=>Promise<boolean>};
type Echo=NonNullable<ReturnType<typeof matchEcho>>;
type View={tracks:readonly Track[];version:string;echo:Echo};
export function useMiuEcho(picks:Picks|undefined,tracks:readonly Track[],active:boolean){
  const [shown,show]=useState<View>();
  const row=active?picks?.rhythm:undefined;
  const current=useRef(picks);current.current=active?picks:undefined;
  const generation=useRef(0);
  const read=async()=>{
    if(!row||!echoStamps(row))return;
    try{
      const gen=generation.current;
      if(!await current.current?.validate())return;
      const [archive,saved,live]=await Promise.all([
        AsyncStorage.getItem(DJ_ARCHIVE_KEY),AsyncStorage.getItem(PLAYLIST_KEY),readRhythm(),
      ]);
      if(!saved||!archive||row.revision!==live.revision||row.revision!==current.current?.rhythm.revision||
         gen!==generation.current)return;
      // Storage events may be late, especially on return from a hidden tab.
      if(typeof document!=='undefined'&&(window.localStorage.getItem(DJ_ARCHIVE_KEY)!==archive||
        window.localStorage.getItem(PLAYLIST_KEY)!==saved))return;
      return matchEcho(live,tracks,decodeDjArchive(archive),JSON.parse(saved));
    }catch{return;}
  };
  useEffect(()=>{
    if(!row||!echoStamps(row)){show(undefined);return;}
    const reload=()=>{
      const gen=++generation.current;
      show(undefined);
      void read().then(echo=>{
        if(echo&&gen===generation.current)show({tracks,version:row.revision,echo});
      });
    };
    const off=watchRhythm(reload);
    const stop=onMixStorageEvent(e=>{if(!e.key||e.key===PLAYLIST_KEY||e.key===DJ_ARCHIVE_KEY)reload();});
    reload();
    // The oldest choice might expire during a long edit.
    const expires=echoStamps(row)![1].at+30*86400000;
    const timer=setTimeout(reload,Math.max(1,Math.min(2147483647,expires-Date.now()+1)));
    return ()=>{++generation.current;off();stop();clearTimeout(timer);};
  },[row?.revision,tracks]);
  const echo=row&&shown?.version===row.revision&&shown.tracks===tracks?shown.echo:undefined;
  const verify=async()=>{
    const fresh=await read();
    if(!fresh||!echo||JSON.stringify(echo)!==JSON.stringify(fresh)){show(undefined);return false;}
    return true;
  };
  return {echo,verify};
}
