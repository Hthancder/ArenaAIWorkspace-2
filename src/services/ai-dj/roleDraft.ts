import {loadAiPlatformSettings,runAiDjAgentTurn} from '../ai/appRuntime';
import {customProviderConfigRepository} from '../ai/providers/customProviderConfig';
import {chatRouteMatches,chatRunAuthority} from './chatRunOwner';
import {roleRecipient,validRoleStyle} from './roles';
import {readDjRoles} from './roleStore';
import type {AiTransferBinding} from '../ai/contracts/types';

export async function djRoleTarget(){
  const [settings,config]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
  const recipient=roleRecipient(settings,config);
  if(!recipient||!config)return;
  return {recipient,label:new URL(config.baseUrl).host+' · '+config.modelId,config,
    authority:chatRunAuthority(settings,config),budget:settings.context};
}
/** No catalogue, role library, current track, user profile or transcript. The only
 * inputs to this separate request are the two fields previewed by the editor. */
export async function draftDjRole(vi:boolean,brief:string,style:string,recipient:string,revision:string|null,signal:AbortSignal,guard?:(route?:AiTransferBinding)=>Promise<void>){
  const target=await djRoleTarget();
  if(!target||recipient!==target.recipient||!validRoleStyle(brief)||(style.trim()&&!validRoleStyle(style)))throw Error('Review role brief');
  const check=async(route?:AiTransferBinding)=>{
    const [live,book]=await Promise.all([djRoleTarget(),readDjRoles()]);
    await guard?.(route);
    if(signal.aborted||live?.authority!==target.authority||book.revision!==revision||(route&&!chatRouteMatches(route,target.config)))throw {code:'cancelled'};
  };
  await check();
  const {value}=await runAiDjAgentTurn({
    message:JSON.stringify({brief:brief.trim(),...(style.trim()?{currentStyle:style.trim()}:{})}),
    history:[],...(target.budget?{contextBudget:target.budget}:{}),
    context:{appLanguage:vi?'vi':'en',sources:[],roleEditor:true},
  },{search:async()=>[],nowPlaying:async()=>undefined,offer:async()=>undefined,resolve:()=>[]},
  // Subscribe even though this tool-free request renders no partial text.
  // The orchestrator then sees transport_handoff and will not replay a paid
  // POST on a dropped response. A retry always takes another deliberate tap.
  signal,{assertCurrent:check,onStreamEvent:()=>{}},false);
  await check();
  if(!validRoleStyle(value.reply)||value.toolCallCount)throw Error('Invalid role');
  return value.reply.trim();
}
