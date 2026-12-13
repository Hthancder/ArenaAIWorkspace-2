import type { Track } from '../../types/music';

export type QueueAppendStatus = 'unknown' | 'applied' | 'not_applied';
export type QueueAppendReceipt = {id:string; count:number; status:QueueAppendStatus};
export type QueueAppendSnapshot = {queue:readonly Track[]; index:number; token:number};

export function sameQueueAppendSnapshot(a: QueueAppendSnapshot,b: QueueAppendSnapshot) {
  return a.queue===b.queue && a.index===b.index && a.token===b.token;
}

export function createQueueAppendOwner() {
  const operations = new Map<string,{status:QueueAppendStatus; rows:readonly Track[]; index:number; confirm?:()=>void}>();
  const remember = (id:string,status:QueueAppendStatus,rows:readonly Track[] = [],index=0) => {
    if (operations.size>=48) operations.delete(operations.keys().next().value!);
    operations.set(id,{status,rows,index});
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
    observe(queue:readonly Track[]) {
      for (const operation of operations.values()) {
        if (operation.status==='unknown' && operation.rows.every((track,i)=>queue[operation.index+i]===track)) {
          operation.status='applied';
          operation.rows=[];
          operation.confirm?.();
        }
      }
    },
    read(id:string):QueueAppendStatus { return operations.get(id)?.status ?? 'unknown'; },
    wait(id:string):Promise<QueueAppendStatus> {
      const operation = operations.get(id);
      if (!operation || operation.status!=='unknown') return Promise.resolve(operation?.status ?? 'unknown');
      return new Promise(resolve=>{
        const timer=setTimeout(()=>{operation.confirm=undefined;resolve(operation.status);},1000);
        operation.confirm=()=>{clearTimeout(timer);operation.confirm=undefined;resolve('applied');};
      });
    },
  };
}
