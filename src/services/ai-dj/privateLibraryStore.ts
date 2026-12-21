import { isBlacklisted } from '../library/libraryTools';
import { PLAYLIST_KEY } from '../storage/playlistMutations';
import { readScheduleBlacklist, readScheduleMusic, SCHEDULE_PREFERENCES_KEY } from './musicScheduleStore';
import type { PrimaryLibrary } from './privateLibrary';

const LIKES='@holysic/liked_tracks_v1';
export const affectsPrivateLibrary=(key:string|null)=>!key||key===LIKES||key===PLAYLIST_KEY||key===SCHEDULE_PREFERENCES_KEY;

// On web a different tab can change a primary without a storage event reaching
// this one yet. Read synchronously at the last boundary; never fall back to a
// backup after removal. Native re-reads the requested stores at each boundary.
export const readPrivateLibrary:PrimaryLibrary=async(likes,lists)=>{
  if(typeof window!=='undefined'&&typeof document!=='undefined')return ()=>{
    const read=(key:string)=>JSON.parse(window.localStorage.getItem(key)??'[]');
    const likedTracks=likes?read(LIKES):[], playlists=lists?read(PLAYLIST_KEY):[];
    const prefs=JSON.parse(window.localStorage.getItem(SCHEDULE_PREFERENCES_KEY)??'{}');
    if(!Array.isArray(likedTracks)||!Array.isArray(playlists)||!prefs||typeof prefs!=='object'||Array.isArray(prefs))
      throw Error('unavailable_library');
    return {likedTracks,playlists,isBlocked:track=>isBlacklisted(track,prefs.blacklist)};
  };
  const [{liked,playlists},blacklist]=await Promise.all([readScheduleMusic(likes,lists),readScheduleBlacklist()]);
  return ()=>({likedTracks:liked,playlists,isBlocked:track=>isBlacklisted(track,blacklist)});
};
