import {AI_DJ_POLICY_VERSION,aiDjAuthorityAtCommit,aiSettingsRepository} from '../ai/appRuntime';
import {customProviderConfigRepository} from '../ai/providers/customProviderConfig';
import {createCustomOpenAiCompatibleAdapter} from '../ai/providers/customOpenAiCompatible';
import {aiApiKeyStore} from '../ai/providers/secureApiKeyStore';
import {aiOnlineEpoch,sameAiConnection} from '../net/aiAvailability';
import {aiDjConversationRequirements,checkAiDjReadiness} from './readiness';
import {chatRunAuthority} from './chatRunOwner';
import {parseDirection} from './miuSet';
import {validRoleStyle} from './roles';

// This transfer is strictly listener-authored text. No names of candidates,
// identifiers, player state, transcript, taste history or implicit retries.
export async function setTarget(){
  const settings=await aiSettingsRepository.load();
  const bound=aiDjAuthorityAtCommit(settings,await customProviderConfigRepository.load(true));
  const config=bound.config;
  if(!config||!checkAiDjReadiness({...bound,policyVersion:AI_DJ_POLICY_VERSION,
    ...aiDjConversationRequirements('ai-dj-agent','ai-dj-search')}).ready)return;
  return {config,label:new URL(config.baseUrl).host+' · '+config.modelId,authority:chatRunAuthority(bound.settings,config)};
}
export type SetTarget=NonNullable<Awaited<ReturnType<typeof setTarget>>>;
export async function steerFromText(text:string,target:SetTarget,signal:AbortSignal,alive:()=>boolean){
  const brief=text.trim(),epoch=aiOnlineEpoch();
  if(!validRoleStyle(brief)||brief.length>280)throw Error('Invalid cue');
  const check=async()=>{
    if((await setTarget())?.authority!==target.authority||!alive()||signal.aborted||!sameAiConnection(epoch))throw Error('Expired cue');
  };
  await check();
  const config=target.config;
  const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>config},
    {getApiKey:()=>aiApiKeyStore.get(),getCustomHeaders:()=>aiApiKeyStore.getCustomHeaders()},
    async(url,init)=>{
      await check();
      if(url!==config.baseUrl+(config.apiFormat==='responses'?'/responses':'/chat/completions')||init?.signal?.aborted)
        throw Error('Changed destination');
      return fetch(url,{...init,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    });
  const request=await adapter.generate({
    schemaId:'miu_set_direction',schemaVersion:1,maxOutputBytes:1200,maxOutputTokens:180,temperature:0,
    toolChoice:'none',dataCategories:['prompt'],
    responseSchema:{type:'object',additionalProperties:false,required:['arc','length','bias','avoid'],
      properties:{arc:{type:'string',enum:['orbit','close','roam']},length:{type:'string',enum:['short','long','any']},
        bias:{type:'string'},avoid:{type:'string'}}},
    messages:[
      {role:'system',content:'Translate this music request to a local selection policy ONLY. Return JSON {"arc":"orbit","length":"any","bias":"","avoid":""}. arc: close = similar artist/album or genre; roam = variety; orbit = leave and return or no preference. length: short, long or any for individual track length. bias: one artist, genre, album or song name to prefer. avoid: one to exclude. For bias and avoid copy exact substrings from input, max 80 chars each, else empty. No titles from your knowledge. No other fields.'},
      {role:'user',content:brief}
    ]
  },{signal,deadlineAt:(globalThis.performance?.now?.()??Date.now())+30000,requestId:'set-direction',attempt:1,modelId:config.modelId});
  await check();
  const d=request.status==='completed'?parseDirection(request.output,brief):undefined;
  if(!d)throw Error('Invalid direction');
  return d;
}
