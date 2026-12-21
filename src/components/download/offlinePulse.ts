import {assets, complete, running, type OfflineTask, type Asset} from '../../services/download/offlinePlan';

/** One island for the whole listening session burst. A lane can finish or
 * go idle without starting a second announcement or losing the denominator. */
export type Pulse = {
  seq:number;
  rows:readonly OfflineTask[];
  active:number;
  attention:number;
  stopped:number;
  lead?:OfflineTask;
  part?:Asset;
};
export const quiet:Pulse={seq:0,rows:[],active:0,attention:0,stopped:0};

export function pulseAfter(previous:Pulse, tasks:readonly OfflineTask[]):Pulse {
  const live=tasks.filter(running);
  const start=live.length>0 && !previous.active;
  if(!live.length&&!previous.rows.length)return previous;
  const ids=new Set((start?live:previous.rows).map(t=>t.track.id));
  for(const t of live)ids.add(t.track.id);
  const rows=tasks.filter(t=>ids.has(t.track.id));
  const done=rows.filter(t=>!running(t));
  const stopped=done.filter(t=>Object.values(t.parts).includes('cancelled')).length;
  const attention=done.filter(t=>Object.values(t.parts).some(
    s=>s!=='excluded'&&s!=='cancelled'&&!complete(s)
  )).length;
  const state=(t:OfflineTask,a:Asset)=>t.parts[a]==='busy'||t.parts[a]==='committing';
  const part=(['audio','mv','lyrics','cover'] as const).find(a=>live.some(t=>state(t,a)))
    ??assets.find(a=>live.some(t=>t.parts[a]==='queued'||t.parts[a]==='stopping'));
  const lead=part&&live.find(t=>state(t,part))||live[0]||done[0];
  return {seq:previous.seq+(start?1:0),rows,active:live.length,attention,stopped,lead,part};
}
