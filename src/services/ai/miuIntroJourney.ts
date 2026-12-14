import {sha256Hex} from '../crypto/sha2';
import {appDurable} from '../storage/store';
import {aiOnlineEpoch,onAiOffline,sameAiConnection} from '../net/aiAvailability';
import {chatRunAuthority} from '../ai-dj/chatRunOwner';
import {djMemoryOwnerAtCommit,getDjMemoryOwner,DJ_MEMORY_OWNER_KEY} from '../ai-dj/memoryOwner';
import {djListenerProfile} from '../ai-dj/listenerProfile';
import {draftDjRole} from '../ai-dj/roleDraft';
import {activeRole,roleRecipient,validRoleStyle,type DjRoleBook} from '../ai-dj/roles';
import {readDjRoles,saveDjRoleChange,onDjRoleChange} from '../ai-dj/roleStore';
import {onMixStorageEvent} from '../ai-dj/mixStorageEvents';
import {AI_DJ_POLICY_VERSION,aiSettingsRepository} from './appRuntime';
import {AI_SETTINGS_STORAGE_KEY} from './settings/settingsRepository';
import {customProviderConfigRepository} from './providers/customProviderConfig';
import {generationFor} from './providers/generationProfiles';
import {introBrief,firstTake,type IntroDraft,type IntroRecord,type IntroReceipt,type IntroVoice,type Take} from './miuIntro';
import {introTransaction,readMiuIntro,staleIntro,withIntroDelivery} from './miuIntroStore';

