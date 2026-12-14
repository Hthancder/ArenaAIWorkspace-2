import {useCallback,useEffect,useRef,type Dispatch,type SetStateAction} from 'react';
import {AppState,Platform} from 'react-native';
import type {Track} from '../types/music';
import {readListeningSettings,useListeningSettings} from './useListeningSettings';
import {listeningAuthority} from '../services/ai-dj/listeningPolicy';
import {AI_SETTINGS_STORAGE_KEY} from '../services/ai/settings/settingsRepository';
import {aiDjEntryTicket,useAiDjEntries} from '../services/ai-dj/entryVisibility';
import {onAiDjErase} from '../services/ai-dj/erasure';
import {aiAvailableNow,onAiOffline} from '../services/net/aiAvailability';
import {sameScheduleEdition} from '../services/ai-dj/scheduledTrack';
import {sameLocalFile} from '../services/local/moveIdentity';
import {LocalLibrary,isLocalTrack} from '../services/local/localLibrary';
import {privateDeviceTrack} from '../services/audio/devicePlayback';
import {MIDI_EXT} from '../services/audio/formatSniff';
import {verifiedAudioFile} from '../services/download/downloadFiles';
import {DOWNLOAD_KEY,sameAudio,samePinnedCopy,type DownloadIndex} from '../services/download/downloadRecord';
import {queueWork} from '../services/playback/queueReplacement';
import {closeJourney,prepareJourney,type JourneyChange,type JourneyFrame,type JourneyResult,type JourneySource,type DjJourney} from '../services/playback/djJourney';

type Owner={
  token:number;ready:boolean;busy:boolean;guest:boolean;began:boolean;playing:boolean;
  head:Track|null;blocked:(t:Track)=>boolean;downloads:DownloadIndex;
};
const web=Platform.OS==='web';
let serial=0;
type LocalFiles=ReturnType<typeof LocalLibrary.getState>['files'];
const localById=new WeakMap<LocalFiles,Map<string,LocalFiles[number]>>();
function local(t:Track){
  const state=LocalLibrary.getState();
  if(!state.ready||state.scanning||state.error||!isLocalTrack(t))return;
  let files=localById.get(state.files);
  if(!files){
    files=new Map(state.files.map(f=>[f.track.id,f]));localById.set(state.files,files);
  }
  const f=files.get(t.id);
  if(f&&f.size>0&&!MIDI_EXT.test(f.name)&&sameLocalFile(t,f.track)&&sameScheduleEdition(t,f.track))return f.track;
}

/** Only the very same app-owned copy. A missed verification is never a
 * reason to request a similarly named track from an online catalogue. */
export function journeyCopy(t:Track,downloads:DownloadIndex):Track|undefined{
  if(!t?.id||t.isLive||t.synthPreset||t.exactAppleRecording||t.source==='synth'||t.source==='radio')return;
  if(isLocalTrack(t))return local(t);
  const row=downloads[t.id];
  if(samePinnedCopy(t,row)&&sameScheduleEdition(t,row.track))return row.track;
}
function stored(t:Track,downloads:DownloadIndex,raw:DownloadIndex){
  const row=raw?.[t.id];
  return !!row?.track&&sameAudio(downloads[t.id],row)&&samePinnedCopy(t,row)&&sameScheduleEdition(t,row.track);
}
// Queue mode leaves the listener's ordinary stream choice untouched. It
// cannot turn a pinned, local or offline occurrence into a network source.
const queuedStream=(t:Track,source:JourneySource)=>source==='queue'&&!!t.id&&!t.isLive&&
  !t.synthPreset&&t.source!=='synth'&&t.source!=='radio'&&!t.exactAppleRecording&&
  t.savedAlbumAt===undefined&&!privateDeviceTrack(t);
