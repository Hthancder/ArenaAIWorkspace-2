import type { RuntimeSchema } from '../ai/contracts/types';
import { isPlainRecord } from '../ai/contracts/validation';
import type { AiSettingsV1 } from '../ai/settings/settingsRepository';
import type { CustomProviderConfig } from '../ai/providers/customOpenAiCompatible';
import { validDjRoleId, type ConversationMode, type DjRoleId } from './conversationMode';

export const ROLE_NAME_LIMIT = 48;
export const ROLE_STYLE_LIMIT = 900;
export interface RoleText { readonly name: string; readonly style: string }
export interface DjRole extends RoleText {
  readonly id: DjRoleId;
  readonly revision: DjRoleId;
  /** A role is a user-written recurring prompt for one explicitly chosen route.
   * No keys, headers, history, personal notes or permissions are copied here. */
  readonly recipient?: string;
}
export interface DjRoleBook {
  readonly revision: DjRoleId | null;
  readonly defaultId?: DjRoleId;
  readonly roles: readonly DjRole[];
}
export const blankRoles: DjRoleBook = {revision:null,roles:[]};
export function roleRecipient(settings: AiSettingsV1, config?: CustomProviderConfig) {
  if(!config?.baseUrl || !config.modelId || config.modelId!==settings.modelId || !settings.masterEnabled ||
     !settings.enabledFeatureIds.includes('ai-dj-agent') || !settings.remoteDataCategories.includes('prompt') ||
     !settings.consents.some(r=>r.featureId==='ai-dj-agent'&&r.providerId===settings.providerProfileId&&r.categories.includes('prompt')))return;
  return JSON.stringify([settings.providerProfileId,config.baseUrl,config.modelId,config.apiFormat]);
}
export const roleKey = (): DjRoleId =>
  ('role-'+Date.now().toString(36)+Math.random().toString(36).slice(2).padEnd(10,'0')+Math.random().toString(36).slice(2)) as DjRoleId;

const validPart=(s:unknown,max:number):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=max&&
  !/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s) &&
  !/(?:\bBearer\s+[\w.-]{10,}|\bsk-[a-zA-Z0-9_-]{12,}|-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:api[_-]?key|access[_-]?token|password)\s*[:=])/i.test(s);
export const validRoleStyle=(s:unknown):s is string=>validPart(s,ROLE_STYLE_LIMIT);
export const validRoleText=(v:unknown):v is RoleText=>isPlainRecord(v)&&validPart(v.name,ROLE_NAME_LIMIT)&&!v.name.includes('\n')&&validRoleStyle(v.style);
export function validRoleBook(v:unknown):v is DjRoleBook {
  if(!isPlainRecord(v)||!validDjRoleId(v.revision)||!Array.isArray(v.roles))return false;
  const ids=new Set<DjRoleId>(), revisions=new Set<DjRoleId>();
  for(const item of v.roles){
    if(!isPlainRecord(item)||!validDjRoleId(item.id)||ids.has(item.id)||!validDjRoleId(item.revision)||revisions.has(item.revision)||
       (item.recipient!==undefined && (typeof item.recipient!=='string'||!item.recipient||item.recipient.length>2048))||!validRoleText(item))return false;
    ids.add(item.id);revisions.add(item.revision);
  }
  return v.defaultId===undefined || (validDjRoleId(v.defaultId)&&ids.has(v.defaultId));
}
export function effectiveRole(book:DjRoleBook, mode?:ConversationMode) {
  const id=!mode||mode==='standard'?book.defaultId:mode;
  return book.roles.find(r=>r.id===id);
}
export function activeRole(book:DjRoleBook, mode:ConversationMode|undefined, recipient?:string) {
  const role=effectiveRole(book,mode);
  if(recipient && role?.recipient===recipient)return role;
}
export type DjRoleChange =
  | {type:'remove';id:DjRoleId}
  | {type:'use';id:DjRoleId;recipient:string;asDefault:boolean}
  | {type:'clearDefault'}
  | {type:'undoIntro';id:DjRoleId;previous?:DjRoleId}
  | {type:'save';id?:DjRoleId;value:RoleText;asDefault?:boolean;recipient?:string};

