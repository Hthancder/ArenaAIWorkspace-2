import type {NextWindow} from './nextPlan';
import {origin} from '../playback/playerLook';
import {projectQueue} from '../playback/projectQueue';

export const queueSessionKey='@holysic/playback_session_v1';
// Match the persisted *projection*, not timestamps/position, which can move
// without invalidating a live review. Old rows without a slot get a key at hydration.
export function queueStillLocal(w:NextWindow):boolean{
  try{
    const raw=window.localStorage.getItem(queueSessionKey);
    if(!raw)return true;
    const s=JSON.parse(raw), snapshot=projectQueue(w.queue,w.index,t=>t.source!=='synth',300);
    return snapshot.index===s.index&&Array.isArray(s.queue)&&s.queue.length===snapshot.queue.length&&
      !s.shuffle&&(!s.repeat||s.repeat==='OFF')&&snapshot.queue.every((t,i)=>{
        const saved=s.queue[i],key=saved?._playerRow?.key;
        return saved&&saved.id===t.id&&saved.source===t.source&&saved.title===t.title&&saved.artist===t.artist&&
          saved.album===t.album&&(!key||origin(t)?.key===key);
      });
  }catch{return false;}
}
