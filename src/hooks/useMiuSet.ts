import {useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {useHolySic} from '../context/HolySicContext';
import {LocalLibrary} from '../services/local/localLibrary';
import {onDeviceTrack,ordinary} from '../services/ai-dj/listeningSelection';
import {useAiDjEntries} from '../services/ai-dj/entryVisibility';
import {onAiDjErase} from '../services/ai-dj/erasure';
import {previewJourney,type DjJourney,type JourneySource} from '../services/playback/djJourney';
import {plainDirection,reactToSkip,selectSet,songKey,takeKey,type SetDirection} from '../services/ai-dj/miuSet';
import {setTarget,steerFromText,type SetTarget} from '../services/ai-dj/miuSetPrompt';
import type {Track} from '../types/music';
import {useListeningSettings} from './useListeningSettings';
import {newPlaylistTarget} from '../services/library/playlistSingleAdd';

type Player=ReturnType<typeof useHolySic>;
type Guide={pins:Map<number,Track>;direction:SetDirection;auto:boolean;end:DjJourney['end'];anchor:Track};
type Review=Guide&{
  source:JourneySource;otherCount:number;
  tracks:readonly Track[];owner:Player['queue'];index:number;token:number;run?:DjJourney;
  pool:readonly Track[];count:number;variation:number;unmatched:boolean;
};
type Receipt={id:string;title:string;selection:readonly string[];status:'working'|'done'|'unknown'|'failed'};
type Reaction={row:string;before:readonly Track[];after:readonly Track[]};
type Notice='changed'|'invalid'|'blocked'|'unchanged'|'noSwap'|'failed'|'manual'|'saved'|'kept'|'turn';
function available(m:Player,j?:DjJourney,source:JourneySource=j?.source??"device"){
  const pool:Track[]=[];
  const seen=new Set((j?m.queue.slice(j.start-1,j.start+j.played):[]).map(songKey));
  const take=(row:Track)=>{
    const k=songKey(row);
    if(!seen.has(k)&&ordinary(row)&&m.canJourneyTrack(row,source)){pool.push(row);seen.add(k);}
  };
  if(source==='queue'){
    for(const row of j?[...j.remaining,...j.tail]:m.queue.slice(m.queueIndex+1))take(row);
    return pool;
  }
  for(const [id,download] of Object.entries(m.downloads)){
    if(download?.track?.id===id)take(onDeviceTrack({track:download.track,download}));
  }
  const lib=LocalLibrary.getState();
  if(lib.ready&&!lib.error&&!lib.scanning)for(const f of lib.files)if(f.size>0)take(onDeviceTrack({track:f.track}));
  return pool;
}
const same=(a:readonly Track[],b:readonly Track[])=>a.length===b.length&&a.every((t,i)=>takeKey(t)===takeKey(b[i]));
const equal=(a?:DjJourney,r?:Reaction)=>!!a&&!!r&&a.id===r.row&&same(a.remaining,r.after);

export function useMiuSet(onlineDj:boolean){
  const m=useHolySic(),entries=useAiDjEntries(),settings=useListeningSettings();
  const j=m.journey,recap=m.journeyEnd;
  const enabled=entries&&settings.allowed&&!onlineDj&&!m.onlyScheduledPlayback&&!!m.currentTrack&&!m.currentTrack.isLive&&
    !('guestMode' in m.prefs&&m.prefs.guestMode!==false);
  const active=enabled&&!settings.pending;
  const [opened,show]=useState(false);
  const [draft,review]=useState<Review>();
  const [guide,remember]=useState<Guide>();
  const [notice,say]=useState<Notice>();
  const [reaction,setReaction]=useState<Reaction>();
  const [busy,setBusy]=useState(false);
  const [receipt,record]=useState<Receipt>();
  const delivery=useRef<Receipt|undefined>(undefined);
  const [request,asking]=useState(false);
  const [target,route]=useState<SetTarget>();
  const lock=useRef(false),signal=useRef<AbortController|null>(null),epoch=useRef(0),lastSkip=useRef('');
  const view=useRef({m,active,opened,draft});
  view.current={m,active,opened,draft};
  const visible=opened&&m.isPlayerOpen&&enabled;
  const pauseRequest=()=>{signal.current?.abort();signal.current=null;asking(false);};
  const stale=!!draft&&(m.queue!==draft.owner||m.queueIndex!==draft.index||draft.run!==j||
    draft.token!==m.queuePlaybackToken()||draft.tracks.some(t=>!m.canJourneyTrack(t,draft.source)));
  function conceal(){
    ++epoch.current;pauseRequest();show(false);review(undefined);route(undefined);
  }
  function clearReceipt(){delivery.current=undefined;record(undefined);}
  function reset(){
    clearReceipt();conceal();remember(undefined);setReaction(undefined);say(undefined);lastSkip.current='';
  }
  useEffect(()=>onAiDjErase(part=>{if(part==='sessions')reset();}),[]);
  useEffect(()=>()=>{
    ++epoch.current;signal.current?.abort();
  },[]);
  useEffect(()=>{
    if(!entries||!settings.pending&&!enabled)reset();
    else if(!m.isPlayerOpen&&opened)conceal();
  },[entries,enabled,settings.pending,m.isPlayerOpen,opened]);
  useEffect(()=>{
    if(!visible||!draft||stale){
      pauseRequest();route(undefined);return;
    }
    let current=true;
    const focus=AppState.addEventListener('change',state=>{if(state!=='active')pauseRequest();});
    void setTarget().then(value=>{if(current)route(value);}).catch(()=>{if(current)route(undefined);});
    return ()=>{current=false;focus.remove();};
  },[visible,!!draft,stale]);
  useEffect(()=>{
    if(recap){pauseRequest();review(undefined);setReaction(undefined);say(undefined);}
  },[recap]);
  const likes=()=>new Set((settings.policy.history?m.likedTracks:[]).map(songKey));
  function plan(base:Review,reroll=false){
    const run=base.run;
    return selectSet({anchor:base.anchor,pool:base.pool,played:run?.tracks.slice(0,run.played)??[],
      likes:likes(),direction:base.direction,count:base.count,pins:base.pins,
      previous:reroll?base.tracks:[],skipped:run?.skips.map(i=>run.tracks[i])??[],variation:reroll?base.variation+1:0});
  }
  function start(next?:JourneySource){
    if(!active||!m.currentTrack||lock.current)return;
    say(undefined);pauseRequest();setReaction(undefined);
    const device=j?.source==='queue'?[]:available(m,j,'device');
    const queued=j?.source==='device'?[]:available(m,j,'queue');
    const source=j?.source??next??(device.length>=3||queued.length<=device.length?'device':'queue');
    const pool=source==='device'?device:queued;
    const count=j?.remaining.length??Math.min(3,pool.length);
    const base:Review={source,otherCount:source==="queue"?device.length:queued.length,pool,count,index:m.queueIndex,token:m.queuePlaybackToken(),owner:m.queue,run:j,
      auto:!!j&&!!guide?.auto,end:j?.end??'return',anchor:m.currentTrack,pins:j&&guide?guide.pins:new Map(),
      direction:j&&guide?guide.direction:plainDirection(),tracks:j?.remaining??[],unmatched:false,variation:0};
    review(j?base:{...base,...plan(base)});
  }
  function open(){
    if(!active)return;
    if(!j&&!recap)start();
    show(true);
  }
  function modify(patch:Partial<Guide>&{count?:number},reroll=false){
    if(!draft||busy||stale)return;
    pauseRequest();say(undefined);
    const next={...draft,...patch};
    if(patch.direction||patch.count!==undefined||reroll){
      const result=plan(next,reroll);
      if(result.removedPins){say('kept');return;}
      if(same(result.tracks,draft.tracks)&&!patch.count)say('unchanged');
      review({...next,...result,variation:reroll?next.variation+1:0});
    }else review(next);
  }
  function pin(i:number){
    if(!draft||stale||busy||request)return;
    const pins=new Map(draft.pins),slot=(j?.played??0)+i;
    if(pins.has(slot))pins.delete(slot);else pins.set(slot,draft.tracks[i]);
    modify({pins});
  }
  function swap(i:number,t:Track){
    if(!draft||stale||busy||request||!draft.tracks[i]||!draft.pool.includes(t))return;
    const rows=[...draft.tracks],pins=new Map(draft.pins),base=j?.played??0;
    const old=rows.findIndex(row=>songKey(row)===songKey(t));
    if(old!==-1&&old!==i){
      if(pins.has(base+old)){say('kept');return;}
      rows[old]=rows[i];
    }
    rows[i]=t;pins.set(base+i,t);
    say(undefined);review({...draft,tracks:rows,pins});
  }
  const match=(row:Review)=>view.current.draft===row&&view.current.m.queue===row.owner&&
    view.current.m.queuePlaybackToken()===row.token&&view.current.m.journey===row.run&&view.current.active&&
    view.current.opened&&view.current.m.isPlayerOpen;
  async function direct(text:string){
    if(!draft||!target||stale||signal.current||lock.current||!text.trim())return;
    const controller=new AbortController();
    signal.current=controller;asking(true);say(undefined);
    const alive=()=>match(draft)&&signal.current===controller;
    try{
      const direction=await steerFromText(text,target,controller.signal,alive);
      if(alive())modify({direction});
    }catch{if(alive())say('failed');}
    finally{if(signal.current===controller)pauseRequest();}
  }
  function release(){lock.current=false;setBusy(false);}
  async function apply(){
    if(!draft||lock.current||!draft.tracks.length||stale||signal.current||!match(draft))return;
    lock.current=true;setBusy(true);say(undefined);
    const own=epoch.current;
    try{
      const result=await m.applyJourney({queue:draft.owner,index:draft.index,token:draft.token,
        tracks:draft.tracks,source:draft.source,journey:draft.run,end:draft.end,guard:()=>own===epoch.current&&match(draft)});
      if(result==='done'){
        remember({anchor:draft.anchor,pins:draft.pins,auto:draft.auto,direction:draft.direction,end:draft.end});
        review(undefined);setReaction(undefined);say('saved');
      }else if(own===epoch.current)say(result);
    }catch{if(own===epoch.current)say('changed');}
    finally{release();}
  }
  async function finish(){
    if(lock.current||!j)return;
    lock.current=true;setBusy(true);
    try{if(!await m.stopJourney(j))say('changed');}finally{release();}
  }
  async function update(run:DjJourney,next:readonly Track[],undo=false){
    if(lock.current||view.current.draft||!active)return;
    lock.current=true;setBusy(true);const own=epoch.current;
    try{
      const host=view.current.m;
      const result=await host.applyJourney({queue:host.queue,index:host.queueIndex,token:host.queuePlaybackToken(),journey:run,
        tracks:next,end:run.end,guard:()=>epoch.current===own&&view.current.active&&!view.current.draft&&view.current.m.journey===run&&(undo||view.current.m.isPlaying)});
      if(own!==epoch.current)return;
      if(result==='done'){
        setReaction(undo?undefined:{row:run.id,before:run.remaining,after:next});
        say(undo?'manual':'turn');
      }else say(result);
    }catch{if(own===epoch.current)say('changed');}
    finally{release();}
  }
  useEffect(()=>{
    if(!j?.skips.length||!guide?.auto||!j.remaining.length||!active)return;
    const skip=j.skips[j.skips.length-1],signature=j.id+':'+skip;
    if(lastSkip.current===signature)return;
    // Consume the signal even during a manual review. Old feedback cannot
    // become a delayed queue mutation when a sheet is dismissed later.
    lastSkip.current=signature;
    if(lock.current||draft||j.played!==skip+2||AppState.currentState==='background')return;
    // The new queue position is published before the decoder starts. Never
    // try a re-seat during the transfer or retry a write. A new position,
    // pause, manual draft or loss of authority expires this single signal.
    let timer:ReturnType<typeof setTimeout>,probes=0;
    const until=Date.now()+4800;
    const ready=()=>{
      const live=view.current,host=live.m;
      if(!live.active||live.draft||lock.current||host.journey!==j||until<Date.now()||
        (AppState.currentState&&AppState.currentState!=='active')||(typeof document!=='undefined'&&document.hidden))return;
      if(!host.isBuffering&&!host.isPlaying&&probes>0)return;
      if(!host.canAdaptJourney(j)||!host.currentTrack){
        if(++probes<12)timer=setTimeout(ready,390);
        return;
      }
      const next=reactToSkip({anchor:host.currentTrack,played:j.tracks.slice(0,j.played),skipped:j.skips.map(i=>j.tracks[i]),
        count:j.remaining.length,previous:j.remaining,pins:guide.pins,likes:new Set(),direction:guide.direction,pool:available(host,j),
        variation:1},j.tracks[skip]);
      if(next)void update(j,next);else say('noSwap');
    };
    timer=setTimeout(ready,130);
    return ()=>clearTimeout(timer);
  },[j,guide,active,draft]);
  // Keep this single write lease above the changing Player panes, not in
  // a button component that can disappear/reappear during persistence.
  async function keepTakes(raw:string,selection:ReadonlySet<string>){
    if(!active||!recap||view.current.m.journeyEnd!==recap||!raw.trim()||raw.trim().length>80||
      delivery.current&&delivery.current.id===recap.id&&delivery.current.status!=='failed')return;
    const tracks=recap.tracks.slice(0,recap.played).filter((t,i)=>selection.has(takeKey(t))&&!recap.failed.includes(i));
    if(!tracks.length)return;
    if(new Set(tracks.map(t=>t.id)).size!==tracks.length){
      record({id:recap.id,title:raw.trim(),selection:tracks.map(takeKey),status:'failed'});return;
    }
    const title=raw.trim();
    const receipt:Receipt={id:recap.id,title,selection:tracks.map(takeKey),status:'working'};
    delivery.current=receipt;record(receipt);
    let status:Receipt['status']='unknown';
    try{
      const result=await m.addTrackToPlaylist(newPlaylistTarget(title),tracks);
      if(result.kind==='added'&&result.count===tracks.length)status='done';
      else if(result.kind==='failed'||result.kind==='changed'||result.kind==='missing')status='failed';
    }catch{/* no replay or assumed failure after an uncertain commit */}
    if(delivery.current===receipt){
      delivery.current={...receipt,status};record(delivery.current);
    }
  }
  const preview=draft&&!stale&&draft.tracks.length?previewJourney(m.queue,m.queueIndex,draft.tracks,j,draft.source):undefined;
  return {m,enabled,visible,j,recap,keepTakes,receipt:receipt?.id===recap?.id?receipt:undefined,draft,guide,notice,busy,stale,request,target,preview,history:settings.policy.history,
    reaction:equal(j,reaction)?reaction:undefined,open,close:conceal,start:()=>start(),
    switchSource:()=>{if(!draft||j||!draft.otherCount)return;if(draft.pins.size){say('kept');return;}
      start(draft.source==='queue'?'device':'queue');},apply,finish,pin,swap,modify,direct,pauseRequest,
    cancel:()=>{pauseRequest();review(undefined);say(undefined);},
    undo:()=>{if(j&&reaction&&equal(j,reaction))void update(j,reaction.before,true);},
    again:()=>{if(recap&&delivery.current?.status!=='working'){clearReceipt();m.dismissJourneyEnd(recap.id);remember(undefined);start();}},
    dismiss:()=>{if(delivery.current?.status==='working')return;if(recap)m.dismissJourneyEnd(recap.id);reset();}};
}
export type MiuSetController=ReturnType<typeof useMiuSet>;
