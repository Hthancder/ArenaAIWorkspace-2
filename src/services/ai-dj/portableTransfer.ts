// A review is not a backup migration. Per-destination commits use the live
// owner's lock, recheck the preview and perform one primary write. A second
// category is always a separate, explicit action, never a compensating rollback.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {APPEARANCE_KEY,readDjAppearance,setDjAppearance} from '../../components/screens/useDjAppearance';
import {AI_SETTINGS_STORAGE_KEY} from '../ai/settings/settingsRepository';
import {aiOnlineEpoch,sameAiConnection} from '../net/aiAvailability';
import {sharePrivateJSON} from '../ui/privateJsonFile';
import {AI_FILE_LIMIT,GROUPS,appearanceRef,decodeItem,eligible,encodeFile,review,token,
  type FileView,type Group,type Portable,type Review} from './portableData';
import {FENCE_KEY,portableId,retiredReferences} from './portableFence';
import {DJ_MEMORY_OWNER_KEY} from './memoryOwner';
import {AI_DJ_MEMORY_MAX_NOTES,newAiDjNoteRevision,normalizeMemoryNote} from './memoryNotes';
import {aiDjNotesReadable,appendImportedDjNotes,loadAiDjMemoryNotes} from './memoryStore';
import {appendImportedRoles,readDjRoles,ROLE_BOOK_KEY} from './roleStore';
import {appendImportedChats} from './sessionStore';
import {readDjArchive,DJ_ARCHIVE_KEY} from './chatArchive';
import {MIX_WORKSPACE_KEY,mixWorkspaceStore} from './mixWorkspaceStore';
import {MIX_MAX_RECIPES} from './mixWorkspace';
import {readMusicSchedules,appendPausedMusicSchedules,MUSIC_SCHEDULE_KEY} from './musicScheduleStore';
import {canAddSchedule} from './musicSchedule';
import {projectPortableSchedule,restorePortableSchedule} from './portableSchedule';
import {aiDjStorageVersion,aiDjStorageCurrent} from './erasure';

const PREFS='@holysic/preferences_v1';
const primary:Record<Group,string>={notes:'@holysic/ai/ai_dj_memory_v1',chats:DJ_ARCHIVE_KEY,
  roles:ROLE_BOOK_KEY,schedules:MUSIC_SCHEDULE_KEY,recipes:MIX_WORKSPACE_KEY,appearance:APPEARANCE_KEY};
const web=()=>typeof document!=='undefined'&&typeof window!=='undefined';
const validScope=(owner:string|null,prefs:string|null,settings:string|null)=>{
  const user=JSON.parse(prefs??'{}'),ai=JSON.parse(settings??'{}');
  if(!user||typeof user!=='object'||Array.isArray(user)||user.guestMode!==undefined&&user.guestMode!==false||
    owner!==null&&!/^"[a-f0-9]{64}"$/.test(owner)||ai?.masterEnabled!==true)throw Error('profile');
  return JSON.stringify([owner,user.profileName,ai.masterEnabled,ai.enabledFeatureIds?.includes('ai-dj')]);
};
const readScope=async()=>validScope(...await Promise.all([
  AsyncStorage.getItem(DJ_MEMORY_OWNER_KEY),AsyncStorage.getItem(PREFS),AsyncStorage.getItem(AI_SETTINGS_STORAGE_KEY)
]));
const webScope=()=>validScope(window.localStorage.getItem(DJ_MEMORY_OWNER_KEY),
  window.localStorage.getItem(PREFS),window.localStorage.getItem(AI_SETTINGS_STORAGE_KEY));
const requireSame=(ok:boolean)=>{if(!ok)throw Error('changed')};
const webValue=(key:string)=>web()?window.localStorage.getItem(key):null;
const keysFor=(groups:readonly Group[])=>[...groups.map(g=>primary[g]),FENCE_KEY,...(groups.includes('notes')?[primary.notes+'::reset']:[])];
const snapshot=(groups:readonly Group[])=>Object.fromEntries(keysFor(groups).map(k=>[k,webValue(k)]));
const pick=<K extends Group>(rows:readonly Review[],kind:K)=>rows.flatMap(r=>r.item.kind===kind?
  [{...r.item,...(r.copyName?kind==='chats'?{title:r.copyName}:{name:r.copyName}:{})} as Extract<Portable,{kind:K}>]:[]);

