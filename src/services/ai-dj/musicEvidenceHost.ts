// These receipts are short-lived and never persisted. Recheck after async reads, before
// each provider handoff and before publishing the answer. Ongoing listening may add later
// events: bind the window to the turn start, not an ever-moving Date.now().
import {Platform} from 'react-native';
import type {Playlist,Track} from '../../types/music';
import {readStoredReplaySource,replaySourceAtCommit,replaySourceFromStored} from '../library/replaySource';
import {readDjLyricEvidence} from '../lyrics/lyricsStore';
import {PLAYLIST_KEY} from '../storage/playlistMutations';
import {listeningPatterns,stillRecorded,recordingStamp,type PatternQuery,type RecordingRef,type SongHost} from './songEvidence';

const cancel=():never=>{throw {code:'cancelled'};};

export function musicEvidenceHost(turnBegan:number,current:()=>{likedTracks:readonly Track[];playlists:readonly Playlist[];isBlocked:(t:Track)=>boolean},
  check:()=>Promise<void>,invalidate:()=>void){
  const windows:{query:PatternQuery;proof:ReadonlyMap<string,number>}[]=[];
  const requests:{ref:RecordingRef;lyrics:boolean;stamp:string}[]=[];
  async function fromHistory(q:PatternQuery){
    const stored=await readStoredReplaySource();
    await check();
    const source=replaySourceAtCommit(stored);
    return listeningPatterns(q,source.history,t=>source.blocked(t)||current().isBlocked(t),turnBegan);
  }
  function eligible(ref:RecordingRef){
    const state=current();
    if(state.isBlocked(ref.track))return false;
    if(ref.origin==='listening')return windows.length>0;
    const web=Platform.OS==='web';
    if(web&&replaySourceFromStored(null,window.localStorage.getItem('@holysic/preferences_v1')).blocked(ref.track))return false;
    const collection=ref.origin==='liked'
      ?web?JSON.parse(window.localStorage.getItem('@holysic/liked_tracks_v1')??'[]'):state.likedTracks
      :(web?JSON.parse(window.localStorage.getItem(PLAYLIST_KEY)??'[]'):state.playlists)
        .find((p:Playlist)=>p.id===ref.playlistId&&!p.isSystem)?.tracks;
    return Array.isArray(collection)&&collection.some((t:Track)=>t.id===ref.track.id&&recordingStamp(t)===recordingStamp(ref.track));
  }
  async function read(ref:RecordingRef,lyrics:boolean){
    if(!eligible(ref))return cancel();
    const value=lyrics?await readDjLyricEvidence(ref.track):undefined;
    await check();
    if(!eligible(ref))return cancel();
    return value;
  }
  const host:SongHost={
    async listeningPatterns(q,signal){
      const w=await fromHistory(q);
      if(signal.aborted)return cancel();
      windows.push({query:q,proof:w.proof});
      return w;
    },
    async recordingLyrics(ref,lyrics,signal){
      const result=await read(ref,lyrics);
      if(signal.aborted)return cancel();
      requests.push({ref,lyrics,stamp:JSON.stringify(result??null)});
      return result;
    },
  };
  async function verify(){
    if(!windows.length&&!requests.length)return;
    try{
      for(const r of requests)if(JSON.stringify(await read(r.ref,r.lyrics)??null)!==r.stamp)cancel();
      for(const w of windows)if(!stillRecorded(w.proof,(await fromHistory(w.query)).proof))cancel();
      await check();
    }catch{invalidate();cancel();}
  }
  return {host,verify};
}
