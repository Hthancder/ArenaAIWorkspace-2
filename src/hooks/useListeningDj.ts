import {onAiOffline,sameAiConnection,useAiOnlineEpoch} from '../services/net/aiAvailability';
// The app keeps FullPlayer mounted when minimized. Own just one transient
// suggestion here, separate from the explicitly started, online Queue DJ.
// Only apply() below can reach the queue writer. Never start or pause audio.
import {useEffect,useRef,useState} from 'react';
import {AppState,Platform} from 'react-native';
import {useHolySic} from '../context/HolySicContext';
import type {Track} from '../types/music';
import {useAiDjEntries} from '../services/ai-dj/entryVisibility';
import {onAiDjErase} from '../services/ai-dj/erasure';
import {onMixStorageEvent} from '../services/ai-dj/mixStorageEvents';
import {listeningAuthority} from '../services/ai-dj/listeningPolicy';
import {AI_SETTINGS_STORAGE_KEY} from '../services/ai/settings/settingsRepository';
import {chooseVerified,listeningStreak,nearTail,onDeviceTrack,ordinary,rankNext,
  type FilePick,type Relation} from '../services/ai-dj/listeningSelection';
import {AudioOutput} from '../services/audio/audioOutput';
import {PlaybackClock} from '../services/audio/playbackClock';
import {ScreenCover} from '../services/appActivity';
import {queueWork} from '../services/playback/queueReplacement';
import {isLyricsEditorActive} from '../services/lyrics/editingSession';
import {LocalLibrary} from '../services/local/localLibrary';
import {MIDI_EXT} from '../services/audio/formatSniff';
import {DOWNLOAD_KEY,sameAudio} from '../services/download/downloadRecord';
import {verifiedAudioFile} from '../services/download/downloadFiles';
import {CUT,watchErasure} from '../services/storage/listeningAccess';
import {changeListeningSettings,currentListeningPolicy,readListeningSettings,useListeningSettings} from './useListeningSettings';

// A transient paint receipt. Keep the actual queue identity, not a lookup
// by title or track ID (a second copy may be in a different slot).
export type ListeningArrival={id:string;at:number;queue:readonly Track[];slot:number;token:number;epoch:number};
export type ListeningDj={
  arrival?:ListeningArrival;
  phase:'off'|'idle'|'choosing'|'ready'|'applying'|'added'|'stale'|'failed';
  tracks:readonly Track[];source:Relation;id:string;count:number;
  apply:(ids:readonly string[])=>void;dismiss:()=>void;snooze:()=>void;
};
type Music=ReturnType<typeof useHolySic>;
const noop=()=>{};
const empty:ListeningDj={phase:'idle',tracks:[],source:'library',id:'',count:0,apply:noop,dismiss:noop,snooze:noop};
const off:ListeningDj={...empty,phase:'off'};
const foreground=()=> (AppState.currentState==null||AppState.currentState==='active') &&
  (typeof document==='undefined'||!document.hidden);

function* candidates(m:Music,local:ReturnType<typeof LocalLibrary.getState>):Iterable<FilePick>{
  for(const id in m.downloads){
    const d=m.downloads[id];
    if(d?.track?.id===id)yield {track:d.track,download:d};
  }
  if(local.ready&&!local.scanning&&!local.error){
    for(const file of local.files)if(file.size>0&&!MIDI_EXT.test(file.name))yield {track:file.track};
  }
}

const available=(p:FilePick)=>p.download?verifiedAudioFile(p.download):LocalLibrary.availableForSuggestion(p.track);
const verify=async(p:FilePick)=>await available(p)&& (!!p.download||await LocalLibrary.verifyLocal(p.track));
const web=Platform.OS==='web';
// A storage event can arrive after the tap in another tab. Recheck the
// primary choice and download generation immediately before the handoff.
function webCurrent(revision:number,picks:readonly FilePick[]){
  if(!web)return true;
  try{
    const {policy,allowed}=listeningAuthority(JSON.parse(localStorage.getItem(AI_SETTINGS_STORAGE_KEY)??'null'));
    if(!allowed||!policy.enabled||policy.pauseUntil>Date.now()||policy.revision!==revision)return false;
    if(!picks.some(p=>p.download))return true;
    const saved=JSON.parse(localStorage.getItem(DOWNLOAD_KEY)??'null');
    return picks.every(p=>!p.download || sameAudio(p.download,saved?.[p.track.id]));
  }catch{return false;}
}

