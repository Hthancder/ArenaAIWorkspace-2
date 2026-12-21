import type {ListeningEvent,Track} from '../../types/music';
import {listenStats,recordingIdentity} from './likedListening';

export type ListeningFilter='local'|'liked'|'fresh';
export type Playable=(t:Track,online:boolean)=>boolean;
export function listeningFilterLabel(key:ListeningFilter,vi:boolean){
  switch(key){
    case 'local':return vi?'Có trên máy':'On this device';
    case 'liked':return vi?'Đã thích':'Liked';
    case 'fresh':return vi?'30 ngày chưa nghe':'Not played in 30 days';
  }
}

// A visit, not a new playlist. Preserve source occurrences, including repeated
// tracks. No history is not the same thing as proof of "never played".
export function buildFilters(likes:readonly Track[],history:readonly ListeningEvent[],canPlay:Playable,now=Date.now()){
  const liked=new Set(likes.map(recordingIdentity));
  const since=now-30*86400000;
  const seen=listenStats(history,now);
  return (song:Track,filter:ListeningFilter)=>{
    if(filter==='local')return canPlay(song,false);
    if(filter==='liked')return liked.has(recordingIdentity(song));
    return (seen.get(recordingIdentity(song))?.last??0)<since;
  };
}

export function playWindow(rows:Track[],canPlay:Playable,online:boolean){
  const playable:Track[]=[];
  const positions=rows.map(row=>canPlay(row,online)?playable.push(row)-1:-1);
  return {playable:playable.length===rows.length?rows:playable,positions};
}
