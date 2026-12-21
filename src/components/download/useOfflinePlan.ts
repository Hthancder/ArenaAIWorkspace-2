import {useSyncExternalStore} from 'react';
import {pulseAfter,quiet} from './offlinePulse';
import {OfflineQueue} from '../../services/download/offlinePlan';

export const useOfflineTasks = () => useSyncExternalStore(OfflineQueue.subscribe, OfflineQueue.list, OfflineQueue.list);
export function useOfflineTask(id: string) {
  const read = () => OfflineQueue.get(id);
  return useSyncExternalStore(OfflineQueue.subscribe, read, read);
}

// An iOS modal can replace the visible host. The activity and count must
// survive that handoff, independently from the top-most view's animations.
let pulse=pulseAfter(quiet,OfflineQueue.list());
OfflineQueue.subscribe(()=>{pulse=pulseAfter(pulse,OfflineQueue.list());});
const current=()=>pulse;
export const useOfflinePulse=()=>useSyncExternalStore(OfflineQueue.subscribe,current,current);
