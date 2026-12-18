// An echo is not a claim that a listener likes or has played a recording.
// It is a reversible selection helper, derived from two independent, still
// provable Chat saves. No content or list of tracks is cached or transferred.
import {publicCopyRow} from './savedDraftCopy';
import {liveMarks,pattern,type Rhythm} from './miuRhythm';
import type {Playlist,Track} from '../../types/music';
import type {AiDjSession} from './sessions';

function edition(t:Track){
  if(!t.id||!t.source||!t.title||!t.artist||!Number.isFinite(t.durationSec)||
    t.durationSec<=0||t.isLive||t.durationEstimated||t.localIdentity)return;
  return JSON.stringify([t.source,t.id,t.artistId,t.title,t.artist,t.artists,t.albumId,t.album,
    t.albumPosition,t.durationSec,t.explicit,t.isrc,t.videoId,t.releaseYear]);
}
export function echoStamps(row:Rhythm,now=Date.now()){
  const patternNow=pattern(row,'save',now);
  if(!patternNow?.ready||patternNow.choice!=='some')return;
  const recent=liveMarks(row,now).filter(m=>m.choice==='some').slice(0,2);
  if(!recent[0]?.pick||!recent[1]?.pick||recent[0].pick===recent[1].pick)return;
  return recent;
}
export function matchEcho(row:Rhythm,tracks:readonly Track[],chats:readonly AiDjSession[],
  lists:readonly Playlist[],now=Date.now()){
  const recent=echoStamps(row,now);
  if(!recent||!Array.isArray(lists)||tracks.length<2||tracks.length>40)return;
  const stamps=new Map(recent.map(m=>['v1:'+m.pick,m.at]));
  const proofs=new Set<string>(),keys=new Set<string>();
  for(const chat of chats)for(const turn of chat.turns){
    const receipt=turn.playlistReceipt,digest=receipt?.publicCopyV1;
    if(!receipt||!digest||!stamps.has(digest))continue;
    if(proofs.has(digest)||turn.role!=='assistant'||!turn.messageOnly||turn.privateScopes?.length||
      receipt.createdAt>stamps.get(digest)!||stamps.get(digest)!-receipt.createdAt>300_000)return;
    const saved=publicCopyRow(receipt,lists);
    if(!saved)return;
    proofs.add(digest);
    for(const t of saved.tracks){
      const key=edition(t);
      if(key)keys.add(key);
    }
  }
  if(proofs.size!==2)return;
  const rows=tracks.map(edition);
  if(rows.some(x=>!x)||new Set(rows).size!==rows.length)return;
  const same:number[]=[],rest:number[]=[];
  rows.forEach((v,i)=>(keys.has(v!)?same:rest).push(i));
  if(!same.length||!rest.length)return;
  return {same,rest};
}