export function currentJourneySource(t:Track,downloads:DownloadIndex,source:JourneySource='device'){
  try{
    if(queuedStream(t,source))return true;
    return !!journeyCopy(t,downloads)&&(!web||isLocalTrack(t)||
      stored(t,downloads,JSON.parse(localStorage.getItem(DOWNLOAD_KEY)??'{}')));
  }catch{return false}
}
// A background tab may not have observed a master-off storage event yet.
export function journeyEnabledNow(){
  if(!aiAvailableNow())return false;
  if(!web)return true;
  try{return listeningAuthority(JSON.parse(localStorage.getItem(AI_SETTINGS_STORAGE_KEY)??'null')).allowed}
  catch{return false}
}
function authorityAtCommit(tracks:readonly Track[],downloads:DownloadIndex){
  if(!web)return true;
  try{
    if(!journeyEnabledNow())return false;
    if(!tracks.length)return true;
    const saved=JSON.parse(localStorage.getItem(DOWNLOAD_KEY)??'{}');
    return tracks.every(t=>isLocalTrack(t)||stored(t,downloads,saved));
  }catch{return false}
}
function retire(row:JourneyFrame,why:'changed'|'disabled'|'offline'){
  if(row.journey)return closeJourney(row,why);
  return row.journeyEnd&&why!=='changed'?{queue:row.queue,queueIndex:row.queueIndex}:row;
}

