import {markForgotten} from './portableFence';
import {appDurable} from '../storage/store';
import {activeRole,blankRoles,editDjRoles,roleKey,validRoleBook,type DjRoleBook,type DjRoleChange,type DjRole} from './roles';
import type { ConversationMode } from './conversationMode';

export const ROLE_BOOK_KEY='@holysic/ai/ai_dj_roles_v1';
const web=()=>typeof window!=='undefined'&&typeof document!=='undefined';
let serial:Promise<unknown>=Promise.resolve();
const listeners=new Set<()=>void>();
export function onDjRoleChange(fn:()=>void){
  const observe=(e:StorageEvent)=>{if(!e.key||e.key===ROLE_BOOK_KEY)fn();};
  listeners.add(fn);
  if(web())window.addEventListener('storage',observe);
  return ()=>{listeners.delete(fn);if(web())window.removeEventListener('storage',observe);};
}
async function exclusive<T>(fn:()=>Promise<T>,erase=false):Promise<T>{
  if(web()){
    if(!globalThis.navigator?.locks?.request){
      if(!erase)throw Error('Cannot lock DJ roles');
    } else return await navigator.locks.request('holysic.ai.roles',fn);
  }
  const next=serial.then(fn,fn);
  serial=next.catch(()=>undefined);return next;
}
export async function readDjRoles():Promise<DjRoleBook>{
  const result=await appDurable.read<DjRoleBook>(ROLE_BOOK_KEY,{fallback:blankRoles,validate:validRoleBook,primaryOnly:true});
  if(result.source==='empty')return blankRoles;
  if(result.source!=='stored'||!validRoleBook(result.value))throw Error('Cannot read DJ roles');
  return result.value;
}
export async function saveDjRoleChange(base:DjRoleBook,change:DjRoleChange,beforeWrite?:()=>Promise<void>){
  return exclusive(async()=>{
    const live=await readDjRoles();
    if(live.revision!==base.revision)throw Error('Roles changed');
    const next=editDjRoles(live,change);
    if(change.type==='remove'||change.type==='undoIntro')await markForgotten('roles',[change.id]);
    await beforeWrite?.();
    if(!await appDurable.writeChecked(ROLE_BOOK_KEY,next))throw Error('Cannot save DJ roles');
    listeners.forEach(fn=>fn());
    return next;
  });
}
export async function clearDjRoles(){
  return exclusive(async()=>{
    const old=await readDjRoles().catch(()=>undefined);
    if(old)await markForgotten('roles',old.roles.map(r=>r.id));
    for(const suffix of ['::bak','::corrupt'])if(!await appDurable.removeChecked(ROLE_BOOK_KEY+suffix))throw Error('Cannot erase DJ roles');
    // Leave a new, content-free generation so a stale editor on another tab cannot resurrect a role.
    if(!await appDurable.writeChecked(ROLE_BOOK_KEY,{revision:roleKey(),roles:[]}))throw Error('Cannot erase DJ roles');
    listeners.forEach(fn=>fn());
  },true);
}
export async function requireDjRole(role:DjRole,mode:ConversationMode|undefined){
  const book=web()?JSON.parse(window.localStorage.getItem(ROLE_BOOK_KEY)??'null'):await readDjRoles();
  const live=validRoleBook(book)?activeRole(book,mode,role.recipient):undefined;
  if(!live||live.id!==role.id||live.revision!==role.revision||live.style!==role.style)throw Error('Role changed');
}

/** Add inactive role copies. No imported IDs are usable as a current route,
 * active role reference, or saved default. A race discards the entire batch. */
export function appendImportedRoles(base:DjRoleBook,rows:readonly {name:string;style:string;ref:string}[],guard:()=>void){
  return exclusive(async()=>{
    const book=await readDjRoles();
    if(JSON.stringify(book)!==JSON.stringify(base)||!rows.length)throw Error('changed');
    const names=new Set(book.roles.map(r=>r.name.normalize().toLowerCase()));
    const copies=rows.map(({name,style,ref}):DjRole=>{
      const key=name.normalize().toLowerCase();
      if(!/^[0-9a-f]{36}$/.test(ref)||names.has(key)||name!==name.trim()||style!==style.trim())throw Error('invalid');
      names.add(key);
      return {id:`role-p28${ref}`,revision:roleKey(),name,style};
    });
    const next={...book,revision:roleKey(),roles:[...copies,...book.roles]};
    if(!validRoleBook(next))throw Error('invalid');
    guard();
    if(!await appDurable.writeChecked(ROLE_BOOK_KEY,next))throw Error('storage');
    listeners.forEach(fn=>fn());
  });
}
