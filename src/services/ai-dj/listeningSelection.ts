// No provider, player, navigation or I/O. Nothing here can start a song.
// A recording key is for exclusion/scoring, never for substituting one file
// for another. Keep the original reference so the device can check it again.
import type {DownloadedTrackMeta,ListeningEvent,Track} from '../../types/music';
import {deviceArtwork,deviceMediaUri} from '../audio/devicePlayback';
import {primaryArtist} from '../home/tasteSignals';
import {listeningThreshold,recordingKey} from '../home/adaptiveQuick';
import {validIdentity} from '../local/moveIdentity';
import {aiDjTrackIdentity} from './curate';

export type Relation='album'|'artist'|'mix'|'library';
export type FilePick={track:Track;download?:DownloadedTrackMeta};
export type RankedPick=FilePick&{source:Relation;score:number;artist:string;tie:number};
type Choice={
  queue:readonly Track[]; current:Track; files:Iterable<FilePick>; now:number;
  liked:readonly Track[];history:readonly ListeningEvent[];
  blocked:(t:Track)=>boolean;disabled:(t:Track)=>boolean;
  recent:ReadonlySet<string>;
};
const key=(text?:string)=>(text??'').trim().normalize('NFC').toLowerCase();
const artist=(t:Track)=>key(primaryArtist(t));
const code=(t:Track)=>key(t.isrc).replace(/-/g,'');
const hash=(s:string)=>{
  let h=2166136261;
  for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);
  return h>>>0;
};

export function onDeviceTrack(pick:FilePick):Track {
  const {track:t,download:d}=pick;
  // Even if the connection returns, the next song is this particular
  // device copy, not an online resolution for a similarly named edition.
  const row={...t,artworkUrl:deviceArtwork(t,d?.artworkLocalUri)};
  if(d)row.savedAlbumAt=d.downloadedAt;
  delete row.streamUrl;
  return row;
}

export function ordinary(t:Track|undefined|null):t is Track {
  return !!t?.id && !!t.title?.trim() && !t.isLive && !t.synthPreset &&
    t.source!=='synth' && t.source!=='radio' && !t.exactAppleRecording;
}

export function nearTail(index:number,length:number,position:number,duration:number,crossfade:number){
  return index>=0 && index<length && index>=length-2 && Number.isFinite(position) &&
    position>=0 && Number.isFinite(duration) && duration-position>Math.max(6,crossfade+4);
}

// Count actual, consecutive listening, not a wall timer or a jump in the
// playhead. Updates feed a tiny counter outside React; no per-tick setState.
export function listeningStreak(){
  let last:{position:number;at:number}|undefined,heard=0;
  function reset(){heard=0;last=undefined;}
  function sample(position:number,at:number,rate:number){
    const before=last;
    last={position,at};
    if(!before)return {heard,jump:false};
    const elapsed=(at-before.at)/1000;
    const delta=position-before.position;
    const jump=delta<-.08||elapsed<0||elapsed>2.5||delta>elapsed*rate+.75;
    if(jump)heard=0;
    else if(delta>0)heard+=Math.min(delta/rate,elapsed+.05);
    return {heard,jump};
  }
  return {sample,reset};
}

export async function rankNext(input:Choice,active:()=>boolean,yieldTurn=()=>new Promise<void>(done=>setTimeout(done,0))){
  const {current,queue,now}=input;
  const leadArtist=artist(current),album=key(current.album),genre=key(current.genre);
  const ids=new Set<string>(),names=new Set<string>(),codes=new Set<string>();
  const skip=(t:Track)=>{
    ids.add(t.id);names.add(aiDjTrackIdentity(t));
    if(code(t))codes.add(code(t));
  };
  for(const t of queue)skip(t);
  const liked=new Set(input.liked.map(recordingKey));
  const plays=new Map<string,number>();
  const events=new Set<string>();
  for(const e of input.history.slice(0,500)){
    if(!e?.id || events.has(e.id) || e.playbackKind!=='full'||!ordinary(e.track)||
      !Number.isFinite(e.listenedSec)||e.listenedSec<listeningThreshold(e.track)||
      !Number.isFinite(e.playedAt)||e.playedAt>now||now-e.playedAt>28*864e5)continue;
    events.add(e.id);
    if(now-e.playedAt<45*60e3)skip(e.track);
    else {
      const k=recordingKey(e.track);
      plays.set(k,Math.min(3,(plays.get(k)??0)+1));
    }
  }
  let n=0;
  const best:RankedPick[]=[];
  const salt=recordingKey(current)+'/'+Math.floor(now/864e5);
  for(const file of input.files){
    // A large collection must not freeze gestures or lyric highlighting.
    if(++n%96===0)await yieldTurn();
    if(!active())return [];
    const {track:t,download:d}=file;
    if(!ordinary(t)||t.explicit||ids.has(t.id)||input.disabled(t)||input.blocked(t)||
       input.recent.has(t.id)||names.has(aiDjTrackIdentity(t))||codes.has(code(t)))continue;
    if(d){
      if(d.track!==t||t.source==='local'||t.id.startsWith('lf:')||d.ambiguousLegacy||
         !Number.isFinite(d.sizeBytes)||d.sizeBytes<=0||!deviceMediaUri(d.localUri)||
         !Number.isSafeInteger(d.downloadedAt)||d.downloadedAt<=0)continue;
    }else if(t.source!=='local'||!t.id.startsWith('lf:')||!validIdentity(t.localIdentity))continue;
    const who=artist(t);
    const sameArtist=!!leadArtist&&leadArtist===who&&
      (t.source!==current.source||!t.artistId||!current.artistId||t.artistId===current.artistId);
    const sameAlbum=sameArtist&&!!album&&album===key(t.album)&&
      (t.source!==current.source||!t.albumId||!current.albumId||t.albumId===current.albumId);
    const sameGenre=!!genre&&genre===key(t.genre);
    const relation:Relation=sameAlbum?'album':sameArtist?'artist':sameGenre?'mix':'library';
    const k=recordingKey(t);
    const score=(sameAlbum?16:sameArtist?10:0)+(sameGenre?6:0)+(liked.has(k)?5:0)+(plays.get(k)??0);
    const tie=hash(salt+k);
    const at=best.findIndex(b=>b.score<score||b.score===score&&b.tie>tie);
    if(at<0&&best.length>=32)continue;
    best.splice(at<0?best.length:at,0,{...file,source:relation,artist:who,score,tie});
    if(best.length>32)best.pop();
  }
  return best;
}

// Prefer variety without rejecting a small single-artist library. Only
// probe a few finalists, never open a whole folder just to make a suggestion.
export async function chooseVerified(ranked:RankedPick[],verify:(p:FilePick)=>Promise<boolean>,active:()=>boolean){
  const remaining=[...ranked],accepted:RankedPick[]=[];
  const names=new Set<string>(),ids=new Set<string>(),codes=new Set<string>(),artists=new Set<string>();
  let probes=0;
  while(remaining.length&&accepted.length<3&&probes<9&&active()){
    const i=remaining.findIndex(t=>!artists.has(t.artist));
    const pick=remaining.splice(Math.max(0,i),1)[0];
    const t=pick.track,name=aiDjTrackIdentity(t);
    if(ids.has(t.id)||names.has(name)||codes.has(code(t)))continue;
    probes++;
    if(!await verify(pick).catch(()=>false))continue;
    if(!active())return [];
    accepted.push(pick);ids.add(t.id);names.add(name);
    if(code(t))codes.add(code(t));
    if(pick.artist)artists.add(pick.artist);
  }
  return active()?accepted:[];
}
