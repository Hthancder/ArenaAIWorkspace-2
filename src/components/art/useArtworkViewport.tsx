import React,{useEffect,useRef,useState,type RefObject} from 'react';
import {Platform,View,type ScrollView} from 'react-native';
import {ArtworkImage,type ArtworkImageProps} from '../ArtworkImage';

export type ArtworkViewport = RefObject<ScrollView|null>;
type Pool={observer:IntersectionObserver; pending:Map<Element,()=>void>};
const pools=new WeakMap<Element,Pool>();

/** One observer per actual scroll surface. It detaches after the last jacket
 * has been reached or leaves the search. Never alter the song or queue. */
function watch(root:Element,node:Element,ready:()=>void){
  let current=pools.get(root);
  if(!current){
    const pending=new Map<Element,()=>void>();
    const observer=new IntersectionObserver(entries=>{
      for(const e of entries)if(e.isIntersecting)pending.get(e.target)?.();
    },{root,rootMargin:'184px 0px'});
    current={observer,pending};
    pools.set(root,current);
  }
  const pool=current;
  const detach=()=>{
    if(!pool.pending.delete(node))return;
    pool.observer.unobserve(node);
    if(!pool.pending.size){
      pool.observer.disconnect();
      pools.delete(root);
    }
  };
  pool.pending.set(node,()=>{detach();ready();});
  pool.observer.observe(node);
  return detach;
}

function useArtworkViewport(viewport:ArtworkViewport|undefined,source:string|undefined){
  const ref=useRef<View|null>(null);
  const [entered,setEntered]=useState(false);
  const defer=!!viewport&&Platform.OS==='web'&&typeof IntersectionObserver!=='undefined'&&
    /^(?:https?:)?\/\//i.test(source||'')&&!entered;
  useEffect(()=>{
    if(!defer||!viewport)return;
    const node=ref.current as unknown;
    const root=viewport.current?.getScrollableNode();
    if(!(root instanceof Element)||!(node instanceof Element)){
      setEntered(true); // Browser without a compatible scroll node.
      return;
    }
    return watch(root,node,()=>setEntered(true));
  },[defer,viewport]);
  return {ref,defer};
}

export function ViewportArtwork({viewport,...art}:ArtworkImageProps&{viewport:ArtworkViewport}) {
  const {ref,defer}=useArtworkViewport(viewport,art.source?.uri??undefined);
  return <View ref={ref} pointerEvents="none">
    <ArtworkImage {...art} neutralFallback={defer||art.neutralFallback} source={defer?undefined:art.source}/>
  </View>;
}
