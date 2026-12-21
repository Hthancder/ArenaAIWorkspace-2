import type {LyricsData} from '../../types/music';

/** A reading location belongs to one lyric revision of one playback occurrence.
 * Deliberately not persisted or interpolated from the recording's playhead. */
export type LyricReadingPlace = {
  lyrics: LyricsData;
  token: number;
  index: number;
  /** null places a chosen search result at the reading anchor.
   * A measured hand scroll retains its in-line offset instead. */
  within: number | null;
};

export function currentReadingPlace(
  place: LyricReadingPlace | undefined, lyrics: LyricsData | null | undefined, token: number
): LyricReadingPlace | undefined {
  return lyrics && place?.lyrics === lyrics && place.token === token && lyrics.lines[place.index]
    ? place : undefined;
}

/** Record the first visible lyric using the measured, ordered row positions.
 * An incomplete layout cannot supply a trustworthy location. At most O(log n)
 * existing lookups per deliberate scroll; no row/clock subscriptions. */
export function readingLineAt(count: number, offset: number, top: (index: number) => number | undefined) {
  if (count < 1 || !Number.isFinite(offset)) return undefined;
  let first=0, last=count-1, index=0;
  while(first<=last){
    const mid=(first+last)>>>1;
    const at=top(mid);
    if(at===undefined || !Number.isFinite(at)) return undefined;
    if(at<=offset){index=mid;first=mid+1;}else last=mid-1;
  }
  const at=top(index);
  return at===undefined ? undefined : {index,within:offset-at};
}

export function readScrollOffset(at:number, within:number, height:number|null|undefined) {
  // If a shorter layout wrapped the same line differently, keep the words of
  // that line on screen instead of carrying into a different line.
  return Math.max(0, at + (height ? Math.min(within,Math.max(0,height-1)) : within));
}
