export interface OfflineQueueRecovery<T> {
  queue: readonly T[];
  arrivedAt: number;
  skipped: readonly number[];
}

/** Only occurrences crossed during an actual forward advance are recoverable. */
export function recordOfflineAdvance<T>(previous:OfflineQueueRecovery<T>|undefined,queue:readonly (T & {savedAlbumAt?:number})[],
  from:number,to:number,waitingForNetwork:(row:T)=>boolean):OfflineQueueRecovery<T>|undefined {
  const carried=previous?.queue===queue && previous.arrivedAt<=from ? previous.skipped : [];
  const skipped=[...carried];
  for(let index=from+1;index<to;index++){
    const row=queue[index];
    // A pinned download requires the exact local copy even when online.
    if(row.savedAlbumAt===undefined && waitingForNetwork(row))skipped.push(index);
  }
  return skipped.length ? {queue,arrivedAt:to,skipped} : undefined;
}

export function restoreOfflineOccurrences<T>(queue:T[],current:number,receipt:OfflineQueueRecovery<T>,eligible:(row:T)=>boolean) {
  if(receipt.queue!==queue || current<receipt.arrivedAt || !queue[current])return;
  const positions=new Set(receipt.skipped.filter(index=>index>=0 && index<current && eligible(queue[index])));
  if(!positions.size)return;
  const head=queue.slice(0,current+1).filter((_,index)=>!positions.has(index));
  return {queue:[...head,...queue.filter((_,index)=>positions.has(index)),...queue.slice(current+1)],index:head.length-1};
}
