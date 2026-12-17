import type { Track } from '../../types/music';
import {sha256Hex} from '../crypto/sha2';
import {unpackRow} from './playerLook';

export type QueueAppendStatus = 'unknown' | 'applied' | 'not_applied';
export type QueueAppendReceipt = {id:string; count:number; status:QueueAppendStatus};
export type QueueAppendSnapshot = {queue:readonly Track[]; index:number; token:number};

export function sameQueueAppendSnapshot(a: QueueAppendSnapshot,b: QueueAppendSnapshot) {
  return a.queue===b.queue && a.index===b.index && a.token===b.token;
}

// Use the existing opaque occurrence slot. Nothing identifying the chat,
// recipient, grant or prompt is added to a track or to a second storage key.
// A replay of the same song in a different operation has a different key.
function witness(id:string,count:number,slot:number,t:Track) {
  return sha256Hex(JSON.stringify(['reviewed-append-v1',id,count,slot,t.source,t.id,t.title,
    t.artist,t.album,t.artistId,t.albumId,t.videoId,t.isrc,t.savedAlbumAt,t.localIdentity,t.durationSec]));
}
export function reviewedQueueRows(id:string,tracks:readonly Track[]) {
  return tracks.map((t,slot)=>unpackRow({...t,_playerRow:{key:witness(id,tracks.length,slot,t)}}));
}

/** A pending Chat receipt can survive the last Chat write. Read the actual
 * committed resume record, not a playlist or a lookalike set of track IDs.
 * Missing, duplicate, reordered, partial or mixed-version proof stays unknown. */
export function provesReviewedAppend(raw:string|null,id:string,count:number) {
  if(!raw||!id||!Number.isInteger(count)||count<1||count>50)return false;
  try{
    const saved=JSON.parse(raw);
    if(!saved||saved.phase==='prepared'||!Array.isArray(saved.queue)||saved.queue.length>300||
        !Number.isInteger(saved.index)||saved.index<0||saved.index>=saved.queue.length)return false;
    const rows=saved.queue as (Track&{_playerRow?:{key?:string}})[];
    const keys=new Set<string>();
    let start=-1;
    for(let i=0;i<rows.length;i++){
      const track=rows[i],key=track?._playerRow?.key;
      if(typeof track?.id!=='string'||typeof key!=='string'||!key||keys.has(key))return false;
      keys.add(key);
      if(key.length===64&&key===witness(id,count,0,track)){
        if(start!==-1)return false;
        start=i;
      }
    }
    if(saved.cursor!==rows[saved.index]._playerRow?.key||start<0||start+count>rows.length)return false;
    for(let i=1;i<count;i++){
      const t=rows[start+i];
      if(t._playerRow?.key!==witness(id,count,i,t))return false;
    }
    return true;
  }catch{return false}
}

type Operation={status:QueueAppendStatus;rows:readonly Track[];index:number;count:number;open:boolean;finish?:()=>void};
const matches=(op:Operation,queue:readonly Track[])=>op.open&&op.rows.every((t,i)=>queue[op.index+i]===t);
export function createQueueAppendOwner() {
  const operations = new Map<string,Operation>();
  const remember = (id:string,status:QueueAppendStatus,rows:readonly Track[] = [],index=0) => {
    if (operations.size>=48) operations.delete(operations.keys().next().value!);
    operations.set(id,{status,rows,index,count:rows.length,open:status==='unknown'});
  };
  return {
    begin(id:string, expected:QueueAppendSnapshot, live:QueueAppendSnapshot, tracks:readonly Track[]) {
      if (operations.has(id)) return;
      if (!sameQueueAppendSnapshot(expected,live) || !tracks.length) {
        remember(id,'not_applied');
        return;
      }
      const rows = tracks.map(track=>({...track}));
      remember(id,'unknown',rows,expected.queue.length);
      return [...expected.queue,...rows];
    },
    busy(){for(const op of operations.values())if(op.open)return true;return false},
    open(id:string){return operations.get(id)?.open===true},
    needsCheckpoint(queue:readonly Track[]){
      for(const op of operations.values())if(matches(op,queue))return true;
      return false;
    },
    // A React commit alone counts only when resume was deliberately off.
    // An uncertain result is terminal for this attempt, not a retry token.
    observe(queue:readonly Track[],confirmed=true) {
      for(const operation of operations.values())if(matches(operation,queue)){
        operation.status=confirmed?'applied':'unknown';
        operation.open=false;
        operation.rows=[];
        operation.finish?.();
      }
    },
    read(id:string,count?:number):QueueAppendStatus {
      const op=operations.get(id);
      return op&&(count===undefined||op.status==='not_applied'||count===op.count)?op.status:'unknown';
    },
    wait(id:string):Promise<QueueAppendStatus> {
      const operation = operations.get(id);
      if (!operation?.open) return Promise.resolve(operation?.status ?? 'unknown');
      return new Promise(resolve=>{
        const finish=()=>{
          clearTimeout(timer);
          operation.open=false;
          operation.finish=undefined;
          operation.rows=[];
          resolve(operation.status);
        };
        const timer=setTimeout(finish,4500);
        operation.finish=finish;
      });
    },
  };
}
