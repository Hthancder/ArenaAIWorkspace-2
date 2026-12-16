// Track a viewport without confusing it with queue order or playback.
export type QueueBrowse<T>={queue:readonly T[];row:number};
export type QueueEdge='up'|'down'|undefined;

export function queueEdge(index:number,rowHeight:number,offset:number,height:number):QueueEdge {
  if(index<0||rowHeight<=0||height<=0)return;
  const top=index*rowHeight-offset;
  return top+rowHeight<=0?'up':top>=height?'down':undefined;
}

// A resize may change the measured cell height. Preserve a fractional
// occurrence position only on that exact queue, never a same-title guess.
export function browseOffset<T>(state:QueueBrowse<T>|undefined,queue:readonly T[],rowHeight:number) {
  return state?.queue===queue&&Number.isFinite(state.row)&&state.row>=0
    ? state.row*rowHeight:undefined;
}
