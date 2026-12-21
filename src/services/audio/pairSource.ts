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
import {sustainedPitch,validEdge,MAX_SECONDS,WINDOW,type Edge,type Join} from './phraseJoin';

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

// Read only bounded local bytes before allocating PCM. WAV and FLAC carry
// a length in their headers; this is also usable when a browser's media
// element cannot supply metadata for a supported Web Audio bitstream.
async function embeddedDuration(blob:Blob):Promise<number|undefined> {
  const v=new DataView(await blob.slice(0,65536).arrayBuffer());
  if(v.byteLength<16)return;
  if(v.getUint32(0)===0x664c6143&&v.byteLength>=42&&(v.getUint8(4)&127)===0){
    const top=v.getUint32(18),rate=top>>>12;
    const count=(top&15)*0x100000000+v.getUint32(22);
    if(rate>0&&count>0)return count/rate;
  }
  if(v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645)return;
  let byteRate=0;
  for(let at=12;at+8<=v.byteLength;){
    const type=v.getUint32(at),size=v.getUint32(at+4,true);
    if(type===0x666d7420&&size>=16&&at+24<=v.byteLength)byteRate=v.getUint32(at+16,true);
    if(type===0x64617461&&byteRate>0&&size>0&&at+8+size<=blob.size)return size/byteRate;
    at+=8+size+(size&1);
  }
}
export async function decode(path:string,limit:number,signal:AbortSignal) {
  if(!path.startsWith('blob:')||signal.aborted)throw Error('cancel');
  const response=await fetch(path,{signal});
  if(!response.ok)throw Error('missing');
  const blob=await response.blob();
  if(signal.aborted)throw Error('cancel');
  if(!blob.size||blob.size>116*1024*1024)throw Error('size');
  let length=await embeddedDuration(blob);
  if(length===undefined)length=await new Promise<number>((resolve,reject)=>{
    const el=new Audio();
    const settle=()=>{
      signal.removeEventListener('abort',settle);
      clearTimeout(timer);
      if(!signal.aborted&&Number.isFinite(el.duration)&&el.duration>0)resolve(el.duration);
      else reject(Error(signal.aborted?'cancel':'format'));
      el.onloadedmetadata=el.onerror=null;
      el.removeAttribute('src');el.load();
    };
    const timer=setTimeout(settle,5000);
    signal.addEventListener('abort',settle,{once:true});
    if(signal.aborted){settle();return;}
    el.onloadedmetadata=el.onerror=settle;
    el.preload='metadata';el.src=path;
  });
  if(length>limit+.01)throw Error('size');
  if(length<WINDOW-.01)throw Error('short');
  if(signal.aborted)throw Error('cancel');
  const ctx=new OfflineAudioContext(2,1,44100);
  const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
  if(signal.aborted)throw Error('cancel');
  if(decoded.duration>limit+.01)throw Error('size');
  if(decoded.duration<WINDOW)throw Error('short');
  if(decoded.numberOfChannels<=2)return decoded;
  // Standard Web Audio speaker downmix for supported surround files. Source
  // stays untouched, and only the audition signal reaches the existing lane.
  const mix=new OfflineAudioContext(2,decoded.length,decoded.sampleRate);
  const headroom=mix.createGain();
  headroom.channelCount=2;
  headroom.channelCountMode='explicit';
  headroom.channelInterpretation='speakers';
  // Coherent centre/surround content can sum above unity even though every
  // input channel is valid. Keep the standard fold-down, reserving headroom
  // before the edge analyser rather than clipping or rejecting the recording.
  headroom.gain.value=decoded.numberOfChannels===6?1/(1+Math.SQRT2):1/Math.sqrt(decoded.numberOfChannels);
  headroom.connect(mix.destination);
  const node=mix.createBufferSource();
  node.buffer=decoded;
  node.connect(headroom);
  node.start();
  const stereo=await mix.startRendering();
  if(signal.aborted)throw Error('cancel');
  return stereo;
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
    if(!validEdge(edge))throw Error('format');
    if(edge.rate!==edges[0].rate)throw Error('rate');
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
