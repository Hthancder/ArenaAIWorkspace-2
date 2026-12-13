// A device-local calendar index over retained qualified listening time, not scrobbles, inferred
// taste, or a promise that playback elsewhere was captured. The model cannot choose a date.
import { HISTORY_CAP } from '../../constants/limits';
import type { ListeningEvent, Track } from '../../types/music';

export type AiDjListeningRecallStatus = 'ok' | 'empty' | 'needs_date' | 'ambiguous' | 'invalid_date' | 'future' | 'partial';
export interface AiDjListeningRecall {
  readonly status: AiDjListeningRecallStatus;
  /** YYYY-MM-DD in the device's civil timezone, never UTC conversion or an event timestamp. */
  readonly dateLabel: string | null;
  /** Device-only; the adapter must project these into safe metadata. Distinct plays can repeat a song. */
  readonly tracks: readonly Track[];
  /** Eligible, retained, distinct play events; not the number of unique songs or a lifetime total. */
  readonly playCount: number;
  readonly countExact: boolean;
}

type InvalidDay = 'needs_date' | 'ambiguous' | 'invalid_date';
type Day = {start: number; end: number; dateLabel: string; future: boolean};
const noDay = (status: InvalidDay): AiDjListeningRecall => ({status,dateLabel:null,tracks:[],playCount:0,countExact:false});
const ascii = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');
const pad = (n: number) => String(n).padStart(2,'0');
const key = (d: Date) => [String(d.getFullYear()).padStart(4,'0'),pad(d.getMonth()+1),pad(d.getDate())].join('-');
const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const weekEN = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const weekVI: Record<string,number> = {'chu nhat':0,'thu hai':1,'thu 2':1,'thu ba':2,'thu 3':2,'thu tu':3,'thu 4':3,'thu nam':4,'thu 5':4,'thu sau':5,'thu 6':5,'thu bay':6,'thu 7':6};
const weekName = [...weekEN,...Object.keys(weekVI)].join('|');
const monthPattern = months.map(m=>m.length>3 ? m.slice(0,3)+'(?:'+m.slice(3)+')?' : m).join('|');

