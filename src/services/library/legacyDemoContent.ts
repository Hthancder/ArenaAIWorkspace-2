import { Playlist, Track } from '../../types/music';

/** IDs of the bundled demo songs removed from the app's default catalog. */
export const LEGACY_SHOWCASE_TRACK_IDS = [
  'holysic-synth-midnight-hanoi',
  'holysic-synth-neon-rain',
  'holysic-synth-velvet-sunrise',
] as const;

const legacyShowcaseIds = new Set<string>(LEGACY_SHOWCASE_TRACK_IDS);

export const isLegacyShowcaseTrack = (track: Pick<Track, 'id'>) =>
  legacyShowcaseIds.has(track.id);

/** Remove the retired starter playlist and demo tracks from user playlists without losing others. */
export function cleanLegacySeedPlaylist(playlist: Playlist): Playlist | null {
  const normalizedName = playlist.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd');
  if (playlist.id === 'pl-late-night' || normalizedName.includes('dem ha noi chill')) return null;
  const tracks = playlist.tracks.filter((track) => !isLegacyShowcaseTrack(track));
  return tracks.length === playlist.tracks.length
    ? playlist
    : { ...playlist, tracks, trackIds: tracks.map((track) => track.id) };
}
