// A kept song is an occurrence in THIS immutable draft, not a title or a global like.
// Select on device, in original playback order. Only a subsequent explicit Save writes.
import type {Track} from '../../types/music';
import type {AiDjAgentProposal} from './agent';
export function keptDraftTracks(p:AiDjAgentProposal, indices:readonly number[]):readonly Track[]|undefined{
  if(!indices.length||indices.length>p.tracks.length)return;
  const order=[...indices].sort((a,b)=>a-b);
  if(order.some((v,i)=>!Number.isSafeInteger(v)||v<0||v>=p.tracks.length||v===order[i-1]))return;
  return order.map(i=>p.tracks[i]);
}
export function draftWithTracks(p:AiDjAgentProposal,tracks:readonly Track[]):AiDjAgentProposal{
  const ids=new Set(tracks.map(t=>t.id)), origins=p.libraryTrackOrigins?.filter(o=>ids.has(o.trackId));
  const privateIds=p.libraryTrackIds?.filter(id=>ids.has(id)),priv=!!(origins?.length||privateIds?.length);
  return {proposalId:p.proposalId,tracks,...(priv?{libraryTrackOrigins:origins,libraryTrackIds:privateIds,libraryRecipient:p.libraryRecipient}:{})};
}
export function createDraftSelectionCache(){
  const cache=new WeakMap<AiDjAgentProposal,Map<string,AiDjAgentProposal>>();
  return (p:AiDjAgentProposal,indices:readonly number[])=>{
    const tracks=keptDraftTracks(p,indices);if(!tracks)return;
    if(tracks.length===p.tracks.length)return p;
    let selections=cache.get(p);
    if(!selections){selections=new Map();cache.set(p,selections);}
    const key=[...indices].sort((a,b)=>a-b).join('.');
    let subset=selections.get(key);
    if(!subset){subset=draftWithTracks(p,tracks);selections.set(key,subset);}
    return subset;
  };
}
