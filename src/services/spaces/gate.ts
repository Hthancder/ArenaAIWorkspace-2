// No React, timers or playback dependencies. Never retain a candidate computed under a lock.
export function makeGate(refresh:()=>void){
  const holds=new Set<symbol>();
  let dirty=false;
  function request(){
    dirty=holds.size>0;
    if(!dirty)refresh();
  }
  function hold(){
    const id=Symbol();
    holds.add(id);
    return ()=>{if(holds.delete(id)&&dirty)request()};
  }
  return {hold,request,clear:()=>{dirty=false}};
}
const gate=makeGate(()=>listener?.());
let listener:(()=>void)|undefined;
export const onRelease=(fn?:()=>void)=>{listener=fn};
export const requestCheck=gate.request;
export const holdSpace=gate.hold;
export const cancelCheck=gate.clear;
let release:(()=>void)|undefined;
export function touchStart(){release??=holdSpace()}
export function touchEnd(){release?.();release=undefined}
