import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import type {LyricsData} from '../../types/music';
import {indexPassages,matchingPassages,lyricTarget,foldLyric} from '../lyrics/passage';
import type {DjPlayerReading} from './deviceContext';

const operations=['seek','forward','back','from_end','lyric','sleep','end_of_track','cancel_sleep'] as const;
export type PlayerCue={action:typeof operations[number];amount:number;phrase?:string;occurrence?:number};
export const cueArgs:RuntimeSchema<PlayerCue>={
  id:'dj-player-cue',version:2,
  jsonSchema:{type:'object',additionalProperties:false,required:['action','amount'],properties:{
    action:{type:'string',enum:[...operations]},
    phrase:{type:'string',maxLength:140,description:'Only for lyric: quote an exact phrase from this request to find timestamps on device. No lyrics returned.'},
    occurrence:{type:'integer',minimum:-1,maximum:4096,description:'Only for lyric if requested: 1 = first, 2 = second, -1 = last. Omit or 0 to let the listener pick.'},
    amount:{type:'integer',minimum:0,maximum:86399,description:
      'seek = absolute seconds from start, from_end = positive seconds before end, forward/back = positive seconds from tap, sleep = 1–1439 minutes from tap. lyric / end_of_track / cancel_sleep = 0.'},
  }},
  parse(raw){
    if(isPlainRecord(raw)&&Object.keys(raw).every(k=>['action','amount','phrase','occurrence'].includes(k))&&operations.some(op=>op===raw.action)&&
      typeof raw.amount==='number'&&Number.isSafeInteger(raw.amount)){
      const {action,amount,occurrence=0}=raw as PlayerCue;
      if(!Number.isSafeInteger(occurrence)||occurrence< -1||occurrence>4096||occurrence!==0&&action!=='lyric')
        return {ok:false,issues:[{path:'occurrence',code:'invalid_value',message:'Only lyric accepts an occurrence (1-based or -1 for last)'}]};
      if(action==='lyric'&&amount===0&&typeof raw.phrase==='string'&&raw.phrase.length<=140&&foldLyric(raw.phrase))
        return {ok:true,value:{action,amount,phrase:raw.phrase.trim(),...(occurrence?{occurrence}:{})}};
      if(action==='lyric'||raw.phrase!=null)return {ok:false,issues:[{path:'phrase',code:'invalid_value',message:'Only quote for lyric'}]};
      if(action==='sleep'?amount>=1&&amount<=1439:action==='end_of_track'||action==='cancel_sleep'?
        amount===0:amount>=(action==='seek'?0:1)&&amount<86400)return {ok:true,value:{action,amount}};
    }
    return {ok:false,issues:[{code:'invalid_value',path:'amount',message:'Use seconds to seek, minutes for sleep or zero for an end/cancel.'}]};
  },
};
const outcomes=['preview','changed','range','unavailable','unchanged','no_lyrics','no_match','no_occurrence'] as const;
export type CueResult={status:typeof outcomes[number]};
export const cueResult:RuntimeSchema<CueResult>={
  id:'dj-player-cue-result',version:2,
  parse(raw){
    if(isPlainRecord(raw)&&Object.keys(raw).length===1&&outcomes.some(v=>v===raw.status))
      return {ok:true,value:{status:raw.status as CueResult['status']}};
    return {ok:false,issues:[{code:'invalid_value',path:'status',message:'Missing player decision'}]};
  },
};
export type PlayerSnapshot={stamp:string;timer:'off'|'minutes'|'end';title:string;artist:string;reading:DjPlayerReading};
export type PlayerPlan={cue:PlayerCue;source:PlayerSnapshot;authority:string;claimed:boolean;positions?:number[];selected?:number};
export const isSeek=(cue:PlayerCue)=>cue.action==='seek'||cue.action==='from_end'||cue.action==='lyric'||cue.action==='forward'||cue.action==='back';
export function destination(cue:PlayerCue,position:number,duration?:number){
  if(cue.action==='from_end')return (duration??NaN)-cue.amount;
  return cue.action==='seek'?cue.amount:position+(cue.action==='back'?-cue.amount:cue.amount);
}
// stamp is local (track incarnation, transport/timer edits, UI epoch), never
// a model-provided identifier. Normal playback deliberately does not change it.
export function checkCue(cue:PlayerCue,source?:PlayerSnapshot,current?:PlayerSnapshot):CueResult['status']{
  if(!source||!current||source.stamp!==current.stamp||source.timer!==current.timer)return 'changed';
  const {durationSec,positionSec,state}=current.reading;
  if(state==='buffering')return 'unavailable';
  switch(cue.action){
    case 'lyric':return durationSec&&source.reading.durationSec===durationSec?'preview':'unavailable';
    case 'cancel_sleep':return current.timer==='off'?'unchanged':'preview';
    case 'sleep':return 'preview';
    case 'end_of_track':return !durationSec?'unavailable':current.timer==='end'?'unchanged':'preview';
    default:{
      if(!durationSec||positionSec===undefined||source.reading.durationSec!==durationSec)return 'unavailable';
      const target=destination(cue,positionSec,durationSec);
      return !Number.isFinite(target)||target<0||target>=durationSec?'range':'preview';
    }
  }
}
export function cueMessage(status:CueResult['status'],vi:boolean){
  switch(status){
    case 'preview':return vi?'Dùng mốc này nhé?':'Use this cue?';
    case 'no_lyrics':return vi?'Bản này chưa có lời đồng bộ. Bạn muốn tua đến phút, giây nào?':'No synced lyrics for this recording. Which time should I jump to?';
    case 'no_occurrence':return vi?'Không xác định được lần này trong lời đã đồng bộ. Bạn muốn chọn một mốc khác?':'I couldn’t verify that occurrence in the synced lyrics. Would you like a different cue?';
    case 'no_match':return vi?'Chưa có mốc giờ khớp câu này. Thử một cụm ngắn hơn nhé.':'No timed line matched. Try a shorter phrase.';
    case 'range':return vi?'Mốc này nằm ngoài bài. Bạn muốn đến phút, giây nào?':'That point is outside this track. Which minute and second?';
    case 'unchanged':return vi?'Hẹn giờ ngủ đã ở chế độ này.':'The sleep timer is already in this mode.';
    case 'unavailable':return vi?'Chưa xác định được mốc phát trên bản này.':'This recording has no reliable playback point yet.';
    default:return vi?'Trình phát vừa thay đổi. Hãy chọn lại trên bài hiện tại.':'Playback changed. Choose a new cue for this track.';
  }
}

// The app finds matching clock positions, not the model. It never returns
// locally authored text, coordinates or even a match count to a provider.
export function lyricCues(lyrics:LyricsData|null,trackId:string|undefined,offset:number,duration:number|undefined,phrase:string,occurrence?:number){
  if(!lyrics?.synced||lyrics.trackId!==trackId||!duration)return;
  const hits=matchingPassages(indexPassages(lyrics.lines),foldLyric(phrase));
  const times=new Set<number>();
  for(const hit of hits){
    const at=lyricTarget(hit.line,true,offset,duration);
    // Unknown timings must never silently renumber a chorus. Keep offering
    // verified times for a manual pick, but do not guess a specific occurrence.
    if(occurrence&&(at===undefined||hit.line.startSec+offset<0))return [];
    if(at!==undefined)times.add(at);
  }
  const ordered=[...times].sort((a,b)=>a-b);
  if(!occurrence)return ordered;
  const chosen=ordered.at(occurrence===-1?-1:occurrence-1);
  return chosen===undefined?[]:[chosen];
}
