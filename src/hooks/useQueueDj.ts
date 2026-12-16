import {aiAvailableNow,onAiOffline} from '../services/net/aiAvailability';
import { useAiDjEntries } from '../services/ai-dj/entryVisibility';
import { onQueueReplacement,queueWork } from '../services/playback/queueReplacement';
import {cataloguePolicyAtDisplay,readCataloguePrefs} from '../services/ai-dj/catalogueEvidencePolicy';
import {findUpcomingOccurrences} from '../services/ai-dj/queueLookup';
import {canCountUpcoming,upcomingTiming} from '../services/playback/queueTiming';
import {useEffect,useRef,useState} from 'react';
import {AppState,Platform} from 'react-native';
import {useHolySic} from '../context/HolySicContext';
import {AI_DJ_POLICY_VERSION,aiDjAuthorityAtCommit,loadAiPlatformSettings,runAiDjAgentTurn} from '../services/ai/appRuntime';
import {customProviderConfigRepository} from '../services/ai/providers/customProviderConfig';
import {chatRouteMatches,chatRunAuthority} from '../services/ai-dj/chatRunOwner';
import {aiDjCatalogueToolStatus,enabledAiDjCatalogSources} from '../services/ai-dj/catalogSearch';
import {checkAiDjReadiness,aiDjConversationRequirements} from '../services/ai-dj/readiness';
import {verifiedPrimaryArtist} from '../services/ai-dj/queueGoal';
import {aiDjTrackIdentity} from '../services/ai-dj/curate';
import {onAiDjErase} from '../services/ai-dj/erasure';
import type {Track} from '../types/music';

type State='refreshing'|'idle'|'waiting'|'choosing'|'added'|'expired'|'empty'|'failed'|'limit';
type Session={brief:string;end:number;unique:boolean;sharePlayback:boolean;artists:Set<string>;recordings:Set<string>;attempts:number;next:number;
  authority?:string;controller?:AbortController};
const foreground=()=>AppState.currentState!=='background' && AppState.currentState!=='inactive' &&
  (typeof document==='undefined'||!document.hidden);

