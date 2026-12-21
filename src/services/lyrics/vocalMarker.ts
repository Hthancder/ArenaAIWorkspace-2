import {fileOffsetSec,lrcTime} from './lyricWords';
import {lyricsFromText} from './lyricsService';
import {lrcRows} from './lrcEdit';
import {measuredVoiceEnd} from '../playback/ending';

// The only manual marker we add is a standard, visible LRC instrumental
// boundary. Never rewrite a lyric, overwrite an end tag or estimate a voice.
export function markVocalEnd(text:string, position:number, delay:number, duration:number) {
  const raw = position - delay + fileOffsetSec(text);
  if (![raw,position,duration].every(Number.isFinite) || raw<0 || raw>=60000 ||
      position<=0 || (duration>0 && position>=duration)) return null;
  const rows=lrcRows(text);
  if (!rows.length || rows.some(r=>r.time===null)) return null;
  const data=lyricsFromText(text,duration);
  if (!data?.synced || measuredVoiceEnd(data.lines)!==null ||
      data.lines.some(l=>l.startSec+delay>=position || l.words?.some(w=>w.startSec+delay>=position))) return null;
  const nl=text.includes('\r\n')?'\r\n':'\n';
  const next=text+(text.endsWith('\n')?'':nl)+'['+lrcTime(raw)+']♪';
  // Test the exact text the playback parser will receive. Reject unresolved
  // harmonies or a mark that would cut short a longer written note.
  const parsed=lyricsFromText(next,duration);
  const end=parsed?.synced ? measuredVoiceEnd(parsed.lines) : null;
  return end!==null && Math.abs(end+delay-position)<.001 ? next : null;
}
