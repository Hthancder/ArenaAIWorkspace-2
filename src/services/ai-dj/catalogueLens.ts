import type {Track} from '../../types/music';
import {labelField,recordingFilter,validLabel,type RecordingFilter} from './recordingFilters';

export type DjSearchArgs=RecordingFilter&{
  queries:string[];
  minSeconds?:number;
  maxSeconds?:number;
  limit?:number;
  order?:'original'|'shortest'|'longest';
};
const seconds={type:'integer',minimum:0,maximum:86400};
export const lensFields={
  title:labelField,artist:labelField,album:labelField,
  minSeconds:seconds,maxSeconds:seconds,limit:{type:'integer',minimum:1,maximum:24},
  order:{type:'string',enum:['original','shortest','longest']},
};
const inRange=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export function readLens(input:Record<string,unknown>,queries:string[]):DjSearchArgs|undefined {
  if(Object.keys(input).some(k=>k!=='queries'&&!Object.prototype.hasOwnProperty.call(lensFields,k)))return;
  const {artist='',album='',title='',minSeconds=0,maxSeconds=0,order='original',limit=24}=input;
  if(!validLabel(artist)||!validLabel(album)||!validLabel(title)||
    !inRange(minSeconds,0,86400)||!inRange(maxSeconds,0,86400)||maxSeconds&&minSeconds>maxSeconds||
    !inRange(limit,1,24)||(order!=='original'&&order!=='shortest'&&order!=='longest'))return;
  return {queries,...(artist?{artist}:{}),...(album?{album}:{}),...(title?{title}:{}),
    ...(minSeconds?{minSeconds}:{}),...(maxSeconds?{maxSeconds}:{}),
    ...(order!=='original'?{order}:{}),...(limit!==24?{limit}:{})};
}

// Only queries leave for the catalogue. Filter original references locally so
// alternate editions and query-slot provenance stay tied to the right handles.
export function catalogueMatches(rows:readonly Track[],a:DjSearchArgs) {
  const matches=recordingFilter(a);
  let missingDuration=false;
  const timed=!!(a.minSeconds||a.maxSeconds||a.order&&a.order!=='original');
  const tracks=rows.filter(t=>{
    if(!matches(t))return false;
    if(!timed)return true;
    if(t.durationEstimated||t.isLive||!Number.isFinite(t.durationSec)||t.durationSec<1||t.durationSec>86400){
      missingDuration=true;return false;
    }
    return t.durationSec>=(a.minSeconds||0)&&(!a.maxSeconds||t.durationSec<=a.maxSeconds);
  });
  if(a.order&&a.order!=='original')tracks.sort((x,y)=>a.order==='longest'?y.durationSec-x.durationSec:x.durationSec-y.durationSec);
  return {tracks,missingDuration};
}