const prefsKey='@holysic/preferences_v1';
const configKey='@holysic/ai/custom_provider_v1';
type SetupPrefs={guestMode?:boolean;profileName?:string;language?:string;playerStyle?:string;startTab?:string};
async function authority(createOwner=false){
  const config=await customProviderConfigRepository.load(true);
  const [settings,profile]=await Promise.all([
    aiSettingsRepository.load(true),
    appDurable.read<SetupPrefs>(prefsKey,{primaryOnly:true,fallback:{}}),
  ]);
  const receipt=settings.consents.find(c=>c.featureId==='ai-dj-agent'&&c.providerId===settings.providerProfileId&&
    c.categories.includes('prompt')&&c.policyVersion===AI_DJ_POLICY_VERSION);
  const recipient=roleRecipient(settings,config),prefs=profile.value;
  if(!config||!receipt||!recipient||settings.providerProfileId!=='custom-openai-compatible'||
    !['empty','stored'].includes(profile.source)||!prefs||typeof prefs!=='object'||Array.isArray(prefs)||
    (prefs.guestMode!==undefined&&prefs.guestMode!==false))throw staleIntro();
  const owner=await getDjMemoryOwner(createOwner);
  if(!owner)throw staleIntro();
  // Bind a preview to the original release, not just a hostname. No token,
  // header value, listening data, or profile is written to the checkpoint.
  const binding=sha256Hex(JSON.stringify(['miu-intro-v1',chatRunAuthority(settings,config),
    generationFor(config),settings.context,settings.network,prefs.language,owner]));
  const where=config.baseUrl+(config.apiFormat==='responses'?'/responses':'/chat/completions');
  const name=djListenerProfile(prefs)?.preferredName;
  return {recipient,binding,owner,where,model:config.modelId!,name,
    prefs:{startTab:prefs.startTab,playerStyle:prefs.playerStyle},
    showHistory:settings.localPersonalization==='allowed'&&!!settings.memory.useLocally,
    sharesName:!!name&&receipt.categories.includes('listener_profile')&&settings.remoteDataCategories.includes('listener_profile')};
}
const scopeFor=(binding:string,book:DjRoleBook)=>sha256Hex(JSON.stringify([binding,book.revision]));
export async function openMiuIntro(vi:boolean,createOwner=true){
  const epoch=aiOnlineEpoch();
  const [a,book,record]=await Promise.all([authority(createOwner),readDjRoles(),readMiuIntro()]);
  if(!sameAiConnection(epoch))throw staleIntro();
  const scope=scopeFor(a.binding,book);
  const body=record?.scope===scope?record.body:undefined;
  const take=firstTake(vi,a.prefs);
  const current=activeRole(book,undefined,a.recipient);
  const saved=body?.stage==='accepted'&&current?.id===body.role&&current.revision===body.roleVersion?body:undefined;
  if(saved){
    take.focus=saved.focus;
    if(saved.voice!=='custom')take.rhythm=saved.voice;
  }
  const draft:IntroDraft=body&&body.stage!=='accepted'&&body.stage!=='dismissed'&&body.vi===vi?body:{stage:'sample',...take};
  return {...a,book,scope,epoch,draft,saved,revision:record?.revision,vi,
    stale:!!record&&record.scope!==scope&&record.body.stage!=='dismissed'&&record.body.stage!=='accepted',
    uncertain:record?.body.stage==='pending'&&record.scope!==scope};
}
export type IntroView=Awaited<ReturnType<typeof openMiuIntro>>;
export async function getMiuIntroVoice():Promise<IntroVoice|undefined>{
  try{if((await readMiuIntro())?.body.stage==='accepted')return (await openMiuIntro(true,false)).saved?.voice;}catch{return;}
}
async function check(view:IntroView,signal?:AbortSignal){
  const [target,book,record]=await Promise.all([authority(),readDjRoles(),readMiuIntro()]);
  if(signal?.aborted||!djMemoryOwnerAtCommit(view.owner)||!sameAiConnection(view.epoch)||record?.revision!==view.revision||
     scopeFor(target.binding,book)!==view.scope||target.recipient!==view.recipient)throw staleIntro();
}
export async function updateIntro(view:IntroView,draft:IntroDraft|{stage:'dismissed'},signal?:AbortSignal){
  return introTransaction(view.revision,async write=>{
    await check(view,signal);
    const saved=await write(view.scope,draft);
    return {...view,revision:saved.revision,draft:draft.stage==='dismissed'?view.draft:draft,stale:false,uncertain:false};
  });
}
export function changeTake(view:IntroView,take:Take,stage:'sample'|'local'|'consent'){
  return updateIntro(view,{vi:view.vi,focus:take.focus,rhythm:take.rhythm,stage});
}
export function requestMiuDraft(view:IntroView,controller:AbortController){
  // A user can resume this screen without sending anything. Persist the
  // uncertain-spend state before any transport handoff, including first use.
  return withIntroDelivery(controller,async()=>{
    if(!['consent','pending'].includes(view.draft.stage))throw staleIntro();
    const abort=()=>controller.abort();
    const offline=onAiOffline(abort),changed=aiSettingsRepository.subscribe(abort),roles=onDjRoleChange(abort);
    const other=onMixStorageEvent(e=>{
      if(!e.key||e.key===configKey||e.key===DJ_MEMORY_OWNER_KEY||e.key===AI_SETTINGS_STORAGE_KEY)abort();
      if(e.key===prefsKey)void authority().then(a=>{if(a.binding!==view.binding)abort();},abort);
    });
    try{
      const {focus,rhythm,vi}=view.draft;
      let pending:IntroView;
      try{pending=await updateIntro(view,{stage:'pending',focus,rhythm,vi},controller.signal);}
      catch(error){
        if((error as {code?:string})?.code==='intro_changed')throw error;
        throw Object.assign(Error('Could not checkpoint'),{code:'intro_preflight'});
      }
      const guard=async()=>check(pending,controller.signal);
      const result=await draftDjRole(vi,introBrief(pending.draft),'',view.recipient,view.book.revision,controller.signal,guard);
      await guard();
      const ready:IntroDraft={stage:'ready',focus,rhythm,vi,style:result};
      try{return {view:await updateIntro(pending,ready,controller.signal)};}
      catch {
        // No repeat charge after a full result. If the owner is still live,
        // keep the wording on screen and let the listener retry *storage*.
        await guard();return {view:pending,unsaved:ready};
      }
    }finally{offline();changed();roles();other();}
  });
}
function freshName(view:IntroView){
  const base=view.vi?'Cùng Miu':'With Miu';
  const names=new Set(view.book.roles.map(r=>r.name.normalize().toLowerCase()));
  let candidate=base,n=1;
  while(names.has(candidate.toLowerCase()))candidate=base+' '+(++n);
  return candidate;
}
export async function useIntroVoice(view:IntroView,style:string){
  if(!['ready','local'].includes(view.draft.stage)||!validRoleStyle(style))throw Error('Invalid role text');
  return introTransaction(view.revision,async write=>{
    const guard=()=>check(view);
    await guard();
    const book=await saveDjRoleChange(view.book,{type:'save',asDefault:true,recipient:view.recipient,
      value:{name:freshName(view),style}},guard);
    const role=activeRole(book,undefined,view.recipient)!;
    const saved:IntroReceipt={stage:'accepted',focus:view.draft.focus,role:role.id,roleVersion:role.revision,previous:view.book.defaultId,
      voice:style.trim()===introBrief(view.draft)?view.draft.rhythm:'custom'};
    const scope=scopeFor(view.binding,book);
    // The actual book write is authoritative. Never invite a duplicate save
    // if only the convenience receipt failed. Undo is still possible in place.
    let record:IntroRecord|undefined;
    try{record=await write(scope,saved);}catch{}
    return {...view,book,saved,scope,revision:record?.revision??view.revision,receiptMissing:!record};
  });
}
export async function undoIntroVoice(view:IntroView){
  const receipt=view.saved;
  if(!receipt||view.book.defaultId!==receipt.role)throw staleIntro();
  return introTransaction(view.revision,async write=>{
    const guard=()=>check(view);
    await guard();
    const book=await saveDjRoleChange(view.book,{type:'undoIntro',id:receipt.role,previous:receipt.previous},guard);
    const scope=scopeFor(view.binding,book);
    // After undo the old receipt cannot match the new library revision.
    try{await write(scope,{stage:'dismissed'});}catch{}
  });
}
