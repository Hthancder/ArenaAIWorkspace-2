import AsyncStorage from '@react-native-async-storage/async-storage';
import {Platform,Vibration} from 'react-native';
import {HolySicAudioSessionModule as native} from '../../../modules/holysic-audio-session';
import type {HolySicPreferences} from '../../constants/preferences';
import {cueWave,sounds} from './cueModel';

const key='@holysic/custom-cue-v1';
type Clip={name:string;mime:string;data:string};
const presets=new Map<string,Clip>();
let web:HTMLAudioElement|undefined;
let version=0;
let owner:'automatic'|'preview'|undefined;
export async function storedCue():Promise<Clip|undefined>{
  const raw=await AsyncStorage.getItem(key);
  if(!raw)return;
  let clip: Partial<Clip> | undefined;
  try { clip=JSON.parse(raw); } catch { return; }
  if(typeof clip?.data==='string'&&clip.data.length<=700000&&typeof clip.name==='string'
    &&typeof clip.mime==='string'&&/^audio\/(wav|mpeg|mp4|aac)$/.test(clip.mime))
    return {data:clip.data,name:clip.name,mime:clip.mime};
}
export const removeCue=()=>AsyncStorage.removeItem(key);
function source(clip:Clip){return 'data:'+clip.mime+';base64,'+clip.data}

export async function pickCue(signal?:AbortSignal){
  const picker=await import('expo-document-picker');
  const result=await picker.getDocumentAsync({type:'audio/*',base64:false,copyToCacheDirectory:true,multiple:false});
  if(result.canceled||signal?.aborted)return;
  const item=result.assets[0];
  const mime=({mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',aac:'audio/aac'} as Record<string,string>)[item.name.split('.').pop()?.toLowerCase()||''];
  if(Platform.OS==='web'&&item.uri.startsWith('blob:'))URL.revokeObjectURL(item.uri);
  const file=Platform.OS==='web'?item.file:new (await import('expo-file-system')).File(item.uri);
  if(!mime||!file?.size||file.size>524288)throw Error('size');
  const data=Platform.OS==='web'?encode(new Uint8Array(await file.arrayBuffer())):await (file as import('expo-file-system').File).base64();
  const clip={data,mime,name:item.name.slice(0,120)};
  if(Platform.OS==='web'){
    const el=new Audio();
    try{
      await new Promise<void>((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('timeout')),4500);
        el.onloadedmetadata=()=>{clearTimeout(timer);el.duration>0&&el.duration<=3?resolve():reject(Error('duration'))};
        el.onerror=()=>{clearTimeout(timer);reject(Error('decode'))};
        el.preload='metadata';el.src=source(clip);
      });
    }finally{el.onloadedmetadata=el.onerror=null;el.removeAttribute('src')}
  }else if(!await native?.prepareCue?.(data))throw Error('decode');
  if(signal?.aborted)return;
  await AsyncStorage.setItem(key,JSON.stringify(clip));
  return clip.name;
}
function encode(bytes:Uint8Array){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out='';
  for(let i=0;i<bytes.length;i+=3){
    const n=(bytes[i]<<16)|((bytes[i+1]||0)<<8)|(bytes[i+2]||0);
    out+=alphabet[n>>>18]+alphabet[(n>>>12)&63]+
      (i+1<bytes.length?alphabet[(n>>>6)&63]:'=')+(i+2<bytes.length?alphabet[n&63]:'=');
  }
  return out;
}
export function stopCue(only?:'automatic'|'preview'){
  if(only && owner!==only)return;
  version++;
  owner=undefined;
  if(web){
    web.pause();
    web.removeAttribute('src');
    web=undefined;
  }
  void native?.stopCue?.().catch(()=>{});
}
export async function playCue(p:HolySicPreferences,preview=false,gain=1){
  const sound=p.songCue;
  if(!p.songCueVibrate&&(!sound||sound==='off'))return;
  stopCue();
  const mine=version;
  owner=preview?'preview':'automatic';
  if(p.songCueVibrate)Vibration.vibrate(55);
  if(!gain||!sound||sound==='off'||!sounds.includes(sound)||(!preview&&p.bitPerfect))return;
  const volume=gain*Math.max(.02,Math.min(.7,(p.songCueLevel||25)/100));
  let clip=presets.get(sound);
  if(sound==='custom')clip=await storedCue();
  else if(!clip){
    clip={data:encode(cueWave(sound)),name:sound,mime:'audio/wav'};
    presets.set(sound,clip);
  }
  if(mine!==version)return;
  if(!clip)throw Error('missing');
  if(Platform.OS==='web'){
    web=new Audio(source(clip));web.volume=volume;await web.play();
  }else if(!await native?.playCue?.(clip.data,volume))throw Error('player');
}
