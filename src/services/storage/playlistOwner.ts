import {Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {Playlist} from '../../types/music';
import {appDurable} from './store';
import {PLAYLIST_KEY,PLAYLIST_LOCK,createPlaylistOwner} from './playlistMutations';
async function exclusive<T>(fn:()=>Promise<T>):Promise<T>{
  if(Platform.OS!=='web')return fn();
  const locks=typeof navigator!=='undefined'?navigator.locks:undefined;
  // No unsafe full-snapshot fallback: allow browsing, clearly fail writes if tabs cannot coordinate.
  if(!locks?.request)throw Error('playlist_lock_unavailable');
  return locks.request(PLAYLIST_LOCK,{mode:'exclusive'},fn);
}
export const playlistOwner=createPlaylistOwner(exclusive,async()=>{
  // Mutation reads ONLY primary bytes. Durable's backup recovery is an intentional
  // boot operation; it must never replace newer unreadable data during a user edit.
  const raw=await AsyncStorage.getItem(PLAYLIST_KEY);if(raw===null)return [];
  const rows:unknown=JSON.parse(raw);
  if(!Array.isArray(rows)||rows.some(p=>!p||typeof p.id!=='string'||!p.id)||
    new Set(rows.map(p=>p.id)).size!==rows.length)throw Error('playlist_storage_unavailable');
  return rows as Playlist[];
},rows=>appDurable.writeChecked(PLAYLIST_KEY,rows));
export function onPlaylistOwnerChange(fn:()=>void){
  const off=playlistOwner.subscribe(fn);
  const external=(e:StorageEvent)=>{if(e.key===null||e.key===PLAYLIST_KEY)fn();};
  if(Platform.OS==='web'&&typeof window!=='undefined')window.addEventListener('storage',external);
  return ()=>{off();if(Platform.OS==='web'&&typeof window!=='undefined')window.removeEventListener('storage',external);};
}
