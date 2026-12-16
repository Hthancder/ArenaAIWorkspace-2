import {useSyncExternalStore} from 'react';
import type {Look} from './playerLook';
import {onQueueReplacement} from './queueReplacement';

let session:Look|undefined;
const subs=new Set<()=>void>();
export function setSession(next?:Look){session=next;subs.forEach(f=>f());}
onQueueReplacement(()=>setSession());
function subscribe(f:()=>void){subs.add(f);return ()=>{subs.delete(f);};}
export const sessionLook=()=>session;
export const useSessionLook=()=>useSyncExternalStore(subscribe,sessionLook,()=>undefined);
