import type {LikedOrder} from '../../constants/preferences';
import type {ListeningEvent,Track} from '../../types/music';
import {matchingDownload,type DownloadIndex} from '../download/downloadRecord';
import {privateDeviceTrack,deviceMediaUri} from '../audio/devicePlayback';
import {primaryArtist} from '../home/tasteSignals';
import {measuredSeconds} from '../playback/scheduledTrackSelection';

export const orders=['saved','rotation','revisit','variety'] as const;
export function likedLabel(order:LikedOrder,vi:boolean){
  switch(order){
    case 'rotation':return vi?'Nghe nhiều':'Most played';
    case 'revisit':return vi?'Lâu chưa nghe':'Rediscover';
    case 'variety':return vi?'Đổi nghệ sĩ':'Artist rotation';
    default:return vi?'Mới thích':'Recently liked';
  }
}
export const recordingIdentity=(t:Track)=>JSON.stringify([t.source,t.id,t.localIdentity,t.albumId,t.isrc,t.videoId]);

export function listenStats(history:readonly ListeningEvent[],now=Date.now()){
  const stats=new Map<string,{n:number;last:number}>();
  for(const e of history){
    if(!Number.isFinite(e.playedAt)||e.playedAt<=0||e.playedAt>now||!Number.isFinite(e.listenedSec)||
       e.playbackKind==='preview'||e.track.isLive||e.listenedSec<Math.min(30,(measuredSeconds(e.track)||60)/2))continue;
    const key=recordingIdentity(e.track),s=stats.get(key)??{n:0,last:0};
    ++s.n;s.last=Math.max(s.last,e.playedAt);stats.set(key,s);
  }
  return stats;
}

// The saved order is the tiebreaker, never rewritten. Picks without listening
// evidence remain reachable, but are not presented as long-forgotten plays.
export function orderLikes(likes:Track[],history:readonly ListeningEvent[],order:LikedOrder,now=Date.now()){
  if(!order||order==='saved'||likes.length<2)return likes;
  if(order==='variety'){
    const seen=new Map<string,number>(),rounds:Track[][]=[];
    for(const t of likes){
      const artist=primaryArtist(t).normalize('NFC').toLowerCase()||t.id;
      const round=seen.get(artist)||0;
      (rounds[round]??=[]).push(t);
      seen.set(artist,round+1);
    }
    return rounds.flat();
  }
  const stats=listenStats(history,now);
  if(!stats.size)return likes;
  const ranked=likes.map((t,index)=>({t,index,...stats.get(recordingIdentity(t))}));
  if(!ranked.some(row=>row.n))return likes;
  ranked.sort((a,b)=>(order==='revisit'?(a.last??Infinity)-(b.last??Infinity):
    (b.n||0)-(a.n||0)||(b.last||0)-(a.last||0))||a.index-b.index);
  return ranked.map(x=>x.t);
}

// Keep unavailable favourites visible for management. Play as a set only
// includes candidate recordings for this connection; the player still verifies
// the actual file/stream at playback time, never a title-only substitute.
export function listeningSet(ordered:Track[],online:boolean,downloads:DownloadIndex,files:readonly {track:Track;size:number}[],
  blocked:(t:Track)=>boolean){
  const playable=canListen(downloads,files,blocked);
  return ordered.filter(t=>playable(t,online));
}

// Index local files once, even when several playlist rows and menus share the result.
export function canListen(downloads:DownloadIndex,files:readonly {track:Track;size:number}[],
  blocked:(t:Track)=>boolean){
  const indexed=new Map(files.filter(f=>f.size>0).map(f=>[f.track.id,f.track]));
  return (t:Track,online:boolean)=>{
    if(blocked(t))return false;
    if(t.source==='synth'||t.synthPreset)return true;
    if(t.source==='local'||t.id.startsWith('lf:')){
      const file=indexed.get(t.id);
      return !!file&&!blocked(file)&&(!t.localIdentity||t.localIdentity===file.localIdentity);
    }
    const d=matchingDownload(t,downloads);
    if(d)return !d.ambiguousLegacy&&d.sizeBytes>0&&deviceMediaUri(d.localUri)&&!blocked(d.track);
    return online&&!privateDeviceTrack(t)&&t.savedAlbumAt===undefined;
  };
}

export function likedRuntime(set:readonly Track[],vi:boolean){
  let seconds=0;
  for(const track of set){
    if(track.isLive||!measuredSeconds(track))return '';
    seconds+=measuredSeconds(track);
  }
  if(seconds<60)return '';
  const m=Math.round(seconds/60),h=Math.floor(m/60);
  return (h?h+(vi?' giờ':' hr'):'')+(m%60?(h?' ':'')+m%60+(vi?' phút':' min'):'');
}
