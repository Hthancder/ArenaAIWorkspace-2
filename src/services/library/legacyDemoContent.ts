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
  // A title alone is not a seed identity. A real listener playlist can have that name, too.
  if (playlist.id === 'pl-late-night') return null;
  const tracks = playlist.tracks.filter((track) => !isLegacyShowcaseTrack(track));
  // Some imports lost the ID but retained the exact old marker. Do not
  // delete a listener's recording just because the title shares the prefix.
  if (tracks.length < playlist.tracks.length && (
    normalizedName.trim() === 'dem ha noi chill >_<' ||
    (!tracks.length && normalizedName.includes('dem ha noi chill'))
  )) return null;
  return tracks.length === playlist.tracks.length
    ? playlist
    : { ...playlist, tracks, trackIds: tracks.map((track) => track.id) };
}
