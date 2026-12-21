// React Native also sets window === global. Only real DOM StorageEvents provide
// cross-tab notices. Device edits still use the workspace/run observers and
// active-app refresh. Reads, leases and pre-transfer guards remain authoritative.
export function onMixStorageEvent(listener:(event:StorageEvent)=>void):()=>void {
  if(typeof document==='undefined'||typeof window==='undefined')return ()=>{};
  const target=window;
  if(typeof target.addEventListener!=='function'||typeof target.removeEventListener!=='function')return ()=>{};
  target.addEventListener('storage',listener);
  return ()=>target.removeEventListener('storage',listener);
}
