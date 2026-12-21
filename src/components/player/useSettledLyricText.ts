// Text fields and undo/save retain the exact live source. This delay is for secondary previews/stats only.
import {useEffect,useState} from 'react';
export function useSettledLyricText(value:string){
  const [settled,set]=useState(value);
  useEffect(()=>{if(value===settled)return;const timer=setTimeout(()=>set(value),125);return ()=>clearTimeout(timer);},[value,settled]);
  return settled;
}
