import { HISTORY_CAP } from '../../constants/limits';
import type { ListeningEvent, Track } from '../../types/music';
import { isAiDjListeningQuestion } from './listeningRecall';

const fold = (value:string) => value.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase().trim();
export type ListeningClues = {anchor:string; direction:'before'|'after'; evening:boolean};

export function listeningFinderRequest(text:string): ListeningClues | undefined {
  if (!isAiDjListeningQuestion(text)) return;
  const q=fold(text);
  if (!/\b(hom no|hom bua|hom do|the other day|a few days ago)\b/.test(q)) return;
  const anchor=/(?:(?:^|\s)(sau|trước|after|before)\s+(?:(?:bài|bản|ca khúc|the song|the track)\s+)?(?:của\s+)?)([^,;?.!]+)/iu.exec(text);
  return {anchor:anchor?.[2].trim().replace(/^["“]|["”]$/g,'') ?? '',
    direction:anchor && ['trước','before'].includes(anchor[1].toLowerCase())?'before':'after',
    evening:/(?:^|\s)(?:tối|buổi tối|evening|night)(?=\s|[,?.!]|$)/iu.test(text)};
}

// Adjacency is checked on the stored timeline before excluding ineligible plays.
// A skipped, blocked or simultaneous event must never make two other rows look adjacent.
export function findRetainedPlays(history:readonly ListeningEvent[], blocked:(track:Track)=>boolean, clues:ListeningClues, now=Date.now()){
  const cutoff=new Date(now); cutoff.setHours(0,0,0,0);cutoff.setDate(cutoff.getDate()-29);
  const seen=new Set<string>();
  const events=history.slice(0,HISTORY_CAP).filter(e=>{
    if(!e || typeof e.id!=='string' || !e.id || !Number.isFinite(e.playedAt))throw Error('Invalid listening history');
    if(seen.has(e.id))return false;
    seen.add(e.id);return e.playedAt>=cutoff.getTime() && e.playedAt<=now;
  }).sort((a,b)=>a.playedAt-b.playedAt);
  const eligible=(e:ListeningEvent)=>{
    const t=e.track;
    return !!t?.id && typeof t.title==='string' && !!t.title.trim() && typeof t.artist==='string' && !t.isLive &&
      Number.isFinite(e.listenedSec) && e.listenedSec >= (!t.durationEstimated && Number.isFinite(t.durationSec) && t.durationSec>0?Math.min(30,t.durationSec/2):30) && !blocked(t);
  };
  const tied=(i:number)=>events[i-1]?.playedAt===events[i].playedAt || events[i+1]?.playedAt===events[i].playedAt;
  const needle=fold(clues.anchor);
  const result:{event:ListeningEvent;anchor?:ListeningEvent}[]=[];
  for(let i=events.length-1;i>=0 && result.length<12;i--){
    const event=events[i],time=new Date(event.playedAt);
    if(!eligible(event) || (clues.evening && time.getHours()<18))continue;
    if(!needle){result.push({event});continue;}
    const j=clues.direction==='after'?i-1:i+1, anchor=events[j];
    if(!anchor || tied(i) || tied(j) || !eligible(anchor) || new Date(anchor.playedAt).toDateString()!==time.toDateString() ||
       Math.abs(anchor.playedAt-event.playedAt)>45*60000)continue;
    if([anchor.track.title,anchor.track.artist].some(field=>fold(field).includes(needle)))result.push({event,anchor});
  }
  return result;
}
