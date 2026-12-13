import type {PlayerStyle} from '../../constants/preferences';
import type {CoverEnd} from './playerLook';
import type {LyricLine} from '../../types/music';

// Earliest time we may leave the lyric sheet. A voice that entered earlier can
// finish after the final lead. Instrumental timestamps are boundaries, not voices.
export function afterVocals(lines:readonly LyricLine[], offset:number, duration:number):number|null {
  if (!Number.isFinite(duration) || !Number.isFinite(offset)) return null;
  let end=0;
  for (const l of lines) {
    if (!l.text.trim() || /^[•♪♫\s]+$/.test(l.text)) continue;
    if (l.estimated || l.endEstimated || !Number.isFinite(l.startSec) || l.startSec<0) return null;
    // Old offline copies predate the provenance flag. Only a terminal
    // parser fallback with no measured tag is ambiguous. Never rewrite it.
    if (l.endEstimated===undefined && l===lines[lines.length-1] &&
        ((/^line-\d+-/.test(l.id) && l.endSec===l.startSec+6 && l.words?.[l.words.length-1]?.endSec!==l.endSec) ||
         (/^ylp-\d+$/.test(l.id) && l.endSec===l.startSec+4 && !l.words?.length))) return null;
    // Take the longest sustained word, never just the last written one.
    let stop=l.endSec??0;
    if (l.endSec!==undefined && (!Number.isFinite(stop)||stop<=l.startSec)) return null;
    for (const w of l.words??[]) {
      if (!Number.isFinite(w.startSec) || w.startSec<0 || !Number.isFinite(w.endSec) || w.endSec<=w.startSec) return null;
      stop=Math.max(stop,w.endSec);
    }
    if (!Number.isFinite(stop) || stop<=l.startSec) return null;
    end=Math.max(end,stop);
  }
  const at=end+offset+.7;
  return end>0 && at>0 && duration-at>=3.5 ? at : null;
}

export type EndSurface = Exclude<CoverEnd,'auto'>|'settle'|'sleeve'|'lyric-dim';
// Keep the v76 choreography only for Auto. Explicit effects do not change
// Player style, control visibility, playback, or the user's choice of lyrics.
export function closingEffect(choice:CoverEnd,style:PlayerStyle,lyrics=false):EndSurface {
  if (choice!=='auto') return choice;
  if (lyrics || style==='TYPOGRAPHY') return 'lyric-dim';
  if (style==='CINEMATIC') return 'iris';
  if (style==='GALLERY') return 'sleeve';
  if (style==='LIQUID') return 'ripple';
  if (style==='FLAGSHIP' || style==='POSTER') return 'settle';
  return 'off';
}

export const CLOSE_SECONDS=1.15;
export function canFinish(duration:number, knownDuration:number, live:boolean, continuous:boolean, crossfade:number) {
  return !live && !continuous && Number.isFinite(crossfade) && crossfade===0 && Number.isFinite(duration) && duration>=6 &&
    // The session UI uses 180 as its placeholder until the player reports a length.
    !(duration===180 && !(knownDuration>0));
}

export function closingAt(position:number,duration:number) {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration<=0 || position<0 || position>duration+.3) return 0;
  const x=Math.max(0,Math.min(1,1-(duration-position)/CLOSE_SECONDS));
  return x*x*(3-2*x);
}

// Hold a lyric, not the instrumental marker or the last backing echo.
// A harmony may outlast this line: afterVocals still waits for every voice.
export function repriseLine(lines:readonly LyricLine[]) {
  let backing=-1;
  for(let i=lines.length-1;i>=0;i--){
    const line=lines[i];
    if(!line.text.trim() || /^[•♪♫\s]+$/.test(line.text))continue;
    if(line.estimated)continue;
    if(!line.isBackground)return i;
    if(backing<0)backing=i;
  }
  return backing;
}

// One second to gather the line, a readable hold, then a staggered release.
// Leave the final 1.15 s to the closing transition. Compress for short tails.
export function repriseLength(at:number,duration:number) {
  return Math.min(6.5,Math.max(0,duration-at-CLOSE_SECONDS));
}
