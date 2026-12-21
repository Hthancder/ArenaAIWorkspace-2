import type {Track} from '../../types/music';
import type {AiDjAgentOutputV1,AiDjAgentProposal} from './agent';
import {aiDjQueueGoal,selectAiDjGoalTracks} from './queueGoal';

/** A short-lived pointer to this exact, still-visible, public proposal. Contents are
 * never serialized into session history, a provider message, or another session. */
export interface DjPartialGoal {
  readonly request:string; readonly target:number; readonly proposal:AiDjAgentProposal;
  readonly authority:string; readonly sources:readonly string[];
}
export function partialGoalForTurn(request:string, output:AiDjAgentOutputV1, authority:string, sources:readonly string[],
  disclosed:ReadonlySet<string>, publicStandalone:boolean,allowReady=false):DjPartialGoal|undefined {
  const p=output.proposal, goal=aiDjQueueGoal(request);
  if(!publicStandalone||!authority||!sources.length||!goal?.exact||!p||!output.searched||!(output.goalStatus==='partial'||(allowReady&&output.goalStatus==='ready'&&p.tracks.length===goal.target))||
     p.timedMix||p.libraryTrackIds?.length||p.libraryTrackOrigins?.length||p.libraryRecipient||output.privateScopes?.length||
     !p.tracks.length||p.tracks.length!==output.goalCount||p.tracks.length>goal.target||(!allowReady&&p.tracks.length===goal.target)||p.tracks.length>40||
     !p.tracks.every(t=>disclosed.has(t.id)&&sources.includes(t.source))||
     selectAiDjGoalTracks(goal,p.tracks).length!==p.tracks.length)return;
  return {request,target:goal.target,proposal:p,authority,sources:[...sources]};
}
export function partialGoalCurrent(ticket:DjPartialGoal,proposal:AiDjAgentProposal|undefined,authority:string,
  sources:readonly string[], blocked:(track:Track)=>boolean):boolean {
  if(proposal!==ticket.proposal||authority!==ticket.authority||sources.length!==ticket.sources.length||
     !sources.every(s=>ticket.sources.includes(s)))return false;
  try{return ticket.proposal.tracks.every(t=>sources.includes(t.source)&&!blocked(t));}catch{return false;}
}
export function remainingGoalLabel(missing:number,vi:boolean) {
  return vi?`Tìm tiếp ${missing} bài còn thiếu`:`Find ${missing} more ${missing===1?'track':'tracks'}`;
}
