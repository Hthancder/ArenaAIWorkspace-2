import {appDurable} from '../storage/store';
import {AI_SETTINGS_STORAGE_KEY} from '../ai/settings/settingsRepository';
import {customProviderConfigRepository} from '../ai/providers/customProviderConfig';
import type {AiSettingsV1} from '../ai/settings/settingsRepository';
import {sha256Hex} from '../crypto/sha2';
import {newAiDjNoteRevision} from './memoryNotes';
import {onMixStorageEvent} from './mixStorageEvents';
import {djMemoryOwnerAtCommit,DJ_MEMORY_OWNER_KEY,getDjMemoryOwner} from './memoryOwner';
import {aiAvailableNow,aiOnlineEpoch,sameAiConnection} from '../net/aiAvailability';
import {emptyRhythm,liveMarks,noteChoice,rhythmGroup,rhythmMode,rhythmRoute,validRhythm,
  type Rhythm,type RhythmGroup,type RhythmChoice} from './miuRhythm';

export const MIU_RHYTHM_KEY='@holysic/ai/miu_rhythm_v1';
const version=()=>sha256Hex('miu:'+newAiDjNoteRevision()+':'+newAiDjNoteRevision());
const web=()=>typeof window!=='undefined'&&typeof document!=='undefined';
const listeners=new Set<()=>void>();
let serial:Promise<unknown>=Promise.resolve(),purging=0,epoch=0;
const notify=()=>listeners.forEach(f=>f());
export function watchRhythm(f:()=>void){
  listeners.add(f);
  const off=onMixStorageEvent(e=>{
    if(!e.key||[MIU_RHYTHM_KEY,DJ_MEMORY_OWNER_KEY,AI_SETTINGS_STORAGE_KEY,'@holysic/preferences_v1','@holysic/ai/custom_provider_v1'].includes(e.key))f();
  });
  return ()=>{listeners.delete(f);off();};
}
async function exclusive<T>(fn:()=>Promise<T>,erase=false):Promise<T>{
  if(web()){
    if(typeof globalThis.navigator?.locks?.request==='function')return await navigator.locks.request('holysic.ai.rhythm.v1',fn);
    if(!erase)return Promise.reject(Error('No rhythm lock'));
  }
  const job=serial.then(fn,fn);
  serial=job.catch(()=>undefined);return job;
}
async function primary(){
  const row=await appDurable.read<Rhythm>(MIU_RHYTHM_KEY,{fallback:emptyRhythm,primaryOnly:true,validate:validRhythm});
  if(row.source==='empty')return emptyRhythm;
  if(row.source!=='stored'||!validRhythm(row.value))throw Error('Unavailable DJ rhythm');
  return row.value;
}
async function currentSettings(){
  const s=await appDurable.read<AiSettingsV1|null>(AI_SETTINGS_STORAGE_KEY,{fallback:null,primaryOnly:true});
  if(s.source!=='stored'||s.value?.version!==1||s.value.masterEnabled!==true||
    !s.value.enabledFeatureIds?.includes('ai-dj-agent'))return;
  return s.value;
}
async function write(row:Rhythm){
  const next={...row,revision:version()};
  if(!validRhythm(next)||!await appDurable.writeChecked(MIU_RHYTHM_KEY,next)||
    (await primary()).revision!==next.revision)throw Error('DJ rhythm not saved');
  notify();return next;
}
function currentAtCommit(row:Rhythm){
  if(purging||!aiAvailableNow())return false;
  if(!web())return true;
  try{
    const settings=JSON.parse(window.localStorage.getItem(AI_SETTINGS_STORAGE_KEY)??'null');
    const data=window.localStorage.getItem(MIU_RHYTHM_KEY);
    const actual=data===null?emptyRhythm:JSON.parse(data);
    return settings?.version===1&&settings.masterEnabled===true&&settings.enabledFeatureIds?.includes('ai-dj-agent')&&
      (!row.owner||djMemoryOwnerAtCommit(row.owner)===row.owner)&&
      (actual===emptyRhythm||validRhythm(actual))&&actual.revision===row.revision;
  }catch{return false;}
}
export async function readRhythm(){
  const row=await primary();
  if(!row.owner)return row;
  const id=await getDjMemoryOwner();
  if(!id||row.owner!==id||!currentAtCommit(row))throw Error('Changed DJ listener');
  const marks=liveMarks(row);
  if(marks.length===row.marks.length)return row;
  // Expired choices cannot be used, even when the physical prune failed.
  return exclusive(async()=>{
    const live=await primary();
    if(live.revision!==row.revision||!currentAtCommit(row))throw Error('Changed DJ listener');
    return write({...row,marks});
  }).catch(()=>({...row,marks}));
}
export type RhythmEdit={type:'enable'}|{type:'erase'}|{type:'local'}|{type:'adapt';permit:string;policy:string}|
  {type:'mute'|'reset';group:RhythmGroup};