export function useListeningDj(manual:boolean):ListeningDj{
  const master=useAiDjEntries();
  const epoch=useAiOnlineEpoch();
  const {policy,pending,allowed}=useListeningSettings();
  const m=useHolySic();
  const live=useRef({m,manual});
  live.current={m,manual};
  const enabled=master&&allowed&&policy.enabled&&!pending&&!manual;
  const [view,setView]=useState<ListeningDj>(empty);
  const update=useRef<()=>void>(noop);
  const ledger=useRef({offered:-1,attemptToken:-1,attempts:0,after:0,lastAt:0,recent:new Set<string>()});
  useEffect(()=>{
    if(!pending&&(!allowed||!policy.enabled))ledger.current.recent.clear();
  },[allowed,pending,policy]);
  useEffect(()=>{
    setView(empty);
    if(!enabled)return;
    let mounted=true,stage:ListeningDj['phase']='idle',ticket=0;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let expiry=0,pausedUntil=0;
    let validDraft:(()=>boolean)|undefined;
    let anchor:{row:Track;stamp:number;token:number;queue:Track[];index:number}|undefined;
    const streak=listeningStreak();
    const log=ledger.current;
    const show=(state:ListeningDj)=>{
      if(!mounted)return;
      stage=state.phase;setView(state);
    };
    const clear=()=>{
      ticket++;anchor=undefined;pausedUntil=0;validDraft=undefined;streak.reset();
      clearTimeout(timer);
      if(stage!=='idle')show(empty);
    };
    const finish=(phase:'added'|'failed'|'stale',id:string,count=0,arrival?:ListeningArrival)=>{
      clear();show({...empty,phase,id,count,arrival});
      timer=setTimeout(clear,4000);
    };
    const permitted=()=>mounted&&sameAiConnection(epoch)&&currentListeningPolicy()===policy&&!live.current.manual&&
      foreground()&&!ScreenCover.isCovered()&&queueWork.available()&&Date.now()>=policy.pauseUntil;
    function fits(m:Music){
      const t=m.currentTrack,row=m.queue[m.queueIndex],stream=m.resolvedStream;
      return permitted()&&ordinary(t)&&row?.id===t.id&&row.source===t.source&&
        !!stream?.url&&!stream.failed&&!stream.isPreview&&!m.isBuffering&&!m.shuffle&&m.repeatMode==='OFF'&&
        !m.offlineQueueRecovery&&!m.sleepActive&&!m.sleepEndOfTrack&&!m.isAudioLabOpen&&
        m.listeningQueueStamp()>=0&&!isLyricsEditorActive(t.id)&&
        nearTail(m.queueIndex,m.queue.length,PlaybackClock.get(),m.durationSec,m.prefs.bitPerfect?0:m.prefs.crossfadeSec);
    }
    async function prepare(m:Music){
      if(!m.currentTrack||!anchor)return;
      const token=++ticket,owner=anchor;
      const id='listening-'+Date.now().toString(36)+'-'+token+'-'+owner.token;
      const local=LocalLibrary.getState(),valid=queueWork.ticket();
      const {downloads,likedTracks,prefs,isBlocked}=m;
      const disabled=(t:Track)=>prefs.enabledModules[t.source as keyof typeof prefs.enabledModules]===false;
      function owned(){return mounted&&sameAiConnection(epoch)&&ticket===token;}
      function current(){
        const now=live.current.m;
        return owned()&&valid()&&fits(now)&&now.queue===owner.queue&&now.queueIndex===owner.index&&
          now.queuePlaybackToken()===owner.token&&now.listeningQueueStamp()===owner.stamp&&
          now.isBlocked===isBlocked&&now.prefs.enabledModules===prefs.enabledModules&&now.downloads===downloads&&
          (!policy.history||now.likedTracks===likedTracks)&&LocalLibrary.getState().files===local.files;
      }
      const choosing=()=>current()&&live.current.m.isPlaying&&stage==='choosing';
      const allowedNow=async(picks:readonly FilePick[])=>{
        const saved=await readListeningSettings();
        return saved.allowed&&saved.policy.enabled&&saved.policy.revision===policy.revision&&
          saved.policy.pauseUntil<=Date.now()&&current()&&webCurrent(policy.revision,picks);
      };
      show({...empty,id,phase:'choosing'});
      log.attempts++;log.after=Date.now()+15000;
      // A local service or storage read may stall. Never block the player,
      // append something late, or retry in a tight loop.
      timer=setTimeout(clear,7000);
      try{
        if(!await allowedNow([])||!choosing()||isBlocked(m.currentTrack))return;
        const ranked=await rankNext({current:m.currentTrack,queue:m.queue,files:candidates(m,local),
          liked:policy.history?likedTracks:[],history:policy.history?m.history:[],recent:Date.now()-log.lastAt<15*60000?log.recent:new Set<string>(),
          disabled,blocked:isBlocked,now:Date.now()},()=>owned());
        if(!ranked.length||!choosing())return;
        const picks=await chooseVerified(ranked,available,choosing);
        if(!picks.length||!await allowedNow(picks)||!choosing())return;
        const tracks=picks.map(onDeviceTrack),source=picks[0].source;
        validDraft=current;
        log.offered=owner.token;
        log.lastAt=Date.now();
        log.recent=new Set(tracks.map(t=>t.id));
        clearTimeout(timer);
        expiry=Date.now()+120000;
        timer=setTimeout(clear,120000);
        const ready=()=>stage==='ready'&&owned()&&Date.now()<expiry;
        function dismiss(){if(ready())clear();}
        function snooze(){
          if(!ready())return;
          clear();
          void changeListeningSettings({pauseUntil:Date.now()+3600000},policy).then(ok=>{
            if(!ok&&sameAiConnection(epoch)&&currentListeningPolicy().enabled)live.current.m.showToast(prefs.language==='vi'?
              'Chưa lưu được thời gian nghỉ của DJ.':'Could not save the DJ snooze.');
          });
        }
        async function apply(ids:readonly string[]){
          if(!ready()||!ids.length||ids.length!==new Set(ids).size)return;
          const selected=picks.filter(p=>ids.includes(p.track.id));
          if(selected.length!==ids.length)return;
          if(!current()){finish('stale',id);return;}
          clearTimeout(timer);
          show({...empty,id,phase:'applying'});
          timer=setTimeout(()=>finish('stale',id),7000);
          try{
            const check=()=>current()&&stage==='applying'&&Date.now()<expiry&&(!pausedUntil||Date.now()<pausedUntil);
            const proof=await Promise.all(selected.map(verify));
            if(!check()||!proof.every(Boolean)||!await allowedNow(selected)||!check()){
              if(owned())finish('stale',id);return;
            }
            clearTimeout(timer);
            const status=await m.appendReviewedQueue(id,owner,selected.map(onDeviceTrack),check);
            if(!owned())return;
            if(status==='applied'){
              const now=live.current.m,queue=now.queue,slot=owner.queue.length;
              const exact=queue.length===slot+selected.length&&now.queuePlaybackToken()===owner.token&&
                selected.every((p,i)=>queue[slot+i]?.id===p.track.id&&queue[slot+i].source===p.track.source);
              finish('added',id,selected.length,exact?
                {id,queue,slot,token:owner.token,at:performance.now(),epoch}:undefined);
            }
            else finish(status==='unknown'?'failed':'stale',id);
          }catch{if(owned())finish('failed',id);}
        }
        show({id,phase:'ready',source,tracks,dismiss,snooze,apply,count:0});
      }finally{if(owned()&&stage==='choosing')clear();}
    }

    function updateState(fromClock=false){
      if(!mounted||stage==='applying'||stage==='added'||stage==='stale'||stage==='failed')return;
      const m=live.current.m,token=m.queuePlaybackToken(),stamp=m.listeningQueueStamp();
      if(!fits(m)||stage==='ready'&&(Date.now()>=expiry||!validDraft?.())){
        if(anchor)clear();
        return;
      }
      if(anchor&&(anchor.token!==token||anchor.stamp!==stamp||anchor.queue!==m.queue||
          anchor.index!==m.queueIndex||anchor.row!==m.queue[m.queueIndex]))clear();
      if(!m.isPlaying){
        if(stage==='ready'){
          // Resuming a briefly paused recording isn't a seek.
          streak.reset();
          if(!pausedUntil){
            pausedUntil=Math.min(expiry,Date.now()+30000);
            clearTimeout(timer);timer=setTimeout(clear,Math.max(0,pausedUntil-Date.now()));
          }
        }else if(anchor)clear();
        return;
      }
      if(stage==='ready'&&pausedUntil){
        if(Date.now()>=pausedUntil){clear();return;}
        pausedUntil=0;clearTimeout(timer);timer=setTimeout(clear,Math.max(0,expiry-Date.now()));
      }
      if(!fromClock)return;
      if(stage==='idle'&&(token===log.offered||Date.now()-log.lastAt<policy.interval*60000))return;
      if(!anchor)anchor={token,stamp,queue:m.queue,index:m.queueIndex,row:m.queue[m.queueIndex]};
      const {heard,jump}=streak.sample(PlaybackClock.get(),performance.now(),PlaybackClock.rate());
      if(jump){clear();return;}
      if(stage!=='idle'||heard<10)return;
      if(log.attemptToken!==token){log.attemptToken=token;log.attempts=0;log.after=0;}
      if(log.attempts<2&&Date.now()>=log.after)void prepare(m).catch(()=>{/* silent when unavailable */});
    }
    const sync=()=>updateState(false);
    update.current=sync;
    const clock=PlaybackClock.subscribe(()=>updateState(true));
    const offline=onAiOffline(clear);
    const work=queueWork.subscribe(clear);
    const active=AppState.addEventListener('change',s=>{if(s!=='active')clear();});
    const erase=onAiDjErase(()=>{log.recent.clear();clear();});
    const history=policy.history?watchErasure(clear):noop;
    const cover=ScreenCover.subscribe(sync);
    let route=AudioOutput.snapshot().route;
    const output=AudioOutput.subscribe(()=>{
      const next=AudioOutput.snapshot().route;
      if(next!==route){route=next;clear();}
    });
    let files=LocalLibrary.getState().files;
    const library=LocalLibrary.subscribe(()=>{
      const next=LocalLibrary.getState().files;
      if(files!==next){files=next;clear();}
    });
    const tab=onMixStorageEvent(e=>{
      if(!e.key||e.key===AI_SETTINGS_STORAGE_KEY||e.key===DOWNLOAD_KEY||e.key==='@holysic/preferences_v1'||
         e.key==='@holysic/playback_session_v1'||policy.history&&(e.key===CUT||e.key==='@holysic/liked_tracks_v1'))clear();
    });
    if(web)document.addEventListener('visibilitychange',sync);
    return ()=>{
      mounted=false;update.current=noop;clear();
      offline();clock();work();active.remove();erase();history();cover();output();library();tab();
      if(web)document.removeEventListener('visibilitychange',sync);
    };
  },[enabled,policy,epoch]);
  useEffect(()=>{update.current();},[m.currentTrack,m.queue,m.queueIndex,m.isPlaying,m.isBuffering,
    m.sleepActive,m.sleepEndOfTrack,m.shuffle,m.repeatMode,m.resolvedStream,m.isAudioLabOpen,m.offlineQueueRecovery,
    m.downloads,m.likedTracks,m.isBlocked,m.prefs.enabledModules]);
  return enabled?view:off;
}
