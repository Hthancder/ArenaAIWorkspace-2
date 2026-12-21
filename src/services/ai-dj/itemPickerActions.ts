import { askAiDjItem, pickAiDjItem } from './itemPicker';
import { StorageService } from '../storage/storageService';
import { isBlacklisted } from '../library/libraryTools';
import type { Track } from '../../types/music';

/** Only the display projection enters chat. Device-only evidence is held out of band,
 * checked immediately before inference; it is never serialized or put in the transcript. */
export function askAiDjAboutPlaylist(id:string,name:string){
  askAiDjItem('playlist',name,undefined,async()=>{
    const list=(await StorageService.loadPlaylists()).find(p=>p.id===id);
    return !!list && list.name===name;
  });
}
export function askAiDjAboutTrack(track:Track){
  const title=track.title,artist=track.artist;
  // Keep only fields used by the existing block matcher (not the rich track record).
  const eligibility={id:track.id,title,artist,artists:track.artists?.slice()} as Track;
  askAiDjItem('track',title,artist,async()=>{
    const {blacklist}=await StorageService.loadPreferences();
    return !!pickAiDjItem('track',title,artist) && !isBlacklisted(eligibility,blacklist);
  });
}
