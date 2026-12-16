import {playlistOwner} from '../storage/playlistOwner';
// Minimal local boundary for the workbench. It doesn't enumerate saved libraries to personalize a
// query: it checks only eligibility, and reads the playlist collection only on an approved Save.
import type {Playlist,Track} from '../../types/music';
import {isBlacklisted,type Blacklist} from '../library/libraryTools';
import {appDurable} from '../storage/store';
import type {MixPublicTrack} from './mixWorkspace';
export const mixPreferencesKey='@holysic/preferences_v1';
export async function eligibleMixRows(rows:readonly MixPublicTrack[]):Promise<MixPublicTrack[]>{
  if(!rows.length)return [];
  const value=await appDurable.read<Record<string,unknown>>(mixPreferencesKey,{fallback:{},backup:false,validate:v=>v!==null&&typeof v==='object'&&!Array.isArray(v)});
  if(value.source!=='empty'&&value.source!=='stored')throw Error('mix_eligibility_unknown');
  return filterEligibleMixRows(rows,value.value);
}
// Identical block decisions without invoking durable storage repair or backup.
export function filterEligibleMixRows(rows:readonly MixPublicTrack[],prefs:unknown):MixPublicTrack[]{
  if(!prefs||typeof prefs!=='object'||Array.isArray(prefs))throw Error('mix_eligibility_unknown');
  const bl=(prefs as {blacklist?:Blacklist}).blacklist;
  if(bl!==undefined && (!bl || !Array.isArray(bl.tracks)||!Array.isArray(bl.artists)||
      bl.artists.some(a=>typeof a!=='string')||bl.tracks.some(t=>!t||typeof t.title!=='string'||typeof t.artist!=='string'||typeof t.id!=='string')))throw Error('mix_eligibility_unknown');
  return rows.filter(t=>!isBlacklisted({id:'itunes-'+t.id,source:'itunes',artworkUrl:'',title:t.title,artist:t.artist,durationSec:t.durationSec??0},bl));
}
// Called only under the exclusive workspace Save disposition. Match by stable operation ID, never by
// editable title. Finding the old ID is success; do not overwrite user edits to its title or tracks.
export async function insertMixPlaylistOnce(jobId:string,name:string,tracks:Track[],guard:()=>Promise<void>):Promise<boolean>{
  if(!/^[a-z0-9-]{1,96}$/i.test(jobId)||!tracks.length)return false;
  const id='pl-dj-recipe-'+jobId;
  return playlistOwner.mutate(async rows=>{
    // The same lock used by ALL ordinary playlist mutations holds from fresh read through write.
    await guard();if(rows.some(p=>p?.id===id))return rows;
    const now=Date.now(),p:Playlist={id,name,description:'HolySic DJ',tracks,trackIds:tracks.map(t=>t.id),
      coverUrl:tracks[0]?.artworkUrl,coverTint:'#10B981',createdAt:now,updatedAt:now};
    return [p,...rows];
  });
}