export type Transfer=Awaited<ReturnType<typeof openTransfer>>;
export async function openTransfer(file?:FileView){
  const epoch=aiOnlineEpoch(),notesEpoch=aiDjStorageVersion('notes'),chatEpoch=aiDjStorageVersion('sessions');
  const need=(kind:Group)=>!file||file.items.some(v=>v.kind===kind);
  const relevant=GROUPS.filter(need),scope=await readScope(),snap=snapshot(relevant);
  const broken:Group[]=[];
  const load=async<T,>(kind:Group,read:()=>Promise<T>)=>{
    if(!need(kind))return;
    try{return await read()}catch{broken.push(kind);return}
  };
  const [notes,roles,chats,schedules,recipes,appearance,retired]=await Promise.all([
    load('notes',async()=>{const rows=await loadAiDjMemoryNotes();if(!aiDjNotesReadable(rows))throw Error('invalid');return rows;}),
    load('roles',readDjRoles),load('chats',readDjArchive),load('schedules',readMusicSchedules),
    load('recipes',mixWorkspaceStore.readRecipes),load('appearance',readDjAppearance),
    file?retiredReferences():Promise.resolve(new Set<string>()),
  ]);
  // An expired/private/omitted row is not a free slot. A stale file with
  // the same ID must not duplicate it or restore a previous revision.
  const reserved=new Set<string>(),local:Portable[]=[];
  let omitted=0;
  const add=(v:{kind:Group;ref:string;[key:string]:unknown})=>{
    reserved.add(v.kind+':'+v.ref);
    try{const item=decodeItem(v);if(item){local.push(item);return}}catch{}
    ++omitted;
  };
  for(const n of notes??[]){
    if(n.expiresAt&&n.expiresAt<=Date.now()){reserved.add('notes:'+(n.portableId??portableId('notes',n.id)));++omitted;continue}
    add({kind:'notes',ref:n.portableId??portableId('notes',n.id),text:n.text,createdAt:n.createdAt,
      updatedAt:n.updatedAt,topic:n.topic,expiresAt:n.expiresAt,source:n.origin});
  }
  for(const r of roles?.roles??[])add({kind:'roles',ref:portableId('roles',r.id),name:r.name,style:r.style});
  for(const s of chats??[]){
    // Receipts, private disclosures and app envelopes are not chat text. Never
    // silently cut an exchange in half or promote a redacted reply to prose.
    if(!s.turns.length||s.turns.some(t=>t.privateScopes?.length||t.localAction||t.queueReceipt||t.playlistReceipt||
      t.delivery||t.interrupted||t.hasPlaybackStatus||t.profileStamp||t.clockRecipient)){
      reserved.add('chats:'+portableId('chats',s.id));++omitted;continue;
    }
    add({kind:'chats',ref:portableId('chats',s.id),title:s.title,createdAt:s.createdAt,updatedAt:s.updatedAt,
      turns:s.turns.map(({role,text})=>({role,text}))});
  }
  for(const s of schedules??[])add({kind:'schedules',ref:portableId('schedules',s.id),plan:projectPortableSchedule(s)});
  for(const r of recipes??[])add({kind:'recipes',ref:portableId('recipes',r.id),name:r.name,criteria:r.criteria});
  if(appearance)for(const field of ['mascot','reveal'] as const)add({kind:'appearance',ref:appearanceRef(field),field,value:appearance[field]});
  const rows:Review[]=file?review(file.items.filter(item=>!broken.includes(item.kind)),local,retired,Date.now(),reserved):
    local.map(item=>({item,verdict:'new'}));
  const guard=(groups:readonly Group[]=relevant)=>{
    requireSame(sameAiConnection(epoch)&&aiDjStorageCurrent('notes',notesEpoch)&&aiDjStorageCurrent('sessions',chatEpoch));
    if(web()){
      requireSame(webScope()===scope);
      for(const k of keysFor(groups))
        requireSame(webValue(k)===snap[k]);
    }
  };
  guard();
  const commit=async(keys:ReadonlySet<string>,stillOpen:()=>boolean)=>{
    const selected=rows.filter(r=>keys.has(token(r.item)));
    const groups=[...new Set(selected.map(r=>r.item.kind))];
    if(!selected.length||selected.length!==keys.size||!selected.every(eligible)||file&&groups.length!==1)throw Error('changed');
    const check=()=>{
      requireSame(stillOpen());
      guard(groups);
      if(selected.some(r=>r.item.kind==='notes'&&r.item.expiresAt&&r.item.expiresAt<=Date.now()))throw Error('changed');
    };
    check();
    requireSame(await readScope()===scope);
    check();
    if(!file){
      // Re-project before a share; even an unchanged object ID cannot export
      // the old text of a just-revoked note, role or shortened chat.
      const current=await openTransfer();
      const actual=current.rows.filter(r=>keys.has(token(r.item)));
      requireSame(JSON.stringify(actual)===JSON.stringify(selected));
      const text=encodeFile(selected.map(r=>r.item));
      check();
      await sharePrivateJSON(text,'HolySic-Miu-'+new Date().toISOString().slice(0,10),'.json',AI_FILE_LIMIT,check);
      return;
    }
    const latest=await retiredReferences();
    requireSame(!selected.some(r=>r.item.kind!=='appearance'&&review([r.item],[],latest)[0].verdict==='forgotten'));
    check();
    const now=Date.now();
    switch(groups[0]){
      case 'notes':{
        if(!notes)throw Error('changed');
        if(notes.length+selected.length>AI_DJ_MEMORY_MAX_NOTES)throw Error('capacity');
        const additions=pick(selected,'notes').map(n=>{
          const value=normalizeMemoryNote({id:'n'+newAiDjNoteRevision().replace(/-/g,'').slice(0,40),portableId:n.ref,
            origin:'imported',importedAt:now,createdAt:n.createdAt,updatedAt:n.updatedAt,expiresAt:n.expiresAt,
            topic:n.topic,text:n.text,usedCount:0,autoLocalOnly:true,revision:newAiDjNoteRevision()});
          if(!value)throw Error('invalid');
          return value;
        });
        await appendImportedDjNotes(notes,additions,check);break;
      }
      case 'roles':
        if(!roles)throw Error('changed');
        await appendImportedRoles(roles,pick(selected,'roles'),check);break;
      case 'recipes':
        if(!recipes)throw Error('changed');
        if(recipes.length+selected.length>MIX_MAX_RECIPES)throw Error('capacity');
        await mixWorkspaceStore.appendRecipes(recipes,pick(selected,'recipes').map(r=>
          ({id:'p28'+r.ref,name:r.name,criteria:r.criteria,revision:newAiDjNoteRevision()})),check);break;
      case 'chats':
        if(!chats)throw Error('changed');
        await appendImportedChats(chats,pick(selected,'chats').map(r=>({...r,id:'p28'+r.ref})),check);break;
      case 'schedules':{
        if(!schedules)throw Error('changed');
        const batch=[...schedules];
        const additions=pick(selected,'schedules').map(r=>{
          if(!canAddSchedule(batch))throw Error('capacity');
          const plan=restorePortableSchedule(r.plan,now);
          if(!plan)throw Error('invalid');
          const row={...plan,id:'p28-'+r.ref};
          batch.push(row);return row;
        });
        await appendPausedMusicSchedules(additions,live=>{requireSame(JSON.stringify(live)===JSON.stringify(schedules));check()});
        break;
      }
      case 'appearance':{
        if(!appearance)throw Error('changed');
        const patch=Object.fromEntries(pick(selected,'appearance').map(r=>[r.field,r.value]));
        await setDjAppearance(patch,{base:appearance,guard:check});break;
      }
    }
  };
  return {rows,broken,omitted:file?.omitted??omitted,commit,file,scope,guard};
}
