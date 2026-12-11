// A playback cursor addresses an occurrence, not a catalogue ID (duplicates are legal).
export function projectQueue<T>(source: readonly T[], index: number, keep: (track:T)=>boolean, limit=Infinity) {
  const cursor=Math.min(source.length-1,Math.max(0, Number.isFinite(index)?Math.trunc(index):0));
  const retained:T[]=[];
  let before=0, same=false;
  source.forEach((t,i)=>{if(!keep(t)) return; if(i<cursor) before++; if(i===cursor) same=true; retained.push(t);});
  const target=Math.max(0,Math.min(before,retained.length-1));
  // Keep the previous prefix policy unless doing so would lose the actual current occurrence.
  const start=Math.max(0,target-limit+1);
  return {queue:retained.slice(start,start+limit),index:target-start,same};
}
