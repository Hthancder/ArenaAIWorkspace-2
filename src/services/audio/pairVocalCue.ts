import type {LyricsData} from '../../types/music';
import {measuredVoiceEnd} from '../playback/ending';

// Trusted explicit witnesses only: neither a known timing nor unknown can
// predict singing that is absent from the user's local lyric sheet.
export function pairVocalCue(data:LyricsData|null,offset:number,duration:number,tail:boolean){
  if(!data?.synced || !Number.isFinite(offset))return;
  const lines=data.lines.filter(l=>typeof l.text==='string'&&l.text.trim()&&!/^[•♪♫\s]+$/.test(l.text));
  if(!lines.length || lines.some(l=>l.estimated||!Number.isFinite(l.startSec)||l.startSec<0))return;
  const last=measuredVoiceEnd(data.lines);
  // If the final endpoint is unknown, a late *start* witnesses a possible
  // intervening voice. An early start is not proof that the end is clear.
  const candidate=tail?(last??Math.max(...lines.map(l=>l.startSec))):Math.min(...lines.map(l=>l.startSec));
  const cue=candidate+offset;
  // A negative manual offset means a voice can already be under way at zero.
  // A trusted end beyond the actual file cannot authorize a tail overlap.
  return Math.max(0,Math.min(duration,cue));
}
