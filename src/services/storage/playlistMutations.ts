/** One serialized owner of the playlist key. A visible snapshot is evidence of the edit's
 * intent, never the value to write. Re-read under the lock even when a tab missed storage events. */
import type { Playlist } from '../../types/music';
export const PLAYLIST_KEY='@holysic/playlists_v1', PLAYLIST_LOCK='holysic-playlists-owner-v1';
const eq=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b);
const conflict=():never=>{throw Error('playlist_changed');};
export function mergePlaylistIntent(before:readonly Playlist[],after:readonly Playlist[],fresh:readonly Playlist[]):Playlist[]{
  const index=(rows:readonly Playlist[])=>{
    const map=new Map<string,Playlist>();for(const row of rows){if(!row?.id||map.has(row.id))return conflict();map.set(row.id,row);}return map;};
  const base=index(before),wanted=index(after),current=index(fresh);
  for(const [id,p] of base){
    const q=wanted.get(id),actual=current.get(id);
    if(!q){if(actual&&!eq(actual,p))return conflict();current.delete(id);continue;}
    if(eq(p,q))continue;
    if(!actual)return conflict(); // a concurrent deletion is final; never recreate from stale edits
    const row={...actual};const keys=new Set([...Object.keys(p),...Object.keys(q)] as (keyof Playlist)[]);
    for(const k of keys){
      if(eq(p[k],q[k]))continue;
      if(k==='updatedAt'){row.updatedAt=Math.max(actual.updatedAt,q.updatedAt);continue;}
      if(!eq(actual[k],p[k])&&!eq(actual[k],q[k]))return conflict();
      if(q[k]===undefined)delete row[k];else Object.assign(row,{[k]:q[k]});
    }
    current.set(id,row);
  }
  for(const p of after)if(!base.has(p.id)){const old=current.get(p.id);if(old&&!eq(old,p))return conflict();current.set(p.id,old??p);}
  // Keep unrelated rows in their current order. Reorder existing IDs only when part of the
  // explicit intent. Refuse competing ordering rather than moving someone's manual changes.
  const order=fresh.map(p=>p.id).filter(id=>current.has(id));
  const original=before.map(p=>p.id).filter(id=>wanted.has(id)&&current.has(id));
  const intent=after.map(p=>p.id).filter(id=>base.has(id)&&current.has(id));
  if(!eq(original,intent)){
    const seen=order.filter(id=>base.has(id)&&wanted.has(id));if(!eq(seen,original)&&!eq(seen,intent))return conflict();
    let i=0;for(let n=0;n<order.length;n++)if(base.has(order[n])&&wanted.has(order[n]))order[n]=intent[i++];
  }
  // Insertions are anchored to their next visible neighbor (prepend and append are preserved).
  const existing=new Set(order);let anchor:string|undefined;
  for(let i=after.length-1;i>=0;i--){const id=after[i].id;if(!current.has(id))continue;
    if(!existing.has(id)){const pos=anchor?order.indexOf(anchor):-1;order.splice(pos<0?order.length:pos,0,id);existing.add(id);}anchor=id;
  }
  return order.map(id=>current.get(id)!);
}
export function createPlaylistOwner(exclusive:<T>(run:()=>Promise<T>)=>Promise<T>,read:()=>Promise<Playlist[]>,write:(v:Playlist[])=>Promise<boolean>){
  let tail:Promise<unknown>=Promise.resolve();
  const listeners=new Set<()=>void>();
  const lock=<T>(fn:()=>Promise<T>):Promise<T>=>{const result=tail.then(()=>exclusive(fn));tail=result.catch(()=>undefined);return result;};
  return {lock,flush:()=>tail.then(()=>undefined),subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};},
    // Keep the owner lock through the read-back after an unacknowledged write. A proven
    // unchanged primary allows an explicit retry; a matching stable ID proves success.
    // Anything else is uncertain and must not unlock another insert.
    async mutateObserved(fn:(current:Playlist[])=>Promise<Playlist[]>,applied:(rows:Playlist[])=>boolean):
        Promise<'applied'|'not_applied'|'unknown'>{
      let handed=false;
      try{return await lock(async()=>{
        const before=await read(),next=await fn(before);
        if(eq(before,next))return applied(before)?'applied':'not_applied';
        handed=true;
        let ok=false;try{ok=await write(next);}catch{/* the write may already have committed */}
        if(!ok){
          const after=await read();
          if(!applied(after))return eq(after,before)?'not_applied':'unknown';
        }
        for(const f of listeners)try{f();}catch{/* read-only observers */}
        return 'applied';
      });}catch{return handed?'unknown':'not_applied';}
    },
    async mutate(fn:(current:Playlist[])=>Promise<Playlist[]>|Playlist[]):Promise<boolean>{
      try{return await lock(async()=>{const current=await read(),next=await fn(current);
        if(eq(current,next))return true;
        if(!await write(next))return false;
        for(const f of listeners)try{f();}catch{/* a view cannot undo a commit */}
        return true;
      });}catch{return false;}
    }};
}
