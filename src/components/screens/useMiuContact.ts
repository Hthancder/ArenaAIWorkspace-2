import {useLayoutEffect,useRef,useState} from 'react';
import {Animated} from 'react-native';
import {useAiDjEntries} from '../../services/ai-dj/entryVisibility';
import {useAiOnline,useAiOnlineEpoch} from '../../services/net/aiAvailability';
import {useDjAppearance,useDjForeground,useDjReaderState} from './useDjAppearance';
import {playhead} from './miuMotion';

// A handoff belongs to a freshly observed receipt, not to a row's lifetime.
// Remember only opaque receipt stamps (no title, plan or image). The same
// native row can be remounted when the player rotates or an item scrolls.
const seen=new Set<string>();

export function useMiuContact(stamp:string,motion:boolean,freshAt?:number,shared?:Animated.Value){
  const {ready,mascot,failed}=useDjAppearance();
  const active=useDjForeground(),reader=useDjReaderState();
  const online=useAiOnline(),epoch=useAiOnlineEpoch(),enabled=useAiDjEntries();
  const show=online&&enabled&&active&&ready&&mascot&&!failed;
  const [local]=useState(()=>new Animated.Value(1));
  const progress=shared??local;
  const start=useRef<{stamp:string;epoch:number} | null>(null);
  useLayoutEffect(()=>{
    const still=()=>{start.current=null;progress.setValue(1);};
    // On iOS the first VoiceOver snapshot is async. Don't consume a
    // one-time gesture while that snapshot (or the appearance) is pending.
    if(!stamp||!ready||show&&motion&&reader===undefined){still();return;}
    if(!seen.has(stamp)){
      if(seen.size>=24)seen.delete(seen.values().next().value!);
      seen.add(stamp);
      start.current={stamp,epoch};
    }
    const shot=start.current;
    if(!show||!motion||reader!==false||shot?.stamp!==stamp||shot.epoch!==epoch||
      freshAt!==undefined&&performance.now()-freshAt>=350){still();return;}
    progress.setValue(0);
    const playback=playhead(progress,1370);
    playback.start(({finished})=>{if(finished&&start.current===shot)start.current=null;});
    return ()=>{playback.stop();progress.setValue(1);};
  },[stamp,ready,show,motion,reader,epoch,freshAt,progress]);
  return {show:show&&reader!==undefined,progress};
}