export function editDjRoles(current:DjRoleBook,change:DjRoleChange):DjRoleBook {
  let roles=current.roles, defaultId=current.defaultId;
  if(change.type==='clearDefault')defaultId=undefined;
  else {
    const old=roles.find(r=>r.id===change.id);
    if(change.id && !old)throw Error('Missing role');
    if(change.type==='undoIntro'){
      if(change.id!==defaultId||change.previous===change.id||
        (change.previous&&!roles.some(r=>r.id===change.previous)))throw Error('Role changed');
      roles=roles.filter(r=>r.id!==change.id);
      defaultId=change.previous;
    } else if(change.type==='remove'){
      roles=roles.filter(r=>r.id!==change.id);
      if(defaultId===change.id)defaultId=undefined;
    } else if(change.type==='use'){
      if(!change.recipient)throw Error('No recipient');
      roles=roles.map(r=>r.id===change.id && r.recipient!==change.recipient ? {...r,revision:roleKey(),recipient:change.recipient}:r);
      if(change.asDefault)defaultId=change.id;
    } else {
      const name=change.value.name.trim(),style=change.value.style.trim();
      if(!validRoleText({name,style})||roles.some(r=>r.id!==change.id&&r.name.normalize().toLowerCase()===name.normalize().toLowerCase()))
        throw Error('Invalid or duplicate role');
      if(change.asDefault && !change.recipient)throw Error('No recipient');
      // Editing a role cannot authorize a new endpoint unless the listener deliberately activates it there.
      const recipient=change.asDefault||old?.recipient===change.recipient?change.recipient:undefined;
      if(old?.id===defaultId&&!recipient)defaultId=undefined;
      const next:DjRole={id:old?.id??roleKey(),revision:roleKey(),name,style,...(recipient?{recipient}:{})};
      roles=old?roles.map(r=>r===old?next:r):[next,...roles];
      if(change.asDefault)defaultId=next.id;
    }
  }
  const next={revision:roleKey(),...(defaultId?{defaultId}:{}),roles};
  if(!validRoleBook(next))throw Error('Invalid role book');
  return next;
}

export interface RoleProposal extends RoleText {
  readonly action:'create'|'revise';
  readonly evidence:string;
}
/** A proposal never writes, never selects a role by name and cannot turn data access on. */
export const roleProposalSchema:RuntimeSchema<RoleProposal>={
  id:'dj-role-proposal',version:1,
  jsonSchema:{type:'object',additionalProperties:false,required:['action','name','style','evidence'],properties:{
    action:{type:'string',enum:['create','revise'],description:'Revise only the currently applied listenerRole, never another one.'},
    name:{type:'string',minLength:1,maxLength:ROLE_NAME_LIMIT,description:'Short display name without personal facts.'},
    style:{type:'string',minLength:1,maxLength:ROLE_STYLE_LIMIT,description:'Complete proposed conversational style, language, address or formatting. No app actions or private details.'},
    evidence:{type:'string',minLength:1,maxLength:1000,description:'Quote the listener’s exact request for this role change, from this message.'},
  }},
  parse(v){
    if(!isPlainRecord(v)||Object.keys(v).some(k=>!['action','name','style','evidence'].includes(k))||
       (v.action!=='create'&&v.action!=='revise')||!validPart(v.evidence,1000)||!validRoleText(v))
      return {ok:false,issues:[{path:'$',code:'invalid_value',message:'Expected role wording and the exact current request'}]};
    return {ok:true,value:{action:v.action,name:v.name.trim(),style:v.style.trim(),evidence:v.evidence.trim()}};
  },
};
