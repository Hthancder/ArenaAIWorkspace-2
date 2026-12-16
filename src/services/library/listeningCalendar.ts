// Device-only. No note, DJ request, artwork fetch or playback belongs in this projection.
import type {ListeningEvent, Track} from '../../types/music';
import {HISTORY_CAP} from '../../constants/limits';
import {sanitizeHistory} from '../storage/sanitize';

const pad=(n:number)=>String(n).padStart(2,'0');
export const civilDay=(d:Date)=>[String(d.getFullYear()).padStart(4,'0'),pad(d.getMonth()+1),pad(d.getDate())].join('-');
export function dateForDay(day:string) {
  if(!/^[1-9]\d{3}-\d\d-\d\d$/.test(day))return;
  const [y,m,d]=day.split('-').map(Number),date=new Date(y,m-1,d,12);
  return civilDay(date)===day?date:undefined;
}
export function shiftDay(day:string,n:number) {
  const date=dateForDay(day)!;
  date.setDate(date.getDate()+n);
  return civilDay(date);
}
export function monthStart(day:string,n=0) {
  const date=dateForDay(day)!;
  return civilDay(new Date(date.getFullYear(),date.getMonth()+n,1,12));
}
export function monthGrid(day:string) {
  const first=monthStart(day),offset=(dateForDay(first)!.getDay()+6)%7;
  const last=new Date(dateForDay(first)!);last.setMonth(last.getMonth()+1,0);
  return Array.from({length:Math.ceil((last.getDate()+offset)/7)*7},(_,i)=>
    i<offset||i-offset>=last.getDate()?'':first.slice(0,8)+pad(i-offset+1));
}
type RecordedStart={playedAt:number;startDay?:string;utcOffsetMinutes?:number};
/** Use the civil date at playback start only when both fields agree with the actual instant.
 * Older records have no zone, so every reader falls back to the device calendar. */
export function eventTime(e:RecordedStart) {
  const offset=e.utcOffsetMinutes;
  if(typeof offset==='number'&&Number.isInteger(offset)&&Math.abs(offset)<=14*60&&e.startDay){
    const d=new Date(e.playedAt+offset*60000);
    const day=[String(d.getUTCFullYear()).padStart(4,'0'),pad(d.getUTCMonth()+1),pad(d.getUTCDate())].join('-');
    if(e.startDay===day)return {day,hour:d.getUTCHours(),minute:d.getUTCMinutes(),legacy:false};
  }
  const d=new Date(e.playedAt);
  return {day:civilDay(d),hour:d.getHours(),minute:d.getMinutes(),legacy:true};
}
export function enoughListening(e: ListeningEvent) {
  const t=e.track;
  const threshold=!t.durationEstimated&&Number.isFinite(t.durationSec)&&t.durationSec>0?Math.min(30,t.durationSec/2):30;
  return Number.isFinite(e.listenedSec)&&e.listenedSec>=threshold;
}
export interface ListeningCalendar {
  plays: Map<string,ListeningEvent[]>;
  missing: Set<string>;
  oldest: string;
  size: number;
}
export function listeningCalendar(history:readonly ListeningEvent[],blocked:(t:Track)=>boolean,now=Date.now(),onlyDay?:string):ListeningCalendar {
  const result:ListeningCalendar={plays:new Map(),missing:new Set(),oldest:'',size:history.length};
  // Respect the retention window before projecting, never the 600/50/12 view limits.
  const retained=history.slice(0,HISTORY_CAP).filter(e=>typeof e?.id==='string'&&!!e.id);
  for(const e of sanitizeHistory(retained).value){
    const t=e.track;
    if(!Number.isFinite(e.playedAt)||e.playedAt<=0||e.playedAt>now)continue;
    const {day}=eventTime(e);
    if(!result.oldest||result.oldest>day)result.oldest=day;
    if((onlyDay&&day!==onlyDay)||t.isLive||!t.title.trim()||typeof t.artist!=='string')continue;
    if(!Number.isFinite(e.listenedSec)){
      if(!blocked(t))result.missing.add(day);
      continue;
    }
    if(!enoughListening(e)||blocked(t))continue;
    const rows=result.plays.get(day);
    if(rows)rows.push(e);else result.plays.set(day,[e]);
  }
  for(const rows of result.plays.values())rows.sort((a,b)=>a.playedAt-b.playedAt);
  return result;
}
export const exactDay=(c:ListeningCalendar,day:string)=>
  c.size<HISTORY_CAP||(c.size===HISTORY_CAP&&!!c.oldest&&c.oldest<day);
export function daySummary(c:ListeningCalendar,day:string) {
  const events=c.plays.get(day)??[];
  const recordings=new Map<string,{track:Track;seconds:number;last:number}>();
  let seconds=0,legacy=false;
  for(const e of events){
    const key=JSON.stringify([e.track.source,e.track.id]),previous=recordings.get(key);
    seconds+=e.listenedSec;
    if(eventTime(e).legacy)legacy=true;
    recordings.set(key,{track:e.track,seconds:(previous?.seconds??0)+e.listenedSec,last:e.playedAt});
  }
  const best=[...recordings].sort(([ka,a],[kb,b])=>b.seconds-a.seconds||b.last-a.last||(ka<kb?-1:ka>kb?1:0))[0]?.[1];
  return {day,playCount:events.length,unique:recordings.size,seconds,best,legacy,missing:c.missing.has(day),countExact:exactDay(c,day)};
}
