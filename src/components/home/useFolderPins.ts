import { useEffect, useState } from 'react';
import type { FolderIndex } from '../../services/home/folderPins';
import { LocalLibrary, type LocalState, type FolderNode } from '../../services/local/localLibrary';

const empty:FolderIndex=new Map();

export function useFolderPins(enabled:boolean, {root,ready,error,scanning}:LocalState){
  const [result,setResult]=useState<{root:FolderNode;index:FolderIndex;failed:boolean}>();
  useEffect(()=>{
    if(!enabled || error){setResult(undefined);return;}
    if(scanning)return;
    if(!ready){void LocalLibrary.scan();return;}
    let current=true;
    LocalLibrary.folderIndex().then(
      index=>{if(current)setResult({root,index,failed:false});},
      ()=>{if(current)setResult({root,index:empty,failed:true});}
    );
    return ()=>{current=false;};
  },[enabled,root,ready,error,scanning]);
  const resolved=enabled && ready && !error && result?.root===root;
  return {
    index:resolved ? result.index : empty,
    loading:enabled && !error && (!resolved || scanning),
    failed:enabled && (!!error || (resolved && result.failed)),
  };
}
