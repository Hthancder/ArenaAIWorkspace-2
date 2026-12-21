// A preview is a read, not a mix job, search, save or queue item. Never persist its URL.
// Read the original storage bytes: the mutable workspace convenience reader may prune expired data.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {decodeMixWorkspace,type MixJob} from './mixWorkspace';
import {MIX_WORKSPACE_KEY} from './mixWorkspaceStore';
import {resolveMixRecipeTracks} from './mixRecipeEngine';
import {assertStoredMixAccess} from './mixReadOnlyAccess';

const KEYS=[MIX_WORKSPACE_KEY,'@holysic/ai/settings_v1','@holysic/ai/custom_provider_v1','@holysic/preferences_v1'];
const refuse=():never=>{throw Error('mix_sample_unavailable');};
// The web KV backing supports a synchronous final fence, including tabs that miss storage events.
function webSnapshot():Array<string|null>|undefined {
  if(typeof document==='undefined'||typeof window==='undefined')return;
  return KEYS.map(k=>window.localStorage.getItem(k));
}
export async function authorizedMixSample(expected:MixJob,id:number,signal:AbortSignal):Promise<{url:string;recheck:()=>Promise<void>}>{
  if(signal.aborted||!Number.isSafeInteger(id)||id<=0)refuse();
  const before=webSnapshot();
  // On native the final comparison also covers direct changes while consent and eligibility
  // were being read. Store snapshots exist only in this short-lived audition closure.
  const readKeys=()=>Promise.all(KEYS.map(k=>AsyncStorage.getItem(k)));
  const sourceBytes=before??await readKeys();
  const initial=sourceBytes[0],j=decodeMixWorkspace(initial).job;
  if(!j||j.id!==expected.id||j.revision!==expected.revision||j.stage!==expected.stage||
     j.recipient!==expected.recipient||j.grantStamp!==expected.grantStamp||
     (j.stage!=='ready'&&j.stage!=='ranking')||(j.stage==='ready'&&!j.chosenIds.includes(id)))return refuse();
  const row=j.candidates.find(r=>r.id===id),shown=expected.candidates.find(r=>r.id===id);
  if(!row?.hasSample||!shown?.hasSample||row.title!==shown.title||row.artist!==shown.artist||row.durationSec!==shown.durationSec) return refuse();
  const stillCurrent=()=>{
    const now=Date.now();
    if(signal.aborted||now<j.createdAt||now>=j.expiresAt||(j.busyUntil!==undefined&&j.busyUntil>now)||
       (before&&webSnapshot()?.some((v,i)=>v!==before[i])))refuse();
  };
  const recheck=async()=>{
    stillCurrent();
    if(await AsyncStorage.getItem(MIX_WORKSPACE_KEY)!==initial)refuse();
    // A projection only: never repair, back up, prune or replace another feature's state.
    await assertStoredMixAccess(j);
    if(!before&&(await readKeys()).some((value,index)=>value!==sourceBytes[index]))refuse();
    stillCurrent();
  };
  const [track]=await resolveMixRecipeTracks([row],signal,recheck,'sample');
  await recheck();
  if(!track?.streamUrl||track.id!=='itunes-'+id)return refuse();
  return {url:track.streamUrl,recheck};
}