// Queue state and its transient ownership change in a single React update.
// No side effects in reducers, no inferred success from an optimistic render.
export function useJourneyTransport(frame:JourneyFrame,setFrame:Dispatch<SetStateAction<JourneyFrame>>,owner:()=>Owner){
  const entries=useAiDjEntries();
  const {allowed,pending}=useListeningSettings();
  const mounted=useRef(false);
  const view=useRef({frame,owner,allowed,entries,pending});
  view.current={frame,owner,allowed,entries,pending};
  const ticket=useRef(0);
  const pendingWrite=useRef<{next:JourneyFrame;finish:(ok:boolean)=>void}|undefined>(undefined);
  const clear=useCallback((reason:'disabled'|'offline'|'changed')=>{
    ticket.current++;
    const live=view.current.frame;
    if(live.journey||live.journeyEnd)setFrame(before=>retire(before,reason));
  },[setFrame]);
  useEffect(()=>{
    mounted.current=true;
    const offline=onAiOffline(()=>clear('offline'));
    const erase=onAiDjErase(part=>{if(part==='sessions')clear('disabled')});
    return ()=>{mounted.current=false;ticket.current++;pendingWrite.current?.finish(false);offline();erase()};
  },[clear]);
  useEffect(()=>{
    pendingWrite.current?.finish(frame===pendingWrite.current.next);
  },[frame]);
  const state=owner();
  useEffect(()=>{
    if(!frame.journey&&!frame.journeyEnd)return;
    if(!entries||!pending&&!allowed||state.guest)clear(aiAvailableNow()?'disabled':'offline');
    else if(frame.journey&&!state.ready)clear('changed');
  },[frame,entries,allowed,pending,state.guest,state.ready,clear]);

  const canJourneyTrack=useCallback((t:Track,source:JourneySource='device')=>{
    const host=view.current.owner();
    return !!t&&!!host.head&&!(t.id===host.head.id&&t.source===host.head.source)&&
      !host.blocked(t)&&(queuedStream(t,source)||!!journeyCopy(t,host.downloads));
  },[]);
  const write=useCallback((next:JourneyFrame,isFresh:(frame:JourneyFrame)=>boolean)=>new Promise<boolean>(resolve=>{
    if(pendingWrite.current||!mounted.current){resolve(false);return}
    let done=false;
    function finish(ok:boolean){
      if(done)return;
      done=true;clearTimeout(timer);pendingWrite.current=undefined;resolve(ok);
    }
    const timer=setTimeout(()=>finish(false),4500);
    pendingWrite.current={next,finish};
    setFrame(before=>!done&&isFresh(before)?next:{...before});
  }),[setFrame]);
  const applyJourney=useCallback(async (input:JourneyChange):Promise<JourneyResult>=>{
    const source=view.current.owner();
    if(pendingWrite.current||!source.ready||source.busy||source.guest||!view.current.entries||
       !view.current.allowed||view.current.pending)return 'blocked';
    const op=++ticket.current;
    const generation=aiDjEntryTicket(),lease=queueWork.ticket();
    const {index,token,queue,journey}=input;
    const tracks=input.tracks.slice(),kind=input.source??journey?.source??'device';
    const copies=tracks.filter(t=>t&&!queuedStream(t,kind));
    const fresh=(before:JourneyFrame)=>{
      try{
        const v=view.current,host=v.owner();
        return mounted.current&&ticket.current===op&&lease()&&generation===aiDjEntryTicket()&&v.entries&&v.allowed&&
          !v.pending&&!host.guest&&host.ready&&!host.busy&&aiAvailableNow()&&
          (AppState.currentState==null||AppState.currentState==='active')&&(!web||!document.hidden)&&
          before.queue===queue&&before.queueIndex===index&&before.journey===journey&&host.token===token&&
          host.head?.id===queue[index]?.id&&host.head?.source===queue[index]?.source&&input.guard();
      }catch{return false}
    };
    if(!fresh(view.current.frame))return 'changed';
    const next=prepareJourney({...input,tracks},'mix-'+Date.now().toString(36)+'-'+(++serial).toString(36));
    if(!next||!tracks.every(t=>canJourneyTrack(t,kind)))return 'invalid';
    const liveCopies=()=>{
      const now=view.current.owner().downloads;
      return tracks.every(t=>canJourneyTrack(t,kind))&&copies.every(t=>isLocalTrack(t)?
        local(t)===checked.get(t):sameAudio(source.downloads[t.id],now[t.id]))&&authorityAtCommit(copies,now);
    };
    const checked=new Map<Track,Track>();
    try{
      // Validate only the selected files. Serial checks avoid reading eight
      // browser audio blobs or hashing a native album at the same time.
      for(const t of copies){
        if(!fresh(view.current.frame))return 'changed';
        if(isLocalTrack(t)){
          const file=local(t);
          if(!file||!await LocalLibrary.availableForSuggestion(file)||!await LocalLibrary.verifyLocal(file))return 'invalid';
          checked.set(t,file);
        }else if(!await verifiedAudioFile(source.downloads[t.id]))return 'invalid';
      }
      if(!(await readListeningSettings()).allowed)return 'blocked';
      if(!fresh(view.current.frame)||!liveCopies())return 'changed';
      return await write(next,prev=>fresh(prev)&&liveCopies())?'done':'changed';
    }catch{return 'changed'}
  },[canJourneyTrack,write]);
  const canAdaptJourney=useCallback((expected:DjJourney)=>{
    const v=view.current,host=v.owner(),run=v.frame.journey;
    // Skip means "next" first. Never steer until that actual hand-off has
    // produced audio. An older skip cannot edit another row or a new set.
    return !!run&&run===expected&&v.frame.queueIndex===run.start+run.played-1&&
      host.began&&host.playing&&host.ready&&!host.busy&&!host.guest&&v.entries&&v.allowed&&!v.pending&&
      mounted.current&&journeyEnabledNow()&&
      (AppState.currentState==null||AppState.currentState==='active')&&(!web||!document.hidden);
  },[]);
  const stopJourney=useCallback(async(expected:DjJourney)=>{
    const before=view.current.frame;
    if(before.journey!==expected||!before.journey||pendingWrite.current)return false;
    ++ticket.current;
    return write(closeJourney(before,'stopped',view.current.owner().began),prev=>prev===before);
  },[write]);
  const dismissJourneyEnd=useCallback((id:string)=>{
    setFrame(before=>before.journeyEnd?.id===id?{...before,journeyEnd:undefined}:before);
  },[setFrame]);
  return {applyJourney,stopJourney,dismissJourneyEnd,canJourneyTrack,canAdaptJourney};
}
