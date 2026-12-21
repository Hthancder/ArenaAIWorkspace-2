import {useSyncExternalStore} from 'react';
import {AppState} from 'react-native';
import {aiSettingsRepository} from '../services/ai/appRuntime';
import {AI_SETTINGS_STORAGE_KEY} from '../services/ai/settings/settingsRepository';
import {appDurable} from '../services/storage/store';
import {onMixStorageEvent} from '../services/ai-dj/mixStorageEvents';
import {listeningAuthority, quiet, type ListeningPolicy} from '../services/ai-dj/listeningPolicy';

type State={policy:ListeningPolicy;allowed:boolean;pending:boolean;failed:boolean};
const empty:State={policy:quiet,allowed:false,pending:false,failed:false};
let current=empty, generation=0, writing=false;
const listeners=new Set<()=>void>();
const publish=(next:State)=>{current=next;listeners.forEach(fn=>fn());};
const snapshot=()=>current;
export async function readListeningSettings(){
  const record=await appDurable.read<unknown>(AI_SETTINGS_STORAGE_KEY,{fallback:null,primaryOnly:true});
  if(record.source!=='stored' && record.source!=='empty')throw Error('settings');
  return listeningAuthority(record.value);
}

// Invalidate before reading. A quick Off→On must not revive a pending review.
async function refresh(failed=false) {
  const token=++generation;
  publish({...empty,pending:true});
  try{
    const state=await readListeningSettings();
    if(token===generation)publish({...state,pending:writing,failed});
  }catch{if(token===generation)publish({...empty,failed:true});}
}
export function currentListeningPolicy(){return current.pending||!current.allowed?quiet:current.policy;}
let dispose:(()=>void)|undefined;
function subscribe(fn:()=>void){
  listeners.add(fn);
  if(!dispose){
    const local=aiSettingsRepository.subscribe(()=>void refresh());
    const other=onMixStorageEvent(e=>{if(!e.key||e.key===AI_SETTINGS_STORAGE_KEY)void refresh();});
    const watch=AppState.addEventListener('change',s=>{if(s==='active')void refresh();});
    dispose=()=>{local();other();watch.remove();};
    void refresh();
  }
  return ()=>{
    listeners.delete(fn);
    if(!listeners.size){dispose?.();dispose=undefined;generation++;current=empty;}
  };
}
export const useListeningSettings=()=>useSyncExternalStore(subscribe,snapshot,()=>empty);
export async function changeListeningSettings(patch:Partial<Omit<ListeningPolicy,'revision'>>,expected:ListeningPolicy){
  if(writing||!current.allowed||current.pending||current.policy!==expected)return false;
  writing=true;
  ++generation;publish({...current,pending:true,failed:false});
  let ok=false;
  try{
    await aiSettingsRepository.setListeningDj(patch,expected.revision);
    ok=true;
  }catch{/* UI reads back the actual state even after an uncertain write. */}
  finally{writing=false;await refresh(!ok);}
  return ok;
}
