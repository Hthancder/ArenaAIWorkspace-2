import type { Track, DownloadedTrackMeta, ListeningEvent } from '../../types/music';
import { deviceArtwork, privateDeviceTrack } from '../audio/devicePlayback';
import { primaryArtist } from './tasteSignals';

type Input = {
  history: ListeningEvent[]; liked: Track[]; local: Track[];
  downloads: Record<string,DownloadedTrackMeta>; online:boolean;
  catalog:Track[]; blocked:(t:Track)=>boolean; current?:string; turn:number; now:number;
};

// Personal ranking stays on the device. Recover a missing local reference only
// from the actual library index, never by searching its title on the network.
export function quickPlay({history,liked,local,downloads,online,catalog,blocked,current,turn,now}:Input) {
  const artist=(t:Track)=>primaryArtist(t).toLowerCase();
  const device=new Map(local.map(t=>[t.id,t]));
  const recent=new Map<string,number>();
  const affinity=new Map<string,number>();
  const likes=new Set(liked.map(t=>t.id));
  for(const e of history.slice(0,500)){
    const age=(now-e.playedAt)/86400000;
    if(age<0||age>30||e.track.isLive||blocked(e.track)||!Number.isFinite(e.listenedSec)||!Number.isFinite(age)||e.listenedSec<Math.min(15,(e.track.durationSec||60)/2))continue;
    const key=artist(e.track);
    const weight=Math.min(1,e.listenedSec/90)/(1+age/7);
    if(key)affinity.set(key,(affinity.get(key)||0)+weight);
    recent.set(e.track.id,(recent.get(e.track.id)||0)+weight);
  }
  const candidates=new Map<string,Track>();
  const saved=Object.values(downloads).filter(d=>d.localUri).map(d=>d.track);
  const add=(t:Track)=>{
    if(!t?.id||t.isLive||t.source==='radio'||t.id===current||candidates.has(t.id)||blocked(t))return;
    const d=downloads[t.id];
    const file=device.get(t.id) || (d?.localUri?d.track:undefined);
    if(!file&&(!online||privateDeviceTrack(t)||t.savedAlbumAt!==undefined))return;
    if(file&&blocked(file))return;
    candidates.set(t.id,!online&&file?{...file,artworkUrl:deviceArtwork(file,d?.artworkLocalUri)}:file||t);
  };
  liked.forEach(add);local.forEach(add);saved.forEach(add);
  history.slice(0,160).forEach(e=>{if(recent.has(e.track.id))add(e.track)});
  if(online)catalog.forEach(add);
  const ranked=Array.from(candidates.values(),(t,i)=>{
    const match=(affinity.get(artist(t))||0)+(recent.get(t.id)||0);
    return {t,i,match,score:Math.min(10,match)*4+(likes.has(t.id)?2:0)+(device.has(t.id)||downloads[t.id]?1:0)};
  }).sort((a,b)=>b.score-a.score||a.i-b.i);
  // Distribute different artists across the first page before repeats.
  const used=new Set<string>();
  const first:typeof ranked=[],rest:typeof ranked=[];
  for(const item of ranked){
    const key=artist(item.t)||item.t.id;
    (used.has(key)?rest:first).push(item);used.add(key);
  }
  const list=first.concat(rest);
  const at=list.length ? (turn*(list.length>4?4:1))%list.length : 0;
  const page=list.slice(at,at+16);
  if(page.length<16)page.push(...list.slice(0,Math.min(at,16-page.length)));
  return {tracks:page.map(r=>r.t),reason:page.some(r=>r.match>0)?'recent':
    page.some(r=>r.score>0)?'library':'catalog'};
}
