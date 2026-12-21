import type { Playlist, Track } from '../../types/music';
import { playlistOwner } from '../storage/playlistOwner';
import { isBlacklisted } from '../library/libraryTools';
import { readScheduleBlacklist,readScheduleMusic } from './musicScheduleStore';
import { resolveAiDjConfirmedTracks,type ReviewableAiDjProposal } from './confirmProposal';
import { exactReceiptRow,readChatPlaylistReceipt,type ChatPlaylistReceipt } from './chatPlaylistReceipt';

// The caller has already persisted this exact action's pending receipt. A recovered receipt
// is read-only; this function is reached only from the original explicit Save gesture.
export async function saveChatPlaylist(r:ChatPlaylistReceipt,name:string,description:string,proposal:ReviewableAiDjProposal,
    guard:()=>Promise<()=>boolean>, sourceCurrent?:(current:readonly Playlist[])=>boolean) :Promise<'applied'|'not_applied'|'unknown'>{
  if(!readChatPlaylistReceipt(r)||r.status!=='pending'||!proposal.tracks.length||r.count!==proposal.tracks.length)return 'not_applied';
  return playlistOwner.mutateObserved(async (playlists:Playlist[])=>{
    if(playlists.some(p=>p.id===r.id))throw Error('Existing receipt');
    const current=await guard();if(!current())throw Error('Changed authorization');
    const needsLikes=!!proposal.libraryTrackOrigins?.some(o=>o.collection==='liked');
    const [{liked},blacklist]=await Promise.all([readScheduleMusic(needsLikes,false),readScheduleBlacklist()]);
    // A second tab can revoke a like or block a track while asynchronous reads are in flight.
    // On web use primary values at this exact boundary, not an eventually delivered storage event.
    const web=typeof window!=='undefined'&&typeof document!=='undefined';
    const finalLikes=web&&needsLikes?JSON.parse(window.localStorage.getItem('@holysic/liked_tracks_v1')??'[]'):liked;
    const prefs=web?JSON.parse(window.localStorage.getItem('@holysic/preferences_v1')??'{}'):undefined;
    if(!Array.isArray(finalLikes)||(web&&(!prefs||typeof prefs!=='object'||Array.isArray(prefs))))throw Error('Library unavailable');
    const finalBlacklist=web?prefs.blacklist:blacklist;
    const {tracks,omitted}=resolveAiDjConfirmedTracks(proposal,{allowLibrary:true,likedTracks:finalLikes,playlists,
      isBlocked:(t:Track)=>isBlacklisted(t,finalBlacklist)});
    if(!current()||(sourceCurrent&&!sourceCurrent(playlists))||omitted||tracks.length!==r.count)throw Error('Changed selection');
    return [{id:r.id,createdAt:r.createdAt,updatedAt:r.createdAt,name,description,tracks,trackIds:tracks.map(t=>t.id),
      coverUrl:tracks[0]?.artworkUrl,coverTint:'#10B981'},...playlists];
  },rows=>!!exactReceiptRow(r,rows));
}