export function changeRhythm(base:Rhythm,action:RhythmEdit){
  const own=epoch,link=aiOnlineEpoch();
  return exclusive(async()=>{
    const live=await primary();
    if(live.revision!==base.revision||own!==epoch||purging)throw Error('DJ learning changed');
    if(action.type==='erase')return write(emptyRhythm);
    if(!sameAiConnection(link)||!await currentSettings())throw Error('AI disabled');
    const owner=await getDjMemoryOwner(action.type==='enable');
    if(!owner||(action.type!=='enable'&&owner!==live.owner))throw Error('Listener changed');
    let next:Rhythm={...live,marks:liveMarks(live)};
    if(action.type==='enable'){
      if(live.owner)throw Error('Already enabled');
      next={...emptyRhythm,owner};
    }else if(action.type==='adapt'){
      const settings=await currentSettings(),config=await customProviderConfigRepository.load(true);
      if(!settings||rhythmRoute(settings,config,action.policy)!==action.permit)throw Error('Destination changed');
      next={...next,permit:action.permit};
    }else if(action.type==='local')next={...next,permit:undefined};
    else {
      const group=action.group;
      const muted=live.muted.filter(g=>g!==group);
      next={...next,muted:action.type==='mute'?[...muted,group]:muted,
        marks:next.marks.filter(m=>rhythmGroup(m.choice)!==group)};
    }
    if(own!==epoch||!sameAiConnection(link)||!currentAtCommit(live)||djMemoryOwnerAtCommit(owner)!==owner)throw Error('DJ learning changed');
    return write(next);
  });
}
// A ticket comes from an actual enabled screen, before the user's action.
// Erasure or an opt-out followed by opt-in cannot adopt old callbacks.
export function observeRhythm(row:Rhythm|undefined,choice:RhythmChoice,receipt?:string){
  if(!row?.owner||!aiAvailableNow()||purging)return;
  const own=epoch,link=aiOnlineEpoch();
  void exclusive(async()=>{
    const live=await primary();
    if(live.revision!==row.revision||!live.owner||!await currentSettings()||live.owner!==await getDjMemoryOwner())return;
    const next=noteChoice(live,choice,Date.now(),receipt);
    if(next===live||own!==epoch||!sameAiConnection(link)||!currentAtCommit(live))return;
    await write(next);
  }).catch(()=>{}); // Learning is optional; never fail playback or a save.
}
export function liveFormat(row:Rhythm|undefined,route:string|undefined){
  if(!row?.owner||!currentAtCommit(row))return;
  return rhythmMode(row,route);
}
export async function verifyFormat(row:Rhythm,route:string,mode:'quick'|'guide'){
  const fresh=await readRhythm();
  if(row.revision!==fresh.revision||liveFormat(fresh,route)!==mode)throw Error('Response format changed');
}
export async function clearMiuRhythm(){
  ++epoch;++purging;notify();
  try{
    await exclusive(async()=>{
      for(const s of ['::bak','::corrupt'])if(!await appDurable.removeChecked(MIU_RHYTHM_KEY+s))throw Error('Rhythm erase failed');
      await write(emptyRhythm);
    },true);
  }finally{--purging;notify();}
}
