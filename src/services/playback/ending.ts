import type {PlayerStyle} from '../../constants/preferences';
import type {CoverEnd} from './playerLook';
import type {LyricsData,LyricLine,Track} from '../../types/music';
import {estimatedVoiceEnd} from '../lyrics/lyricWords';

// A voice that entered earlier can finish after the final lead.
// Instrumental timestamps are boundaries, not voices.
export function measuredVoiceEnd(lines:readonly LyricLine[]):number|null {
  let end=0;
  for (const l of lines) {
    if (!l.text.trim() || /^[•♪♫\s]+$/.test(l.text)) continue;
    if (l.estimated || estimatedVoiceEnd(l,l===lines[lines.length-1]) ||
        !Number.isFinite(l.startSec) || l.startSec<0) return null;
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
  return end>0 ? end : null;
}

// Earliest time we may leave the lyric sheet. Never shorten the closing
// transition to squeeze a vocal reprise into an insufficient instrumental tail.
export function afterVocals(lines:readonly LyricLine[], offset:number, duration:number):number|null {
  if (!Number.isFinite(duration) || !Number.isFinite(offset)) return null;
  const end=measuredVoiceEnd(lines);
  if (end===null) return null;
  const at=end+offset+.7;
  return at>0 && duration-at>=3.5 ? at : null;
}

export const VOCAL_CURTAIN_SECONDS=.84;

// Both lyric surfaces bind to the same trusted timestamp and edition.
// A curtain never changes transport. The song ending can still occur if
// there is no vocal evidence, if the coda is too short, or if this is Off.
export function lyricTailTiming(
  lyrics:LyricsData|null|undefined,
  track:Pick<Track,'id'|'isLive'|'source'>|null|undefined,
  offset:number,
  duration:number,
) {
  if(!track||track.isLive||track.source==='radio'||!lyrics?.synced||lyrics.trackId!==track.id)return null;
  const at=afterVocals(lyrics.lines,offset,duration);
  if(at===null)return null;
  const line=repriseLine(lyrics.lines);
  return line<0?null:{at,line};
}

export type EndingBlock='live'|'duration'|'gapless'|'overlap'|'jukebox'|null;

// The lyric-only curtain may close early on a gapless album. Give it a
// clean, measured instrumental interval before mixed audio, not merely
// before the nominal end of an occurrence. Never guess a Jukebox seam.
export function lyricCurtainDuration(duration:number,block:EndingBlock,crossfade:number,jukeboxStart?:number){
  if(!Number.isFinite(duration)||duration<6||block==='live'||block==='duration')return 0;
  if(block==='jukebox')return typeof jukeboxStart==='number'&&Number.isFinite(jukeboxStart)
    ? Math.max(0,Math.min(duration,jukeboxStart)) : 0;
  if(block==='overlap')return Number.isFinite(crossfade)&&crossfade>0
    ? Math.max(0,duration-crossfade):0;
  return duration;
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

// Gapless means there is a clean visual boundary and no audio overlap.
// Auto honours the uninterrupted album. An explicit visual choice may
// close each cover without touching the audio timeline or the next song.
export function canShowEnding(block:EndingBlock,choice:CoverEnd) {
  return !block || (block==='gapless'&&choice!=='auto'&&choice!=='off');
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
