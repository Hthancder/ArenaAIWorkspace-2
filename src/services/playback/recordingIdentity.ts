import type {Track} from '../../types/music';

/** A recycled catalogue ID or filename is not enough to overrule conflicting
 * evidence. Missing metadata alone does not create a new recording. */
export function recordingTagsConflict(left:Track,right:Track):boolean {
  const differs=(a?:string,b?:string)=>!!a&&!!b&&a!==b;
  return differs(left.albumId,right.albumId)||differs(left.isrc,right.isrc)||
    differs(left.localIdentity,right.localIdentity)||
    (left.savedAlbumAt!==undefined&&right.savedAlbumAt!==undefined&&left.savedAlbumAt!==right.savedAlbumAt);
}

/** Recording identity for transport, not a title match or a copy's UI label.
 * A downloaded pin may represent its underlying catalogue row. Two explicit
 * different pins (or definitive edition tags) never name the same occurrence. */
export function samePlaybackRecording(a:Track,b:Track):boolean {
  return a.id===b.id&&a.source===b.source&&!!a.exactAppleRecording===!!b.exactAppleRecording&&
    !!a.isLive===!!b.isLive&&!recordingTagsConflict(a,b)&&
    !(a.videoId&&b.videoId&&a.videoId!==b.videoId);
}

/** A stable catalogue-edition key for display and ordering. Repeated plays,
 * copies of a row and temporary playback options do not invent editions. */
export function editionKey(track:Track) {
  return JSON.stringify([track.source,track.id,track.albumId,track.isrc,track.localIdentity,track.videoId]);
}

/** A caller's object can name one repeated occurrence. A detached copy must
 * identify just one row; never take the first of two plausible occurrences. */
export function playbackOccurrence(rows:readonly Track[],track:Track) {
  const direct=rows.indexOf(track);
  if(direct>=0)return direct;
  let result=-1;
  for(let i=0;i<rows.length;i++){
    if(!samePlaybackRecording(rows[i],track))continue;
    if(result>=0)return -1;
    result=i;
  }
  return result;
}
