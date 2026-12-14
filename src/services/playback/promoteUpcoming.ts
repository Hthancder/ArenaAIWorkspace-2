/** Occurrences are queue positions, not song IDs. Reject the entire stale/invalid choice. */
export function promoteUpcoming<T>(queue:T[], current:number, positions:readonly number[]):T[] {
  if (!Number.isInteger(current)||current<0||current>=queue.length||!positions.length) return queue;
  const picked=new Set(positions);
  if(picked.size!==positions.length||positions.some(i=>!Number.isInteger(i)||i<=current||i>=queue.length))return queue;
  const tail=queue.slice(current+1);
  if(tail.every((_,i)=>picked.has(current+i+1)===(i<picked.size)))return queue;
  return [...queue.slice(0,current+1),...tail.filter((_,i)=>picked.has(current+i+1)),...tail.filter((_,i)=>!picked.has(current+i+1))];
}

/** DJ preview uses the order explicitly shown, not the queue's original
 * relative order (which remains the bulk-selection behaviour above). */
export function rankUpcoming<T>(queue:T[],current:number,positions:readonly number[]):T[]{
  if(!Number.isInteger(current)||current<0||current>=queue.length||!positions.length)return queue;
  const picked=new Set(positions);
  if(picked.size!==positions.length||positions.some(i=>!Number.isInteger(i)||i<=current||i>=queue.length))return queue;
  if(positions.every((i,n)=>i===current+n+1))return queue;
  return [...queue.slice(0,current+1),...positions.map(i=>queue[i]),
    ...queue.slice(current+1).filter((_,i)=>!picked.has(current+i+1))];
}

/** Compare immutable queue identity rather than track IDs: another edit can swap equal IDs. */
export function matchesQueueReview<T>(queue:readonly T[],index:number,token:number,shuffle:boolean,
  expected:readonly T[],expectedIndex:number,expectedToken:number):boolean {
  return !shuffle && queue===expected && index===expectedIndex && token===expectedToken;
}
