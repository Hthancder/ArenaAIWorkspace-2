// Device-only replay view. No transport, persistence, artwork loading or playback here.
import type {ListeningEvent,Track} from '../../types/music';
import {eventTime} from '../library/listeningCalendar';
import {retainedDayEvents} from './listeningRecall';

export const LOCAL_REPLAY_ROWS=50;
export interface LocalReplayRow {readonly key:string;readonly playedAt:number;readonly clock?:string;readonly track:Track}
export type LocalReplayStatus='ok'|'empty'|'partial'|'invalid_date'|'future'|'unavailable';
export interface LocalDayReplay {
 readonly status:LocalReplayStatus;readonly dateLabel:string|null;
 readonly countExact:boolean;readonly playCount:number;readonly rows:readonly LocalReplayRow[];
}
const empty=(status:LocalReplayStatus,dateLabel:string|null):LocalDayReplay=>({status,dateLabel,playCount:0,countExact:false,rows:[]});
const datePattern=/^\d{4}-\d{2}-\d{2}$/;
export function projectLocalDayReplay(day:string,history:readonly ListeningEvent[]|null,isBlocked:(t:Track)=>boolean,now=Date.now()):LocalDayReplay {
 if(typeof day!=='string'||!datePattern.test(day))return empty('invalid_date',null);
 if(!Array.isArray(history))return empty('unavailable',day);
 let unavailable=false;
 const scan=retainedDayEvents(day,history,t=>{try{return isBlocked(t);}catch{unavailable=true;return true;}},now,LOCAL_REPLAY_ROWS);
 if(unavailable)return empty('unavailable',day);
 if(scan.status==='invalid_date'||scan.status==='ambiguous'||scan.status==='needs_date')return empty('invalid_date',null);
 const rows=scan.events.map(event=>{
   const {id,playedAt,track}=event,{hour,minute}=eventTime(event);
   return {key:id,playedAt,clock:[hour,minute].map(n=>String(n).padStart(2,'0')).join(':'),track:{...track,...(track.artists?{artists:[...track.artists]}:{})}};
 });
 return {status:scan.status,dateLabel:scan.dateLabel,rows,playCount:scan.playCount,countExact:scan.countExact};
}

function sameRecording(a:Track,b:Track):boolean {
 // Revalidate the displayed recording and any playback-changing fields. An incidental cover
 // change is not a replacement of the recording. Return only the newest trusted Track below.
 return a.id===b.id&&a.source===b.source&&a.title===b.title&&a.artist===b.artist&&a.album===b.album
  &&a.durationSec===b.durationSec&&a.durationEstimated===b.durationEstimated&&a.isrc===b.isrc
  &&a.videoId===b.videoId&&a.streamUrl===b.streamUrl&&a.synthPreset===b.synthPreset&&a.explicit===b.explicit;
}
export function validateLocalDayReplay(preview:LocalDayReplay,selected:readonly string[],latest:readonly ListeningEvent[]|null,isBlocked:(t:Track)=>boolean,now=Date.now()):{ok:true;tracks:Track[]}|{ok:false} {
 if(!preview.dateLabel || !['ok','partial'].includes(preview.status) || !Array.isArray(selected)||!selected.length||selected.length>LOCAL_REPLAY_ROWS)return {ok:false};
 const keys=new Set(selected), reviewed=preview.rows.filter(r=>keys.has(r.key));
 if(reviewed.length!==keys.size)return {ok:false};
 const fresh=projectLocalDayReplay(preview.dateLabel,latest,isBlocked,now);
 if(fresh.status!=='ok'&&fresh.status!=='partial')return {ok:false};
 const rows=fresh.rows.filter(r=>keys.has(r.key));
 if(rows.length!==reviewed.length||rows.some((r,i)=>r.key!==reviewed[i].key||r.playedAt!==reviewed[i].playedAt||!sameRecording(r.track,reviewed[i].track)))return {ok:false};
 return {ok:true,tracks:rows.map(r=>r.track)};
}
