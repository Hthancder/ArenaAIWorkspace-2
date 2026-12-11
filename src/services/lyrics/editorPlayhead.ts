// Per mounted Sync pane; no global/editor state and no changes to source rows or lyric timing.
export function indexEditorTimes(rows:readonly {time:number|null}[]){
  const edges:{at:number;row:number}[]=[];
  rows.forEach((r,row)=>{if(r.time!==null&&Number.isFinite(r.time))edges.push({at:r.time,row});});
  edges.sort((a,b)=>a.at-b.at||a.row-b.row);
  return function at(second:number){
    let lo=0,hi=edges.length;
    while(lo<hi){const m=(lo+hi)>>>1;if(edges[m].at<=second)lo=m+1;else hi=m;}
    return {row:lo?edges[lo-1].row:-1,next:edges[lo]?.at};
  };
}
/** A row subscribes only to its own boolean. Crossing a boundary does not render a list. */
export function editorRowSignal(){
  const listeners=new Map<number,Set<()=>void>>();let current=-1;
  return {
    has:(i:number)=>current===i,
    set(next:number){if(next===current)return;const old=current;current=next;
      for(const key of [old,next])listeners.get(key)?.forEach(f=>f());},
    watch(i:number,cb:()=>void){let set=listeners.get(i);if(!set){set=new Set();listeners.set(i,set);}set.add(cb);
      return ()=>{set!.delete(cb);if(!set!.size)listeners.delete(i);};}
  };
}
