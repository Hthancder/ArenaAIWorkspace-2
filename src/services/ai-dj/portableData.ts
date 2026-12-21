// Whitelisted, inert transfer DTOs. No queue receipts, app control payloads,
// account IDs, endpoint, permission, hidden prompt or role assignments travel.
import {validRoleText} from './roles';
import {validNoteTopic,type NoteTopic} from './localNoteLookup';
import {mixCriteria,mixRecipeName,type MixCriteria} from './mixWorkspace';
import {parsePortableSchedule,type PortableSchedule} from './portableSchedule';
import {legacyNoteId,wasRetired,type Tombstones} from './portableFence';

export const AI_FILE_LIMIT=4*1024*1024;
export const GROUPS=['notes','roles','chats','schedules','recipes','appearance'] as const;
export type Group=typeof GROUPS[number];
type Note={kind:'notes';text:string;createdAt:number;updatedAt?:number;expiresAt?:number;topic?:NoteTopic;source?:string};
type Chat={kind:'chats';title:string;createdAt:number;updatedAt:number;turns:readonly {role:'user'|'assistant';text:string}[]};
type Role={kind:'roles';name:string;style:string};
type Recipe={kind:'recipes';name:string;criteria:MixCriteria};
type Schedule={kind:'schedules';plan:PortableSchedule};
type Appearance={kind:'appearance';field:'mascot'|'reveal';value:boolean};
export type Portable=Readonly<{ref:string}&(Note|Chat|Role|Recipe|Schedule|Appearance)>;
export type FileView={legacy:boolean;items:Portable[];omitted:number;stamp:string};
export const token=(item:Portable)=>item.kind+':'+item.ref;
const format='holysic-ai-data-v2';
const invalid=():never=>{throw Error('format')};
function record(v:unknown):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
}
const only=(v:Record<string,unknown>,names:string[])=>Object.keys(v).every(k=>names.includes(k));
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8.64e15;
function iso(s:unknown){
  if(typeof s==='string'&&s.length<=27){
    const t=Date.parse(s);
    if(stamp(t)&&new Date(t).toISOString()===s)return t;
  }
}
// Never turn an apparent credential or a HolySic control message into
// shareable prose. Untrusted text is displayed as plain text, not HTML.
const forbidden=/(?:[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]|HolySic-SharedMusic\/|\b(?:file|content|blob|javascript):|\bdata:(?:\/\/|(?:text|image|audio|video|application)\/)|https?:\/\/[^/\s]*@|\bBearer\s+\S+|\bsk-[\w-]{12,}|-----BEGIN [\w ]*PRIVATE KEY-----|(?:api[_-]?key|access[_-]?token|authorization|password|cookie|signature|secret|x-api-key|[?&](?:token|key|sig))["']?\s*[:=])/iu;
const safe=(s:unknown,max:number):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=max&&!forbidden.test(s);
export function decodeItem(v:unknown):Portable|undefined{
  if(!record(v)||typeof v.ref!=='string'||!/^[0-9a-f]{36}$/.test(v.ref))return;
  const ref=v.ref;
  const fields=(...names:string[])=>only(v,['kind','ref',...names]);
  if(v.kind==='notes'&&fields('text','createdAt','updatedAt','expiresAt','topic','source')&&safe(v.text,160)&&stamp(v.createdAt)&&
      (v.updatedAt===undefined||stamp(v.updatedAt)&&v.updatedAt>=v.createdAt)&&
      (v.expiresAt===undefined||stamp(v.expiresAt)&&v.expiresAt>v.createdAt)&&
      (v.topic===undefined||validNoteTopic(v.topic))&&
      (v.source===undefined||typeof v.source==='string'&&['manual','automatic','reviewed','requested','imported'].includes(v.source))){
    return {kind:'notes',ref,text:v.text.trim().replace(/\s+/g,' '),createdAt:v.createdAt,
      ...(v.updatedAt?{updatedAt:v.updatedAt}:{}),...(v.expiresAt?{expiresAt:v.expiresAt}:{}),
      ...(v.topic?{topic:v.topic}:{}),...(v.source?{source:v.source}:{})};
  }
  if(v.kind==='roles'&&fields('name','style')&&validRoleText(v)&&safe(v.name,48)&&safe(v.style,900))
    return {kind:'roles',ref,name:v.name.trim(),style:v.style.trim()};
  if(v.kind==='chats'&&fields('title','createdAt','updatedAt','turns')&&safe(v.title,60)&&!/\r|\n/.test(v.title)&&
     stamp(v.createdAt)&&stamp(v.updatedAt)&&v.createdAt<=v.updatedAt&&Array.isArray(v.turns)&&v.turns.length&&v.turns.length<=40000){
    const turns:{role:'user'|'assistant';text:string}[]=[];
    for(const t of v.turns){
      if(!record(t)||!only(t,['role','text'])||(t.role!=='user'&&t.role!=='assistant')||!safe(t.text,4000))return;
      turns.push({role:t.role,text:t.text});
    }
    return {kind:'chats',ref,title:v.title.trim(),createdAt:v.createdAt,updatedAt:v.updatedAt,turns};
  }
  if(v.kind==='appearance'&&fields('field','value')&&(v.field==='mascot'||v.field==='reveal')&&
     ref===appearanceRef(v.field)&&typeof v.value==='boolean')return {kind:'appearance',ref,field:v.field,value:v.value};
  if(v.kind==='recipes'&&fields('name','criteria')&&safe(v.name,48)){
    try{return {kind:'recipes',ref,name:mixRecipeName(v.name),criteria:mixCriteria(v.criteria)}}catch{return}
  }
  if(v.kind==='schedules'&&fields('plan')){
    const plan=parsePortableSchedule(v.plan);
    if(plan&&!forbidden.test(JSON.stringify(plan)))return {kind:'schedules',ref,plan};
  }
}
export const appearanceRef=(field:Appearance['field'])=>(field==='mascot'?'a':'b').repeat(36);
export function decodeFile(text:string):FileView{
  if(text.length>AI_FILE_LIMIT||new TextEncoder().encode(text).length>AI_FILE_LIMIT)throw Error('size');
  let v:unknown;
  try{v=JSON.parse(text)}catch{return invalid()}
  if(!record(v))return invalid();
  const legacy=v.format==='holysic-ai-data-v1';
  if(!legacy&&(v.format!==format||!only(v,['format','exportedAt','items'])))return invalid();
  if(!legacy&&iso(v.exportedAt)===undefined)return invalid();
  const date=iso(v.exportedAt);
  const stamp=date===undefined?'':new Date(date).toISOString();
  const raw=legacy?v.notes:v.items;
  if(!Array.isArray(raw)||raw.length>4000||!legacy&&!raw.length)return invalid();
  const items:Portable[]=[],ids=new Set<string>();
  for(const [i,entry] of raw.entries()){
    let candidate:unknown=entry;
    if(legacy){
      if(!record(entry))continue;
      const at=iso(entry.createdAt)??0;
      candidate={kind:'notes',ref:legacyNoteId(stamp,i,at),text:entry.text,createdAt:at};
    }
    let parsed:Portable|undefined;
    try{parsed=decodeItem(candidate)}catch{return invalid()}
    if(!parsed){if(legacy)continue;return invalid()}
    const key=token(parsed);
    if(ids.has(key))return invalid();
    ids.add(key);items.push(parsed);
  }
  return {legacy,stamp,items,omitted:raw.length-items.length};
}
export function encodeFile(items:readonly Portable[],now=Date.now()){
  if(!items.length||items.length>4000)throw Error('size');
  const text=JSON.stringify({format,exportedAt:new Date(now).toISOString(),items});
  decodeFile(text);
  return text;
}

export type Verdict='new'|'same'|'current'|'expired'|'forgotten'|'change'|'copy';
export type Review={item:Portable;verdict:Verdict;copyName?:string};
export const eligible=(r:Review)=>r.verdict==='new'||r.verdict==='copy'||r.verdict==='change';
const fold=(s:string)=>s.normalize('NFC').toLowerCase().trim();
const named=(item:Portable)=>'name' in item?item.name:'title'in item?item.title:undefined;
function signature(row:Portable){
  switch(row.kind){
    case 'notes':return fold(row.text);
    case 'roles':return JSON.stringify([fold(row.name),row.style]);
    case 'chats':return JSON.stringify([fold(row.title),row.turns]);
    case 'recipes':return JSON.stringify([fold(row.name),row.criteria]);
    case 'appearance':return row.field+':'+row.value;
    case 'schedules':return JSON.stringify(row.plan);
  }
}
/** Never infer replacement by matching a label. Name collisions are explicitly
 * selected separate copies. Existing IDs and retired IDs cannot be overwritten. */
export function review(items:readonly Portable[],local:readonly Portable[],retired:Tombstones,now=Date.now(),reserved:ReadonlySet<string>=new Set()):Review[]{
  const ids=new Set(local.map(token)),names=new Set<string>(),content=new Set<string>();
  const suffixes=new Map<string,number>();
  const key=(item:Portable)=>item.kind+':'+signature(item);
  for(const row of local){
    content.add(key(row));const name=named(row);
    if(name)names.add(row.kind+':'+fold(name));
  }
  return items.map((item):Review=>{
    if(item.kind!=='appearance'&&wasRetired(retired,item.kind,item.ref))return {item,verdict:'forgotten'};
    if(item.kind==='notes'&&item.expiresAt&&item.expiresAt<=now)return {item,verdict:'expired'};
    if(content.has(key(item)))return {item,verdict:'same'};
    if(item.kind==='appearance')return {item,verdict:'change'};
    if(ids.has(token(item))||reserved.has(token(item)))return {item,verdict:'current'};
    content.add(key(item));
    const name=named(item);
    if(name){
      const prefix=item.kind+':';
      if(names.has(prefix+fold(name))){
        const key=prefix+fold(name);
        let n=suffixes.get(key)??2,nameCopy='';
        do{
          const suffix=' · '+n++;
          nameCopy=name.slice(0,(item.kind==='chats'?60:48)-suffix.length).replace(/[\ud800-\udbff]$/u,'').trimEnd()+suffix;
        }while(names.has(prefix+fold(nameCopy)));
        suffixes.set(key,n);
        names.add(prefix+fold(nameCopy));
        return {item,verdict:'copy',copyName:nameCopy};
      }
      names.add(prefix+fold(name));
    }
    return {item,verdict:'new'};
  });
}
