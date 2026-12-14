import {useLayoutEffect,useRef,useState} from 'react';
import {useAiDjEntries} from '../../services/ai-dj/entryVisibility';
import {aiAvailableNow,useAiOnline,useAiOnlineEpoch} from '../../services/net/aiAvailability';
import {useDjAppearance,useDjForeground,useDjScreenReader} from './useDjAppearance';

// A handoff belongs to a freshly observed receipt, not to a row's lifetime.
// Remember only opaque receipt stamps (no title, plan or image). The same
// native row can be remounted when the player rotates or an item scrolls.
const seen=new Set<string>();
const duration=1370;
export function ease(t:number,from:number,to:number){
  const x=Math.max(0,Math.min(1,(t-from)/(to-from)));
  return x*x*(3-2*x);
}

export function useMiuContact(stamp:string,motion:boolean,freshAt?:number){
  const {ready,mascot,failed}=useDjAppearance();
  const active=useDjForeground(),reader=useDjScreenReader();
  const online=useAiOnline(),epoch=useAiOnlineEpoch(),enabled=useAiDjEntries();
  const show=online&&enabled&&active&&ready&&mascot&&!failed;
  const animate=show&&motion&&!reader;
  const start=useRef<{stamp:string;at:number;epoch:number} | null>(null);
  const [frame,setFrame]=useState({stamp:'',t:1});
  useLayoutEffect(()=>{
    if(!stamp||!ready)return;
    if(!seen.has(stamp)){
      if(seen.size>=24)seen.delete(seen.values().next().value!);
      seen.add(stamp);
      const now=performance.now();
      start.current=animate&&(freshAt===undefined||now-freshAt<350)?{stamp,at:now,epoch}:null;
    }
    const shot=start.current;
    if(!animate||!shot||shot.stamp!==stamp||shot.epoch!==epoch){
      start.current=null;
      if(shot)setFrame({stamp,t:1});
      return;
    }
    let next:ReturnType<typeof setTimeout>;
    function draw(){
      const t=Math.min(1,(performance.now()-shot!.at)/duration);
      if(!aiAvailableNow())return;
      setFrame({stamp,t});
      if(t<1)next=setTimeout(draw,38);
      else start.current=null;
    }
    draw();
    return ()=>clearTimeout(next);
  },[stamp,ready,animate,epoch,freshAt]);
  return {show,t:animate&&frame.stamp===stamp?frame.t:1};
}
