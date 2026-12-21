import type {Track} from '../../types/music';
import {matchingDownload,samePinnedCopy,type DownloadIndex} from '../download/downloadRecord';

/** A saved cue refers to a recording, not just to a catalogue slot. */
export function sessionDownload(track:Track,downloads:DownloadIndex) {
  if(track.source==='local'||track.isLive)return;
  const match=matchingDownload(track,downloads);
  if(track.savedAlbumAt!==undefined&&!samePinnedCopy(track,match))return;
  return match;
}

export function sessionCopyMissing(track:Track,downloads:DownloadIndex) {
  if(track.isLive||track.source==='local')return false;
  const cached=downloads[track.id];
  if(track.source==='offline'||track.savedAlbumAt!==undefined)return !sessionDownload(track,downloads);
  // A stale index/content conflict is evidence, not permission to substitute
  // another recording or go online. Older unpinned entries without an
  // identifier still use the existing exact source-ID rules.
  return !track.exactAppleRecording&&!!cached&&(
    !!track.isrc&&!!cached.track.isrc&&track.isrc!==cached.track.isrc||
    !!track.albumId&&!!cached.track.albumId&&track.albumId!==cached.track.albumId
  );
}
