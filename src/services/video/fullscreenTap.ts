export type FullscreenTap = { at: number; side: -1|1; occurrence: number; count: number };
export const FULLSCREEN_TAP_WINDOW = 260;

/** A center press, keyboard activation, or another song never starts a seek pair. */
export function fullscreenSide(x:number,width:number): -1|0|1 {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width<=0 || x<0 || x>width) return 0;
  return x<width*.38?-1:x>width*.62?1:0;
}

export function fullscreenTap(previous:FullscreenTap|null, side:-1|1, occurrence:number, at:number):FullscreenTap {
  const gap=previous?at-previous.at:Infinity;
  const same=previous?.side===side && previous.occurrence===occurrence && gap>=0 && gap<FULLSCREEN_TAP_WINDOW;
  return {at,side,occurrence,count:same?previous.count+1:0};
}
