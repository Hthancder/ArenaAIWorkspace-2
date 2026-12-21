// Local, read-only source. Never heal a corrupt history to an empty list and never serve a backup
// after explicit erasure. Projection and eligibility are deliberately separate from model tools.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Platform} from 'react-native';
import type {ListeningEvent,Track} from '../../types/music';
import {isBlacklisted,type Blacklist} from './libraryTools';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function replaySourceFromStored(historyRaw:string|null,prefsRaw:string|null) {
  const history:unknown=historyRaw===null?[]:JSON.parse(historyRaw),prefs:unknown=prefsRaw===null?{}:JSON.parse(prefsRaw);
  if(!Array.isArray(history)||!record(prefs))throw Error('replay_source_unavailable');
  const bl=prefs.blacklist;
  if(bl!==undefined&&(!record(bl)||!Array.isArray(bl.artists)||bl.artists.some(a=>typeof a!=='string')||
    !Array.isArray(bl.tracks)||bl.tracks.some(t=>!record(t)||typeof t.id!=='string'||typeof t.title!=='string'||typeof t.artist!=='string')))throw Error('replay_source_unavailable');
  // The projection bounds the scan and rejects incomplete/unqualified event records itself.
  return {history:history as ListeningEvent[],blocked:(t:Track)=>isBlacklisted(t,bl as Blacklist|undefined)};
}
export async function readStoredReplaySource(){
  const [history,prefs]=await Promise.all([AsyncStorage.getItem('@holysic/history_v1'),AsyncStorage.getItem('@holysic/preferences_v1')]);
  return replaySourceFromStored(history,prefs);
}

/** Web AsyncStorage uses these same localStorage keys. A same-turn final read closes the window
 * in which another tab can erase an event while the separate async chat-authority check awaits. */
export function replaySourceAtCommit(previous:ReturnType<typeof replaySourceFromStored>){
  if(Platform.OS!=='web')return previous;
  if(typeof window==='undefined')throw Error('replay_source_unavailable');
  return replaySourceFromStored(window.localStorage.getItem('@holysic/history_v1'),window.localStorage.getItem('@holysic/preferences_v1'));
}
