import type { AlbumSummary, Track } from '../../types/music';
import type { HomeLayout } from './homeLayout';

export const coverStyles = ['cinema','vinyl','editorial','compact'] as const;
export type CoverStyle = typeof coverStyles[number];
export function coverStyle(value: unknown): CoverStyle {
  return coverStyles.find(id => id === value) ?? 'cinema';
}

export function homeFeature(layout: HomeLayout, current: Track | null, recent: Track | undefined,
  albums: AlbumSummary[], online: boolean, blocked: (track: Track) => boolean, available = false, preferAlbum = false) {
  const visible = (id: 'resume' | 'albums') => !layout.hidden.includes(id) && !layout.folded.includes(id);
  if (!visible('resume')) return null;
  // The mini player owns both playback and pause. History measures listening, not a seek point.
  const replay = !current && recent && !recent.isLive &&
    (available || (online && recent.source !== 'local')) && !blocked(recent)
    ? { kind: 'replay' as const, track: recent } : null;
  // A Space only ranks the two already eligible cover sources. It never
  // opens a folded section, promotes a pin or displaces the mini player.
  if ((!preferAlbum && replay) || !visible('albums')) return replay;
  const album = albums.find(a => a.id && a.title &&
    (online ? !!a.artworkUrl : 'onDevice' in a && a.onDevice===true && !!a.tracks?.length) && !layout.doors.includes(`album:${a.id}` as const) &&
    (!current || (a.id !== current.albumId && (!a.artworkUrl || a.artworkUrl !== current.artworkUrl) &&
      !a.tracks?.some(t => t.id === current.id && t.source === current.source))) &&
    !a.tracks?.some(blocked));
  return album ? {kind:'album' as const, album} : replay;
}
