import {Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Directory,File,Paths} from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import {JOURNAL_PREFIX,parseJournal,type JournalPage} from './journal';
import {civilDay,dateForDay} from './listeningCalendar';
import {journal} from './journalStore';
import {photos} from './journalFiles';
import {journalPicture} from './journalPicker';
import {ARCHIVE_BYTES,byteSize,parseArchive,reviewDay,restoreValue,type ImportDay} from './journalArchive';

export async function pagesBetween(from:string,through:string){
  if(!dateForDay(from)||!dateForDay(through)||from>through||through>civilDay(new Date()))throw Error('archive_range');
  const keys=(await AsyncStorage.getAllKeys()).filter(key=>{
    if(!key.startsWith(JOURNAL_PREFIX))return false;
    const date=key.slice(JOURNAL_PREFIX.length);
    return date>=from&&date<=through&&dateForDay(date);
  }).sort();
  const items:JournalPage[]=[];
  for(let i=0;i<keys.length;i+=32)for(const [key,raw] of await AsyncStorage.multiGet(keys.slice(i,i+32))){
    const page=parseJournal(key.slice(JOURNAL_PREFIX.length),raw);
    if(page.saved||page.draft)items.push(page);
  }
  return items;
}

export async function assertFresh(pages:readonly JournalPage[]){
  for(const before of pages){
    const fresh=await journal.read(before.day);
    if(JSON.stringify(fresh)!==JSON.stringify(before))throw Error('archive_changed');
  }
  assertAtPublication(pages);
}

export function assertAtPublication(pages:readonly JournalPage[]){
  if(Platform.OS==='web')for(const before of pages){
    const data=window.localStorage.getItem(JOURNAL_PREFIX+before.day);
    if(JSON.stringify(parseJournal(before.day,data))!==JSON.stringify(before))throw Error('archive_changed');
  }
}

async function pickArchive(){
  const result=await Picker.getDocumentAsync({type:'application/json',multiple:false,copyToCacheDirectory:true,base64:false});
  const item=result.assets?.[0];
  if(!item||result.canceled)return;
  let input:Uint8Array;
  if(Platform.OS==='web'){
    try{
      if(!item.file)throw Error('archive_unreadable');
      if(item.file.size>ARCHIVE_BYTES)throw Error('archive_size');
      input=new Uint8Array(await item.file.arrayBuffer());
    }finally{if(item.uri.startsWith('blob:'))URL.revokeObjectURL(item.uri);}
  }else{
    const local=new File(item.uri);
    if(local.parentDirectory.uri!==new Directory(Paths.cache,'DocumentPicker').uri)throw Error('archive_unreadable');
    try{
      if(local.size>ARCHIVE_BYTES)throw Error('archive_size');
      input=await local.bytes();
    }finally{try{if(local.exists)local.delete();}catch{/* Only the picker cache copy. */}}
  }
  const raw=new TextDecoder('utf-8').decode(input);
  const encoded=new TextEncoder().encode(raw);
  if(encoded.byteLength!==input.length||encoded.some((v,i)=>v!==input[i]))throw Error('archive_encoding');
  return parseArchive(raw);
}

export async function readImport(current:()=>boolean){
  const archive=await pickArchive();
  if(!archive)return;
  const items:ImportDay[]=[];
  for(const entry of archive.pages){
    if(!current())return;
    items.push(await reviewDay(entry,await journal.read(entry.day),photos.read,journalPicture));
  }
  if(!current())return;
  await assertFresh(items.map(item=>item.before));
  return items;
}

export async function applyImport(items:readonly ImportDay[],current:()=>boolean,progress:(n:number)=>void){
  const chosen=items.filter(item=>item.choice!=='keep'&&!item.duplicate);
  await assertFresh(chosen.map(x=>x.before));
  let count=0;
  for(const item of chosen){
    const value=restoreValue(item);
    if(!current()||!value)throw Error('archive_changed');
    const done=await journal.change(item.before,value,current);
    if(!done)throw Error('archive_changed');
    progress(++count);
  }
}

const activeExports=new Set<string>();
const exclusiveCache=()=>new Directory(Paths.cache,'HolySicJournalTransfers');
// A force-close may bypass finally. Never touch externally saved copies.
export function cleanJournalExports(){
  if(Platform.OS==='web')return;
  try{
    const dir=exclusiveCache();
    if(!dir.exists)return;
    for(const f of dir.list())if(f instanceof File&&!activeExports.has(f.uri)&&
      /^\d{10,16}-HolySic-\d{4}-\d{2}-\d{2}\.journal\.(?:json|html)$/.test(f.name))f.delete();
  }catch{/* Managed caches may be unavailable. */}
}

// Never auto-share an archive. A file exists only after the listener examined
// the preview and pressed the final explicit button. Nothing enters the library.
export async function offerJournalFile(payload:string,day:string,kind:'html'|'json',approve:()=>Promise<()=>void>){
  if(!dateForDay(day)||byteSize(payload)>ARCHIVE_BYTES)throw Error('archive_size');
  const type=kind==='html'?'text/html':'application/json';
  const name='HolySic-'+day+'.journal.'+kind;
  if(Platform.OS==='web'){
    const publish=await approve();
    const url=URL.createObjectURL(new Blob([payload],{type}));
    const a=document.createElement('a');
    try{
      a.href=url;a.download=name;document.body.append(a);
      // No async gap after rereading journal, listening data and exclusions.
      publish();
      a.click();
    }finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    return;
  }
  if(!await Sharing.isAvailableAsync())throw Error('archive_share');
  const dir=exclusiveCache();
  dir.create({idempotent:true,intermediates:true});
  const file=new File(dir,Date.now()+'-'+name);
  file.create();
  activeExports.add(file.uri);
  try{
    file.write(payload);
    if(await file.text()!==payload)throw Error('archive_share');
    const publish=await approve();
    publish();
    await Sharing.shareAsync(file.uri,{mimeType:type,UTI:kind==='html'?'public.html':'public.json',dialogTitle:name});
  }finally{
    activeExports.delete(file.uri);
    try{if(file.exists)file.delete();}catch{/* Retry cleanup on next open. */}
  }
}