export function useQueueDj(){
  const enabled = useAiDjEntries();
  const music=useHolySic(),live=useRef(music);live.current=music;
  const owner=useRef<Session|null>(null);
  const [state,setState]=useState<State>('idle');
  const [count,setCount]=useState(0);
  const [end,setEnd]=useState(0);
  function finish(reason:State){
    const old=owner.current;owner.current=null;old?.controller?.abort();setEnd(0);setState(reason);
  }
  function start(brief:string,minutes:number,unique:boolean,sharePlayback:boolean){
    if(!enabled || !aiAvailableNow() || !brief.trim()||brief.length>400||![15,30,45,60].includes(minutes)||!live.current.currentTrack)return;
    finish('idle');const until=Date.now()+minutes*60000;
    const session:Session={brief:brief.trim(),end:until,unique,sharePlayback,attempts:0,next:0,artists:new Set(),recordings:new Set()};
    owner.current=session;
    void Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]).then(([settings,config])=>{
      if(owner.current!==session)return;
      const bound=aiDjAuthorityAtCommit(settings,config);
      if(!checkAiDjReadiness({...bound,policyVersion:AI_DJ_POLICY_VERSION,...aiDjConversationRequirements('ai-dj-agent','ai-dj-search',{needsCatalogue:true})}).ready){
        finish('failed');return;
      }
      if(session.sharePlayback && !(bound.settings.remoteDataCategories.includes('playback_context') &&
          bound.settings.consents.some(r=>r.featureId==='ai-dj-agent' && r.providerId===bound.settings.providerProfileId &&
            r.policyVersion===AI_DJ_POLICY_VERSION && r.categories.includes('playback_context')))){
        finish('failed');return;
      }
      session.authority=chatRunAuthority(bound.settings,bound.config);
    }).catch(()=>{if(owner.current===session)finish('failed');});
    setEnd(until);setCount(0);setState('waiting');
  }
  useEffect(() => {
    if (!enabled) { finish('idle'); setCount(0); return; }
    const disconnect=onAiOffline(()=>{finish('idle');setCount(0);});
    const off = onQueueReplacement(() => { if (owner.current) finish('idle'); });
    const release=queueWork.subscribe(()=>{
      const active=owner.current;
      if(!active?.controller)return;
      active.controller.abort();
      setState('refreshing');
    });
    return () => {
      disconnect();release();
      off();
      const old = owner.current;
      owner.current = null;
      old?.controller?.abort();
    };
  }, [enabled]);
  useEffect(()=>{
    if(!end || !enabled)return;
    async function tick(){
      const s=owner.current;if(!s)return;
      if(Date.now()>=s.end){finish('expired');return;}
      const m=live.current;
      // A finite mix or a scheduled one-song play must never wake a
      // dormant radio prompt, add tracks or spend a provider request.
      const ready=()=>aiAvailableNow() && foreground() && !live.current.onlyScheduledPlayback &&
        !live.current.journey && live.current.isPlaying && live.current.isOnline && !live.current.shuffle &&
        live.current.repeatMode!=='ONE' && !!live.current.currentTrack;
      if(!queueWork.available() || !s.authority || s.controller || Date.now()<s.next || !ready() || m.queue.length-m.queueIndex-1>1)return;
      if(s.attempts>=12){finish('limit');return;}
      const controller=new AbortController();s.controller=controller;s.attempts++;setState('choosing');
      const permitted=queueWork.ticket();
      const snapshot={queue:m.queue,index:m.queueIndex,token:m.queuePlaybackToken()};
      const current=()=>permitted() && owner.current===s && Date.now()<s.end && !controller.signal.aborted && ready() &&
        live.current.isBlocked===m.isBlocked && live.current.prefs.enabledModules===m.prefs.enabledModules &&
        live.current.queue===snapshot.queue && live.current.queueIndex===snapshot.index && live.current.queuePlaybackToken()===snapshot.token;
      try{
        const sources=enabledAiDjCatalogSources(m.prefs.enabledModules,Platform.OS);
        const seen=new Map<string,Track>();
        const excluded=new Set([...s.recordings,...snapshot.queue.map(aiDjTrackIdentity)]);
        const existingIds=new Set(snapshot.queue.map(t=>t.id));
        const existingArtists=new Set([...s.artists,...snapshot.queue.map(verifiedPrimaryArtist).filter(Boolean)]);
        const labels=new Set(snapshot.queue.map(t=>t.artist.trim().normalize('NFC').toLowerCase()).filter(Boolean));
        const eligible=(t:Track)=>!existingIds.has(t.id)&&!excluded.has(aiDjTrackIdentity(t))&&!t.isLive&&!live.current.isBlocked(t)&&
          (!s.unique || (!!verifiedPrimaryArtist(t)&&!existingArtists.has(verifiedPrimaryArtist(t))&&!labels.has(t.artist.trim().normalize('NFC').toLowerCase())));
        const config=await customProviderConfigRepository.load();
        const settings=await loadAiPlatformSettings();
        if(!current())return;
        const authority=chatRunAuthority(settings,config);
        if(!config||!settings.masterEnabled||(s.authority && authority!==s.authority)){finish('failed');return;}
        const grantCurrent=()=>{const now=aiDjAuthorityAtCommit(settings,config);return authority===chatRunAuthority(now.settings,now.config);};
        const assertGrant=async()=>{
          const [a,b]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
          if(!current())throw Error('Queue changed');
          if(chatRunAuthority(a,b)!==authority||!grantCurrent())throw Error('Grant changed');
        };
        const vi=m.prefs.language==='vi';
        const message=(vi?'Chọn 3 bài':'Choose 3 tracks')+
          (s.unique?(vi?', mỗi nghệ sĩ một bài':', one per artist'):'')+
          (vi?'. Nối cuối hàng chờ theo yêu cầu: ':'. Append to the queue for this request: ')+s.brief;
        const result=await runAiDjAgentTurn({message,history:[],context:{appLanguage:m.prefs.language==='vi'?'vi':'en',sources,sharePlayback:s.sharePlayback}},
          {nowPlaying:async()=>{
              const track=m.currentTrack;
              return current() && s.sharePlayback && track && !m.isBlocked(track)?{title:track.title,artist:track.artist}:undefined;
            },
            upcoming:()=>current()&&s.sharePlayback?snapshot.queue.slice(snapshot.index+1,snapshot.index+9).filter(t=>!m.isBlocked(t)):[],
            findUpcoming:async query=>{
              if(!s.sharePlayback||!current())return {status:'unavailable'};
              const policy=cataloguePolicyAtDisplay(await readCataloguePrefs());
              if(!current())return {status:'unavailable'};
              return findUpcomingOccurrences(query,s.brief,snapshot.queue,snapshot.index,
                t=>!policy.blocked(t)&&!live.current.isBlocked(t)&&canCountUpcoming(t,live.current.isOnline,live.current.downloads),
                live.current.shuffle||live.current.repeatMode!=='OFF');
            },
            upcomingDuration:()=>current()&&s.sharePlayback?{...upcomingTiming(snapshot.queue,snapshot.index,t=>!m.isBlocked(t)),variableOrder:false}:undefined,
            async search(queries,signal){
              await assertGrant();
              const found=await m.searchAiDjCatalog(queries,sources,signal);
              if(!current()||found.cancelled)throw Error('Queue changed');
              const tracks=found.candidates.map(c=>c.track).filter(eligible);
              for(const t of tracks)seen.set(t.id,t);
              return {tracks,status:aiDjCatalogueToolStatus(found,tracks.length)};
            },
            resolve:ids=>ids.flatMap(id=>{const t=seen.get(id);return t&&eligible(t)?[t]:[];}),
            async offer(ranked){
              const artists=new Set<string>(),songs=new Set<string>();
              const tracks=ranked.filter(t=>{
                const key=aiDjTrackIdentity(t),artist=verifiedPrimaryArtist(t);
                if(!eligible(t)||songs.has(key)||(s.unique&&artist&&artists.has(artist)))return false;
                songs.add(key);if(artist)artists.add(artist);return true;
              }).slice(0,3);
              return tracks.length?{proposalId:'queue-session',tracks}:undefined;
            }},controller.signal,{assertCurrent:async route=>{
              await assertGrant();if(route&&!chatRouteMatches(route,config))throw Error('Route changed');
            }},false);
        await assertGrant();
        const tracks=[...(result.value.proposal?.tracks??[])];
        if(!tracks.length){finish('empty');return;}
        const status=await m.appendReviewedQueue(result.requestId,snapshot,tracks,()=>current()&&grantCurrent());
        if(owner.current!==s||!permitted())return;
        if(status==='applied'){
          for(const track of tracks){s.recordings.add(aiDjTrackIdentity(track));const artist=verifiedPrimaryArtist(track);if(artist)s.artists.add(artist);}
          setCount(n=>n+tracks.length);setState('added');
        }else if(status==='unknown'||current()){finish('failed');return;}
      }catch{if(current())finish('failed');}
      finally{if(owner.current===s){s.controller=undefined;s.next=Date.now()+3000;setState(old=>old==='choosing'?'waiting':old);}}
    }
    const suspend=()=>{if(!foreground())owner.current?.controller?.abort();};
    const subscription=AppState.addEventListener('change',suspend);
    if(Platform.OS==='web')document.addEventListener('visibilitychange',suspend);
    const off=onAiDjErase(()=>finish('idle'));
    const timer=setInterval(()=>{
      if(queueWork.available())setState(old=>old==='refreshing'?'waiting':old);
      void tick();
    },1000);void tick();
    return ()=>{clearInterval(timer);off();subscription.remove();if(Platform.OS==='web')document.removeEventListener('visibilitychange',suspend);};
  },[end,enabled]);
  useEffect(()=>()=>{const session=owner.current;owner.current=null;session?.controller?.abort();},[]);
  return {enabled,start,stop:()=>finish('idle'),end,state,count};
}
