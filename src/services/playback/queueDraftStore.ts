import {useSyncExternalStore} from 'react';
import type {DownloadedTrackMeta,Track} from '../../types/music';
import {downloadPlaybackTrack} from '../download/downloadGroups';
import {draftKey,MAX_DRAFT,type DraftPlace,type DraftRow} from './queueDraft';

type State={rows:readonly DraftRow[];open:boolean;place:DraftPlace;receipt?:readonly Track[]};
let state:State={rows:[],open:false,place:'next'};
const subs=new Set<()=>void>();
const downloadChoices=new WeakMap<Track,Track>();
// The standard More sheet still gets the original share/like metadata.
// Only choosing Draft uses the exact copy captured when that sheet opened.
export function draftAwareDownloadMenu(copy:DownloadedTrackMeta) {
  const view={...copy.track};
  const pinned=downloadPlaybackTrack(copy);
  if(pinned)downloadChoices.set(view,pinned);
  return view;
}
export const draftMenuChoice=(track:Track)=>downloadChoices.get(track)??track;
const subscribe=(f:()=>void)=>{subs.add(f);return ()=>{subs.delete(f);};};
const set=(patch:Partial<State>)=>{state={...state,...patch};subs.forEach(f=>f());};

export const QueueDraft={
  get:()=>state,
  add(tracks:readonly Track[],playlist?:string){
    const rows=state.rows.slice();
    const seen=new Set(rows.map(row=>row.id));
    let added=0,limited=false;
    for(const track of tracks){
      const id=draftKey(track);
      if(seen.has(id))continue;
      if(rows.length>=MAX_DRAFT){limited=true;break;}
      seen.add(id);rows.push({id,track,playlist});added++;
    }
    if(added)set({rows});
    return {added,limited};
  },
  show(){if(!state.open)set({open:true});},
  close(){if(state.open)set({open:false});},
  place(place:DraftPlace){if(place!==state.place)set({place});},
  move(id:string,step:-1|1){
    const rows=state.rows.slice(),at=rows.findIndex(row=>row.id===id),to=at+step;
    if(at<0||to<0||to>=rows.length)return;
    [rows[at],rows[to]]=[rows[to],rows[at]];set({rows});
  },
  remove(id:string){set({rows:state.rows.filter(row=>row.id!==id)});},
  discard(expected:readonly DraftRow[]){if(expected===state.rows)set({rows:[]});},
  applied(expected:readonly DraftRow[],receipt?:readonly Track[]){
    // Edits after dispatch are not thrown away by a late commit.
    const consumed=new Set(expected);
    set({rows:state.rows.filter(row=>!consumed.has(row)),receipt});
  },
  clearReceipt(expected:readonly Track[]){if(state.receipt===expected)set({receipt:undefined});},
};
export const useQueueDraft=()=>useSyncExternalStore(subscribe,QueueDraft.get,QueueDraft.get);
const open=()=>state.open;
const count=()=>state.rows.length||(state.receipt?-1:0);
export const useQueueDraftOpen=()=>useSyncExternalStore(subscribe,open,open);
export const useQueueDraftBadge=()=>useSyncExternalStore(subscribe,count,count);
