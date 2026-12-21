import { foldDeviceText } from '../search/deviceSearch';
import type { LyricLine } from '../../types/music';
export { timedCueAt as lyricAt } from './timedCue';

// A jump must be an explicit clock value. "1979" could be a lyric; it is
// not 1,979 seconds. Never clamp malformed input to the end of a recording.
export function parsePassageTime(text:string,duration:number):number|'invalid'|undefined {
  const value=text.trim();
  if(!value.includes(':')||!/^[\d\s:]+$/.test(value))return;
  if(!/^\d{1,5}:\d{2}(?::\d{2})?$/.test(value))return 'invalid';
  const parts=value.split(':').map(Number);
  const at=parts.reduce((total,n)=>60*total+n,0);
  return parts.slice(1).some(n=>n>59)||!Number.isFinite(duration)||at>=duration?'invalid':at;
}

export function lyricTarget(line:LyricLine,synced:boolean,offset:number,duration:number) {
  const at=Math.max(0,line.startSec+offset);
  if(synced&&!line.estimated&&line.startSec>=0&&Number.isFinite(at)&&at<duration)return at;
}

export const foldLyric=(text:string)=>foldDeviceText(text).replace(/[\p{P}\s]+/gu,' ').trim();
export function indexPassages(lines:readonly LyricLine[]) {
  return lines.map((line,i)=>({i,line,text:foldLyric(line.text),alt:foldLyric(line.romanization||'')}));
}

// Match a remembered phrase across a line break without duplicating the
// result for the preceding line when all of the words are on the next one.
export function matchingPassages(index:ReturnType<typeof indexPassages>,key:string) {
  const hits:{i:number;line:LyricLine;detail?:string}[]=[];
  if(!key)return hits;
  const matches=(part:string,next?:string)=>{
    if(part.includes(key))return true;
    if(!part||!next||!key.includes(' '))return false;
    const p=(part+' '+next).indexOf(key);
    return p>=0&&p<part.length;
  };
  for(const {i,line,text,alt} of index){
    const next=index[i+1];
    if(matches(text,next?.text))hits.push({i,line,detail:next?.line.text});
    else if(matches(alt,next?.alt))hits.push({i,line,detail:alt.includes(key)?line.romanization:
      line.romanization+' '+next.line.romanization});
  }
  return hits;
}
