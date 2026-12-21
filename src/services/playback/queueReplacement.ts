// Only a new listening queue ends the opt-in DJ session. Reordering and
// manually adding songs within the same queue must not be mistaken for a switch.
const observers = new Set<() => void>();
export function onQueueReplacement(stop: () => void) {
  observers.add(stop);
  return () => { observers.delete(stop); };
}
export function notifyQueueReplacement() {
  observers.forEach(stop => stop());
}

// Separate the lifetime of a DJ decision from the listener's opt-in. A failed
// switch or deleted saved reference invalidates pending work, not playback.
export function createQueueWork(){
  let epoch=0,holds=0;
  const observers=new Set<()=>void>();
  function invalidate(){
    epoch++;
    observers.forEach(cancel=>cancel());
  }
  function hold(){
    holds++;
    let done=false;
    invalidate();
    return ()=>{if(!done){done=true;holds--}};
  }
  return {
    hold,invalidate,
    available:()=>holds===0,
    ticket(){
      const at=epoch,enabled=holds===0;
      return ()=>enabled&&at===epoch&&holds===0;
    },
    subscribe(cancel:()=>void){
      observers.add(cancel);
      return ()=>{observers.delete(cancel)};
    },
  };
}
export const queueWork=createQueueWork();
onQueueReplacement(queueWork.invalidate);
