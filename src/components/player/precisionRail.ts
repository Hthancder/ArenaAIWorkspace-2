/*
 * HolySic — iOS music player. Based on Mochy Music by realidkroo (GPL-3.0).
 * https://github.com/realidkroo/Mochy-Music
 */
// Keep the familiar direct horizontal mapping. Switching to fine seek or
// back re-anchors at the same instant, so lifting or lowering a finger
// never jumps the music to a different part of a recording.
export type RailDrag = {
  ratio: number;
  origin: number;
  start: number;
  fine: boolean;
};

export function beginRail(ratio: number): RailDrag {
  return { ratio, origin: ratio, start: 0, fine: false };
}

export function moveRail(previous: RailDrag, dx: number, dy: number, width: number, seconds: number): RailDrag {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !(width>0 && seconds>0)
      || !Number.isFinite(width) || !Number.isFinite(seconds)) return previous;
  // Use two thresholds so a naturally curved finger path won't oscillate.
  const fine = previous.fine ? Math.abs(dy)>28 : Math.abs(dy)>=52;
  if (fine !== previous.fine) return { ratio: previous.ratio, origin: previous.ratio, start: dx, fine };
  // At most a tenth of a second per point, even on a concert recording.
  // Short songs use a quarter of normal speed.
  const gain = fine ? Math.min(.25/width, .10/seconds) : 1/width;
  const ratio = Math.min(1, Math.max(0, previous.origin + (dx-previous.start)*gain));
  if (fine && (ratio===0 || ratio===1)) return { ratio, origin: ratio, start: dx, fine };
  return { ...previous, ratio };
}

/** Stable tick widths on the compact rail; hours instead of '60:00'. */
export function railTime(position: number, fine=false, twoDigits=false): string {
  const tenths = Number.isFinite(position) ? Math.max(0, Math.floor(position*10)) : 0;
  const whole = Math.floor(tenths/10);
  const hours = Math.floor(whole/3600);
  const minutes = Math.floor(whole/60)%60;
  const pad = (n:number) => String(n).padStart(2,'0');
  const prefix = hours ? hours+':'+pad(minutes) : twoDigits ? pad(minutes) : String(minutes);
  return prefix+':'+pad(whole%60)+(fine ? '.'+tenths%10 : '');
}
