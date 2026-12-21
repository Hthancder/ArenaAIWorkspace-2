import { isBlacklisted } from '../library/libraryTools';
import { PLAYLIST_KEY } from '../storage/playlistMutations';
import { playlistOwner } from '../storage/playlistOwner';
import { readScheduleBlacklist, readScheduleMusic, SCHEDULE_PREFERENCES_KEY } from './musicScheduleStore';
import { transactDjPlaylist, type AppendGuard, type ReadEvidence } from './playlistAppend';

// The app's regular owner holds its playlist lock throughout this read. An OFF /
// unlike / block may not have dispatched a storage event yet. Sample primary
// values again synchronously on web just before releasing a candidate to write.
const readEvidence: ReadEvidence = async needsLikes => {
  const [{ liked }, blacklist] = await Promise.all([readScheduleMusic(needsLikes, false), readScheduleBlacklist()]);
  return () => {
    const web = typeof window !== 'undefined' && typeof document !== 'undefined';
    const likedTracks = web && needsLikes
      ? JSON.parse(window.localStorage.getItem('@holysic/liked_tracks_v1') ?? '[]') : liked;
    const prefs = web ? JSON.parse(window.localStorage.getItem(SCHEDULE_PREFERENCES_KEY) ?? '{}') : {};
    if (!Array.isArray(likedTracks) || !prefs || typeof prefs !== 'object' || Array.isArray(prefs)) throw Error('invalid_library');
    return { likedTracks, isBlocked: track => isBlacklisted(track, web ? prefs.blacklist : blacklist) };
  };
};

export function commitDjPlaylist(intent: Parameters<typeof transactDjPlaylist>[1], guard: AppendGuard) {
  return transactDjPlaylist(playlistOwner, intent, guard, readEvidence, rows => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return true;
    const raw = window.localStorage.getItem(PLAYLIST_KEY), expected = JSON.stringify(rows);
    // A legacy import may have insignificant whitespace in an otherwise identical primary.
    return raw !== null && (raw === expected || JSON.stringify(JSON.parse(raw)) === expected);
  });
}