function resolve(request: string, now: number): Day | InvalidDay {
  if (typeof request!=='string' || request.length>2_000 || !Number.isFinite(now) || !Number.isFinite(new Date(now).getTime())) return 'needs_date';
  const today=new Date(now), noon=(offset:number)=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset,12);
  const dates=new Map<string,Date>(); const weekdays:number[]=[];
  let issue:InvalidDay|undefined;
  let rest=ascii(request);
  const add=(d:Date)=>{ dates.set(key(d),d); };
  const civil=(y:number,m:number,d:number)=>{
    const date=new Date(y,m-1,d,12);
    if(y<1000 || y>9999 || date.getFullYear()!==y || date.getMonth()!==m-1 || date.getDate()!==d) issue='invalid_date';
    else add(date);
  };
  rest=rest.replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g,(_s,y,m,d)=>{civil(+y,+m,+d);return ' ';});
  rest=rest.replace(/\b(ngay\s+)?(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,(_s,vi,a,b,y)=>{
    if(vi || Number(a)>12) civil(+y,+b,+a);
    else if(Number(b)>12 || a===b) civil(+y,+a,+b);
    else issue='ambiguous'; // no locale assumed for an unlabelled 03/04
    return ' ';
  });
  rest=rest.replace(/\bngay\s+(\d{1,2})\s+thang\s+(\d{1,2})\s+(?:nam\s+)?(\d{4})\b/g,(_s,d,m,y)=>{civil(+y,+m,+d);return ' ';});
  const monthNumber=(m:string)=>months.findIndex(x=>x.slice(0,3)===m.slice(0,3))+1;
  rest=rest.replace(new RegExp('\\b('+monthPattern+')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?[,]?\\s+(\\d{4})\\b','g'),(_s,m,d,y)=>{civil(+y,monthNumber(m),+d);return ' ';});
  rest=rest.replace(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+('+monthPattern+')\\.?[,]?\\s+(\\d{4})\\b','g'),(_s,d,m,y)=>{civil(+y,monthNumber(m),+d);return ' ';});
  rest=rest.replace(/\b(day before yesterday|hom kia|yesterday|hom qua|today|hom nay|tomorrow|ngay mai)\b/g,(p)=>{
    add(noon(p==='today'||p==='hom nay'?0:p==='yesterday'||p==='hom qua'?-1:p==='tomorrow'||p==='ngay mai'?1:-2));return ' ';
  });
  const weekday=(s:string)=>weekVI[s]??weekEN.indexOf(s);
  const last=(dow:number)=>noon(-((today.getDay()-dow+7)%7||7));
  const calendar=(dow:number,week:number)=>noon(-((today.getDay()+6)%7)+week*7+(dow+6)%7);
  rest=rest.replace(new RegExp('\\b('+weekName+')\\s+(?:of\\s+)?(last week|this week|next week|tuan truoc|tuan roi|tuan nay|tuan sau|vua roi)\\b','g'),(_s,name,when)=>{
    const w=weekday(name);add(when==='vua roi'?last(w):calendar(w,/next|sau/.test(when)?1:/this|nay/.test(when)?0:-1));return ' ';
  });
  rest=rest.replace(new RegExp('\\b(last|previous|next)\\s+('+weekEN.join('|')+')\\b','g'),(_s,dir,name)=>{
    const w=weekday(name);add(dir==='next'?noon((w-today.getDay()+7)%7||7):last(w));return ' ';
  });
  rest.replace(new RegExp('\\b('+weekName+')\\b','g'),(_s,name)=>{weekdays.push(weekday(name));return ' ';});
  // Do not silently select the named date from a range whose other endpoint is unspecified.
  if (/\b(?:last|next|this) week\b|\btuan (?:truoc|sau|nay)\b|\b\d{1,2}\/\d{1,2}\b/.test(rest)) return 'ambiguous';
  if(issue) return issue;
  if(dates.size>1) return 'ambiguous';
  const d=dates.values().next().value;
  if(!d) return weekdays.length?'ambiguous':'needs_date';
  if(weekdays.some(w=>w!==d.getDay())) return 'ambiguous';
  return {start:new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime(),end:new Date(d.getFullYear(),d.getMonth(),d.getDate()+1).getTime(),
    dateLabel:key(d),future:key(d)>key(today)};
}

export function isAiDjListeningQuestion(text:string): boolean {
  const q=ascii(text).replace(/đ/g,'d').replace(/\s+/g,' ').trim();
  // Permission to inspect a day is not permission to inspect *any* date mentioned in chat.
  // Prefer explicit first-person retrospective wording; don't turn a recommendation, title
  // or question about a third party into disclosure of this person's private history.
  if (/\b(?:do not|don't|dont|never) (?:use|access|read|check|look (?:at|up)|share|send|search|show)|\b(?:dung|khong) (?:dung|doc|tra|kiem tra|xem|chia se|gui|truy cap) (?:lai )?(?:lich su|nhung gi (?:toi|minh) nghe)\b/.test(q)) return false;
  if (/\b(?:my|our) (?:saved |local |app )?(?:listening history|playback history|recorded plays)\b|\blich su (?:nghe|phat)(?: nhac)? (?:cua (?:toi|minh|to)|tren may)|\b(?:xem|tra|kiem tra) (?:lai )?lich su nghe\b/.test(q)) return true;
  if (/\b(?:recommend|suggest|should i|want to|can you play|muon nghe|nen nghe|goi y|cho vui|de nghe|anh ay|co ay|bon ho)\b/.test(q)) return false;
  const firstEn = /\b(?:did|was|have|had|were) (?:i|we) (?:actually |already |recently )?(?:listen(?:ed|ing)?|hear|play(?:ed|ing)?)\b|\b(?:what|which|show|list|recap|remind).{0,60}\b(?:i|we) (?:actually |already )?(?:listened|played|heard)\b/;
  if (firstEn.test(q)) return true;
  if (/\b(?:toi|minh|to|tui|chung toi|minh da) (?:da |tung |vua )?nghe\b.{0,60}\b(?:gi|nao|bao nhieu)\b|\b(?:bai|nhac|ca khuc|gi) (?:nao |gi )?(?:ma )?(?:toi|minh|to|tui) (?:da |tung )nghe\b/.test(q)) return true;
  return /(?:^|[?:;,]\s*|\b(?:hom qua|hom kia|tuan truoc|thang truoc)\s*,?\s*)(?:da nghe|nghe)\b.{0,45}\b(?:gi|nao)\b/.test(q) &&
    /\b(?:hom qua|hom kia|tuan truoc|thang truoc|da nghe)\b/.test(q);
}
/** A qualified day plus explicit listening intent, not a song named “Yesterday”. */
export function isAiDjDatedRecall(text:string, now=Date.now()): boolean {
  return isAiDjListeningQuestion(text) && resolve(text,now)!=='needs_date';
}
/** Internal on-device projection. Never pass this result to a provider. Both entry points share
 * one civil-day and qualification policy. Keep only the requested bounded chronological sample. */
export function retainedDayEvents(requestText:string, history:readonly ListeningEvent[], isBlocked:(track:Track)=>boolean, now:number, limit:12|50) {

  const day=resolve(requestText,now);
  if(typeof day==='string') return {...noDay(day),events:[] as ListeningEvent[]};
  if(day.future) return {status:'future' as const,dateLabel:day.dateLabel,events:[] as ListeningEvent[],playCount:0,countExact:false};
  const seen=new Set<string>(), first:ListeningEvent[]=[];
  let playCount=0, oldestRecordedAt=Infinity;
  for(let i=0;i<Math.min(HISTORY_CAP,history.length);i++){
    const event=history[i], t=event?.track;
    if (Number.isFinite(event?.playedAt) && event.playedAt > 0 && event.playedAt <= now) oldestRecordedAt=Math.min(oldestRecordedAt,event.playedAt);
    if(!event || !t || t.isLive || !t.id || typeof t.title!=='string' || !t.title.trim() || typeof t.artist!=='string' ||
        typeof event.id!=='string' || !event.id || seen.has(event.id) ||
        !Number.isFinite(event.playedAt) || event.playedAt<=0 || event.playedAt<day.start || event.playedAt>=day.end || event.playedAt>now ||
        !Number.isFinite(event.listenedSec) || event.listenedSec<=0) continue;
    // History is recorded the instant playback starts (even at zero seconds). For recall, a
    // saved start is evidence of having listened only after 30s, or half a known shorter track.
    const threshold=!t.durationEstimated && Number.isFinite(t.durationSec) && t.durationSec>0 ? Math.min(30,t.durationSec/2) : 30;
    if(event.listenedSec<threshold) continue;
    try{ if(isBlocked(t)) continue; }catch{continue;}
    seen.add(event.id);playCount++;
    // Equal timestamps retain the existing history-order tie break.
    const index=first.findIndex(other=>other.playedAt>event.playedAt);
    if(index>=0) first.splice(index,0,event);else if(first.length<limit) first.push(event);
    if(first.length>limit) first.pop();
  }
  // At the exact retention cap the app may already have discarded earlier events. A newer
  // complete calendar day remains countable; the boundary day and older days are lower bounds.
  const countExact=history.length<HISTORY_CAP || (history.length===HISTORY_CAP && oldestRecordedAt<day.start);
  const status:AiDjListeningRecallStatus=!countExact?'partial':playCount?'ok':'empty';
  return {status,dateLabel:day.dateLabel,events:first,playCount,countExact};
}

export function recallAiDjListeningDay(requestText:string,history:readonly ListeningEvent[],isBlocked:(track:Track)=>boolean,now=Date.now()): AiDjListeningRecall {
  const {status,dateLabel,events,playCount,countExact}=retainedDayEvents(requestText,history,isBlocked,now,12);
  // Explicit allowlist: neither event IDs nor raw start timestamps can escape this boundary.
  return {status,dateLabel,tracks:events.map(e=>e.track),playCount,countExact};
}
