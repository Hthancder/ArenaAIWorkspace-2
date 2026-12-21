import {Platform} from 'react-native';
import {HolySicAudioSessionModule as native} from '../../../modules/holysic-audio-session';
import {deviceFile,decode} from './pairSource';
import {readLocalPairLyrics,lyricsRevision} from '../lyrics/lyricsStore';
import {pairVocalCue} from './pairVocalCue';
import {readEdge,renderTimeline} from './pairedPcm';
import {planJoin,sustainedPitch,validEdge,MAX_SECONDS,type Edge,type Join,type Blend} from './phraseJoin';
import {timelineOf,type Timeline} from './jukeboxTimeline';
import type {DownloadIndex} from '../download/downloadRecord';
import type {Track,ResolvedStream} from '../../types/music';

export type LiveJukeboxState={phase:'preparing'|'playing'; joined:number};
export function hasLiveJukebox(){
  return Platform.OS==='web'?typeof OfflineAudioContext!=='undefined':
    Platform.OS==='ios'&&!!(native?.pairEdge&&native.beginPair&&native.releasePair&&native.renderJukebox&&native.jukeboxClockVersion?.()===1);
}
export type LiveJukebox={
  timeline:Timeline; media:ResolvedStream[]; tracks:Track[]; uri:string;
};

export async function prepareLiveJukebox(tracks:Track[],d:DownloadIndex,style:Blend,offsets:number[],stop:AbortSignal):Promise<LiveJukebox|undefined>{
  if(stop.aborted||!hasLiveJukebox())return;
  const web=Platform.OS==='web';
  const tails:Edge[]=[],heads:Edge[]=[],inputs:AudioBuffer[]=[],chosen:Track[]=[],sources:ResolvedStream[]=[],revisions:string[]=[];
  const joins:Join[]=[];
  let remains=MAX_SECONDS;
  const evidence=async(t:Track,offset:number,duration:number)=>{
    const title=await readLocalPairLyrics(t);
    return [pairVocalCue(title,offset,duration,true),pairVocalCue(title,offset,duration,false)];
  };
  for(let i=0;i<tracks.length&&i<3;i++){
    if(stop.aborted)return;
    const t=tracks[i];
    try{
      const uri=await deviceFile(t,d);
      if(sources.some(a=>a.url===uri))break;
      let a:Edge,b:Edge,input:AudioBuffer|undefined;
      if(web){
        input=await decode(uri,remains,stop);
        a=readEdge(input,true);b=readEdge(input,false);
      } else {
        const bridge=native!;
        const edge=async(tail:boolean)=>{
          const {pilot,...facts}=await bridge.pairEdge!(uri,tail);
          return {...facts,sustained:sustainedPitch(pilot)};
        };
        a=await edge(true);b=await edge(false);
      }
      if(stop.aborted)return;
      if(!validEdge(a)||!validEdge(b)||a.frames!==b.frames||a.rate!==b.rate||a.frames/a.rate>remains)break;
      const revision=await lyricsRevision(t);
      [a.voice,b.voice]=await evidence(t,offsets[i],a.frames/a.rate);
      if(i){
        const choices:Blend[]=style==='long'?['long','flow','short']:style==='flow'?['flow','short']:['short'];
        let join:Join|undefined;
        for(const candidate of choices){join=planJoin(tails[i-1],b,candidate);if(join)break}
        if(!join)break;
        // A low-duration middle recording cannot sustain two disjoint ramps.
        try{timelineOf([...tails,a],[...joins,join])}catch{break}
        joins.push(join);
      }
      if(input)inputs.push(input);
      remains-=a.frames/a.rate;
      revisions.push(revision);
      chosen.push(t);tails.push(a);heads.push(b);
      sources.push({url:uri,source:'offline',sourceLabel:'Jukebox · Local',qualityLabel:'PCM',codec:'PCM',isOffline:true,diagnostics:[]});
    }catch{break}
  }
  if(!joins.length||stop.aborted)return;
  const timeline=timelineOf(tails,joins);
  const verify=async()=>{
    for(let i=0;i<chosen.length;i++){
      if(stop.aborted || await lyricsRevision(chosen[i])!==revisions[i] || await deviceFile(chosen[i],d)!==sources[i].url)
        throw Error('stale');
      const [a,b]=await evidence(chosen[i],offsets[i],tails[i].frames/tails[i].rate);
      if(tails[i].voice!==a||heads[i].voice!==b)throw Error('stale');
    }
  };
  await verify();
  let uri:string;
  if(web){
    const blob=await renderTimeline(inputs,timeline,joins,stop);
    if(stop.aborted)return;
    uri=URL.createObjectURL(blob);
    stop.addEventListener('abort',()=>URL.revokeObjectURL(uri),{once:true});
  }else{
    const n=native!;
    const id=n.beginPair!();
    stop.addEventListener('abort',()=>n.releasePair!(id),{once:true});
    uri=await n.renderJukebox!(id,sources.map(x=>x.url),tails.map(x=>x.stamp),
      joins.map(x=>[x.trimA,x.trimB]),joins.map(x=>x.out),joins.map(x=>x.into));
  }
  await verify();
  if(!stop.aborted)return {timeline,uri,media:sources,tracks:chosen};
}
