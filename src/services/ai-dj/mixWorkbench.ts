// Interactive only. Loading a workbench or a stored recipe must never issue a catalogue or model
// request. Each job has exactly one catalogue phase, one ranking phase, and a separate explicit save.
import {mixWorkspaceStore as S} from './mixWorkspaceStore';
import {mixCriteria,type MixCriteria,type MixJob,type MixPublicTrack,type MixWorkspace} from './mixWorkspace';
import {checkMixRecipeGrant,collectMixRecipe,rankMixRecipe,resolveMixRecipeTracks} from './mixRecipeEngine';
import {eligibleMixRows,insertMixPlaylistOnce} from './mixLibrary';
import {assertStoredMixAccess,readStoredMixGrant} from './mixReadOnlyAccess';
import {onMixStorageEvent} from './mixStorageEvents';
import {mixRunOwner} from './mixRunOwner';
export type MixGrant={recipient:string;stamp:string};
const live=(signal:AbortSignal)=>{if(signal.aborted)throw Error('mix_cancelled');};
async function rights(j:Pick<MixJob,'recipient'|'grantStamp'>){return checkMixRecipeGrant(j.recipient,j.grantStamp);}
async function allEligible(rows:readonly MixPublicTrack[]){
  if((await eligibleMixRows(rows)).length!==rows.length)throw Error('mix_tracks_changed');
}
export type MixView=MixWorkspace & {unavailableDraft?:Pick<MixJob,'id'|'revision'>;blocked?:boolean};
async function read():Promise<MixView>{
  const s=await S.read();if(!s.job)return s;
  try { await assertStoredMixAccess(s.job);return s; }
  catch (error) {
    // A locked or damaged permission/eligibility store is NOT a deletion request. Even when
    // the endpoint changed, never expose retained metadata or silently upgrade a grant.
    return {recipes:s.recipes,unavailableDraft:{id:s.job.id,revision:s.job.revision},
      blocked:error instanceof Error && error.message==='mix_tracks_changed'};
  }
}
// Web storage notifications notify a hidden running view; immediately-before-transfer guards remain
// authoritative when the browser suspends or delays an event. Only the matching owner can stop.
function watchJob(job:MixJob,signal:AbortSignal):()=>void{
  const changed=(event:StorageEvent)=>{
    if(event.key!==null && !['@holysic/ai/mix_workspace_v1','@holysic/ai/settings_v1','@holysic/ai/custom_provider_v1','@holysic/preferences_v1'].includes(event.key))return;
    void (async()=>{const workspace=await S.read();if(workspace.job?.id!==job.id)throw Error('mix_stale');
      await rights(job);await allEligible(workspace.job.candidates);})().catch(()=>mixRunOwner.stopIf(signal));
  };
  return onMixStorageEvent(changed);
}
async function drive(job:MixJob,signal:AbortSignal):Promise<MixJob>{
  live(signal);await rights(job);live(signal);
  let lease=await S.claim(job.id,job.revision,job.recipient,job.grantStamp);
  const unwatch=watchJob(lease,signal);
  const guard=async()=>{live(signal);await S.assertCurrent(lease);await rights(lease);await allEligible(lease.candidates);live(signal);};
  try {
    if(lease.stage==='collecting'){
      const result=await collectMixRecipe(lease.criteria,signal,guard),eligible=await eligibleMixRows(result);
      await guard();if(eligible.length<lease.criteria.count)throw Error('mix_not_enough_tracks');
      lease=await S.collected(lease,eligible);
    }
    if(lease.stage!=='ranking')throw Error('mix_stale');
    const ids=await rankMixRecipe(lease.criteria,lease.candidates,lease.recipient,lease.grantStamp,signal,guard);
    await guard();return await S.ranked(lease,ids);
  }catch(error){try{await S.release(lease);}catch{/* deleted/expired/newer or locked: never resurrect */}throw error;}finally{unwatch();}
}
export const mixWorkbench={
  read,running:mixRunOwner.running,stop:mixRunOwner.stop,
  subscribe(f:()=>void) {
    const off=S.subscribe(f),offRun=mixRunOwner.subscribe(f);
    const changed=(e:StorageEvent)=>{if(e.key===null || ['@holysic/ai/settings_v1','@holysic/ai/custom_provider_v1','@holysic/preferences_v1'].includes(e.key))f();};
    const offExternal=onMixStorageEvent(changed);
    return ()=>{off();offRun();offExternal();};
  },pin:S.pin,edit:S.edit,deleteRecipe:S.deleteRecipe,grant:()=>readStoredMixGrant(),
  async start(criteria:MixCriteria,grant:MixGrant,signal:AbortSignal,recipe?:{id:string;revision:string}){
    return mixRunOwner.run(async signal=>{live(signal);const reviewed=await checkMixRecipeGrant(grant.recipient,grant.stamp);live(signal);
    const job=await S.start(mixCriteria(criteria),reviewed.recipient,reviewed.stamp,recipe);
    return drive(job,signal);},signal);
  },resume:(job:MixJob,signal:AbortSignal)=>mixRunOwner.run(s=>drive(job,s),signal),
  select:(job:MixJob,orderedIds:readonly number[])=>mixRunOwner.run(signal=>S.select(job,orderedIds,async canonical=>{
    // No catalogue lookup, model call, playlist operation or new grant. Eligibility uses
    // the full retained pool: a now-withheld draft cannot be operated using stale labels.
    live(signal);
    // Web AsyncStorage uses these same localStorage sources. A change while the asynchronous
    // grant/block checks await must not slip through, even in a suspended second tab.
    const snapshot=()=>typeof window!=='undefined'&&typeof document!=='undefined'
      ? ['@holysic/ai/settings_v1','@holysic/ai/custom_provider_v1','@holysic/preferences_v1'].map(k=>window.localStorage.getItem(k)):undefined;
    const before=snapshot();
    await rights(canonical);await allEligible(canonical.candidates);await rights(canonical);
    return ()=>{live(signal);if(before&&snapshot()?.some((v,i)=>v!==before[i]))throw Error('mix_stale');};
  })),
  async discard(job:Pick<MixJob,'id'|'revision'>){await S.discard(job.id,job.revision);},
  async save(job:MixJob,signal:AbortSignal){
    return mixRunOwner.run(async signal=>{live(signal);await rights(job);live(signal);
    // The ready lease keeps parallel tabs from sending duplicate lookup requests but never
    // holds the store lock over network I/O. A concurrent discard/reset can invalidate it now.
    const lease=await S.claimReady(job);
    const unwatch=watchJob(lease,signal);try{
    const selected=lease.chosenIds.map(id=>lease.candidates.find(t=>t.id===id)!);
    const grantAndBlocklist=async()=>{live(signal);await rights(lease);await allEligible(selected);live(signal);};
    let tracks;
    try {
      const guard=async()=>{await S.assertCurrent(lease);await grantAndBlocklist();};
      tracks=await resolveMixRecipeTracks(selected,signal,guard);await guard();
    }catch(error){try{await S.release(lease);}catch{/* never restore discarded data */}throw error;}
    await S.accept(lease,async(id,actual)=>{
      try{await grantAndBlocklist();}catch{return false;}
      return insertMixPlaylistOnce(id,'DJ · '+actual.criteria.vibe,tracks,grantAndBlocklist);
    });
    }finally{unwatch();}
    },signal);
  },
};
