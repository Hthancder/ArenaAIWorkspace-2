import {Platform} from 'react-native';
import {HolySicAudioSessionModule as native} from '../../../modules/holysic-audio-session';
import {lyricsRevision,readLocalPairLyrics} from '../lyrics/lyricsStore';
import {pairVocalCue} from './pairVocalCue';
import type {Track} from '../../types/music';
import {journeyCopy,currentJourneySource} from '../playback/queueCopy';
import {matchingDownload,type DownloadIndex} from '../download/downloadRecord';
import {verifiedAudioFile} from '../download/downloadFiles';
import {isLocalTrack,LocalLibrary} from '../local/localLibrary';
import {readEdge,renderPcm} from './pairedPcm';
import {sustainedPitch,validEdge,MAX_SECONDS,type Edge,type Join} from './phraseJoin';

export const hasRenderer=()=>Platform.OS==='web'
  ? typeof OfflineAudioContext!=='undefined'
  : Platform.OS==='ios' && !!(native?.pairEdge&&native.armSilentPair&&native.beginPair&&native.releasePair&&native.renderPair && native.pairTrimVersion?.()===1);

export async function deviceFile(t:Track,d:DownloadIndex) {
  const row=matchingDownload(t,d);
  const pinned=isLocalTrack(t)?t:row?{...t,savedAlbumAt:row.downloadedAt}:undefined;
  if(!pinned||!currentJourneySource(pinned,d,'device'))throw Error('missing');
  const copy=journeyCopy(pinned,d);
  if(!copy)throw Error('missing');
  let path:string|undefined;
  if(isLocalTrack(t)){
    if(!await LocalLibrary.availableForSuggestion(copy)||!await LocalLibrary.verifyLocal(copy))throw Error('missing');
    path=(await LocalLibrary.locate(copy,true)).uri;
  }else if(row&&await verifiedAudioFile(row))path=row.localUri;
  if(!path || !(Platform.OS==='web'?path.startsWith('blob:'):path.startsWith('file:///')))throw Error('missing');
  return path;
}

// Metadata check before allocating PCM. Only immutable local blobs, never an
// arbitrary URL supplied by the catalogue. Decode serially and bound the pair.
export async function decode(path:string,limit:number,signal:AbortSignal) {
  const blob=await (await fetch(path,{signal})).blob();
  if(signal.aborted)throw Error('cancel');
  if(!blob.size||blob.size>116*1024*1024)throw Error('size');
  const length=await new Promise<number>((resolve,reject)=>{
    const el=new Audio();
    function finish(){
      signal.removeEventListener('abort',finish);
      clearTimeout(timer);
      if(!signal.aborted&&Number.isFinite(el.duration)&&el.duration>0)resolve(el.duration);
      else reject(Error('format'));
      el.onloadedmetadata=el.onerror=null;
      el.removeAttribute('src');el.load();
    }
    const timer=setTimeout(finish,5000);
    el.onloadedmetadata=el.onerror=finish;
    signal.addEventListener('abort',finish,{once:true});
    el.preload='metadata';el.src=path;
  });
  if(length>limit+.01)throw Error('size');
  if(signal.aborted)throw Error('cancel');
  const ctx=new OfflineAudioContext(2,1,44100);
  return ctx.decodeAudioData(await blob.arrayBuffer());
}

export type PairSource={
  a:Edge; b:Edge;
  verify:(current:DownloadIndex)=>Promise<void>;
  render:(join:Join|undefined,full:boolean,signal:AbortSignal)=>Promise<string>;
};

export async function preparePair(tracks:[Track,Track],d:DownloadIndex,signal:AbortSignal,offsets:[number,number]):Promise<PairSource> {
  const files=(data:DownloadIndex)=>Promise.all(tracks.map(t=>deviceFile(t,data)));
  const uris=await files(d);
  if(uris[0]===uris[1])throw Error('missing');
  const revisions=await Promise.all(tracks.map(lyricsRevision));
  const edges:Edge[]=[];
  const cue=(i:number,edge:Edge)=>readLocalPairLyrics(tracks[i]).then(
    hint=>pairVocalCue(hint,offsets[i],edge.frames/edge.rate,i===0));
  const verify=async(current:DownloadIndex)=>{
    if((await Promise.all(tracks.map(lyricsRevision))).some((rev,i)=>rev!==revisions[i]))throw Error('stale');
    const hints=await Promise.all(edges.map((edge,i)=>cue(i,edge)));
    if(hints.some((hint,i)=>hint!==edges[i].voice))throw Error('stale');
    const now=await files(current);
    if(now.some((uri,i)=>uri!==uris[i])||signal.aborted)throw Error('missing');
  };
  const web=Platform.OS==='web';
  const buffers:AudioBuffer[]=[];
  let remaining=MAX_SECONDS;
  for(let i=0;i<2;i++){
    if(signal.aborted)throw Error('cancel');
    if(web){
      const decoded=await decode(uris[i],remaining,signal);
      buffers.push(decoded);
      edges.push(readEdge(decoded,i===0));
    } else {
      if(!native?.pairEdge)throw Error('format');
      const {pilot,...edge}=await native.pairEdge(uris[i],i===0);
      edges.push({...edge,sustained:sustainedPitch(pilot)});
    }
    const edge=edges[i];
    edge.voice=await cue(i,edge);
    if(!validEdge(edge)||edge.rate!==edges[0].rate)throw Error('format');
    remaining-=edge.frames/edge.rate;
    if(remaining<-.00001)throw Error('size');
  }
  const [a,b]=edges;
  return {a,b,verify,async render(join,full,stop){
    if(stop.aborted||signal.aborted)throw Error('cancel');
    if(web){
      const blob=await renderPcm(buffers[0],buffers[1],a,b,join,full,stop);
      if(stop.aborted)throw Error('cancel');
      const uri=URL.createObjectURL(blob);
      stop.addEventListener('abort',()=>URL.revokeObjectURL(uri),{once:true});
      return uri;
    }
    if(!native?.beginPair||!native.releasePair||!native.renderPair)throw Error('format');
    const ticket=native.beginPair();
    stop.addEventListener('abort',()=>native?.releasePair?.(ticket),{once:true});
    return native.renderPair(ticket,uris,[a.stamp,b.stamp],join?.out??[],join?.into??[],[join?.trimA??0,join?.trimB??0],full);
  }};
}
