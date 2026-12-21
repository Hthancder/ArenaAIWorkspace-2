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
 * relative order (the default when selecting upcoming tracks). */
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

// Keep the user's tap order separately from a hand-adjusted running order.
// Positions are meaningful only within the same queue/playback snapshot.
export type QueueSelection = {
  picks: readonly number[];
  order: 'queue' | 'picked' | 'custom';
  custom?: readonly number[];
};

export function selectionOrder({picks, order, custom}: QueueSelection): readonly number[] {
  if (order === 'queue') return [...picks].sort((a, b) => a - b);
  return order === 'custom' && custom ? custom : picks;
}

// Tapping a filter adds any missing matches in queue order. Tapping the same
// fully checked group removes only those matches; prior picks keep their rank.
export function toggleSelected(selection: QueueSelection, slots: readonly number[]): QueueSelection {
  const current = new Set(selection.picks);
  const group = new Set(slots);
  const added = [...group].filter(i => !current.has(i));
  const toggle = (items: readonly number[]) =>
    added.length ? [...items, ...added] : items.filter(i => !group.has(i));
  const picks = toggle(selection.picks);
  if (!picks.length) return {picks, order:'queue', custom:undefined};
  return {...selection, picks, custom:selection.custom && toggle(selection.custom)};
}

export function shiftSelected(selection: QueueSelection, index: number, step: 1 | -1): QueueSelection {
  const rows = [...selectionOrder(selection)];
  const from = rows.indexOf(index);
  const to = from + step;
  if (from < 0 || to < 0 || to >= rows.length) return selection;
  [rows[from], rows[to]] = [rows[to], rows[from]];
  return {...selection, order:'custom', custom:rows};
}
