import type {LyricLine} from '../../types/music';
import {timedCueSpans} from './timedCue';

// Cues use words already on this device, not waveform amplitude. Each
// column records an actual cue *intersection*, even if a short word falls
// between the rail's former centre samples. A tall notch means an entrance,
// never just a harmony ending or a line resuming after the other singer.
export function lyricRail(lines: readonly LyricLine[], offset: number, duration: number, width: number) {
  if (!lines.length || ![width,duration,offset].every(Number.isFinite) || width < 100 || duration <= 0) return '';
  const count = Math.min(160, Math.floor(width / 3.6));
  const spans = timedCueSpans(lines);
  const step = duration / count;
  let path = '', cursor = 0;
  for (let i=0; i<count; i++) {
    const left=i*step, right=(i+1)*step;
    while (cursor < spans.length && spans[cursor].end + offset <= left) cursor++;
    let mark: number | undefined;
    let coverage = false;
    for (let n=cursor; n<spans.length; n++) {
      const span=spans[n], start=span.start+offset;
      if (start>=right) break;
      if (span.end+offset<=left) continue;
      coverage = true;
      if (start>=0 && start>=left && span.start===span.line.startSec) {
        mark=start;
        break;
      }
    }
    if (!coverage) continue;
    const x=mark == null ? (i+.5)/count*width : Math.min(width-1,Math.max(1,mark/duration*width));
    path+='M'+x.toFixed(1)+(mark == null ? ' 7v10' : ' 2v20');
  }
  return path;
}
