// Only active audio network counters live here. OfflineQueue owns job
// completion (including artwork, lyrics and video); expired byte counters
// must neither reset an album's total nor trigger a second success receipt.
import { useSyncExternalStore } from 'react';
import type { Track } from '../../types/music';

export interface DownloadJob {
  phase: 'finding' | 'downloading' | 'saving';
  received: number;
  total: number;
}

const jobs = new Map<string, DownloadJob>();
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
function emit(immediate=false) {
  if (immediate) {
    clearTimeout(timer);
    timer=undefined;
    subs.forEach(f=>f());
  } else timer??=setTimeout(()=>emit(true),120);
}

export function jobFraction(j:DownloadJob) {
  return j.total>0 ? Math.min(1,j.received/j.total) : 0;
}

export const DownloadJobs = {
  start(track: Track) {
    jobs.set(track.id,{phase:'finding',received:0,total:0});
    emit(true);
  },
  downloading(id:string) {
    if (!jobs.has(id))return;
    jobs.set(id,{phase:'downloading',received:0,total:0});
    emit(true);
  },
  progress(id:string,received:number,total:number) {
    const old=jobs.get(id);
    if (old?.phase!=='downloading' || received<=old.received)return;
    jobs.set(id,{phase:'downloading',received,total:total>0?total:old.total});
    emit();
  },
  saving(id:string) {
    const j=jobs.get(id);
    if (j) {
      jobs.set(id,{...j,phase:'saving'});
      emit(true);
    }
  },
  release(id:string) {
    if(jobs.delete(id))emit(true);
  },
  subscribe(f:()=>void) {
    subs.add(f);
    return ()=>{subs.delete(f);};
  },
};

export function useDownloadJob(id:string):DownloadJob | undefined {
  const get=()=>jobs.get(id);
  return useSyncExternalStore(DownloadJobs.subscribe,get,get);
}
