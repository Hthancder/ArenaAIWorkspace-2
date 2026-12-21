import type {KV} from '../storage/durable';
import type {JournalPage} from './journal';
import {dateForDay} from './listeningCalendar';

// Never use a path, URL, EXIF field, picker name or backup ID for a storage key.
// Day-local keys make it possible to collect garbage under exactly one day lock.
export type JournalPhoto={jpeg:string;thumb:string};
export type PhotoMap=ReadonlyMap<string,JournalPhoto>;
export const PICTURES='@holysic/journal_image_v1:';
export const PHOTO_LIMIT=4;
const PENDING='@holysic/journal_image_pending_v1:';
const CHUNK=384*1024;
const MAX_CHUNKS=11; // 3 MiB JPEG in base64
export function photoKey(day:string){
  return day+'~'+Date.now().toString(36)+'~'+Math.random().toString(36).slice(2).padEnd(10,'0');
}
export const belongsTo=(day:string,id:string)=>typeof id==='string'&&id.slice(0,10)===day&&/^~[0-9a-z]{1,14}~[0-9a-z]{8,20}$/.test(id.slice(10));
export const photoList=(day:string,keys:unknown):keys is string[]=>Array.isArray(keys)&&keys.length<=PHOTO_LIMIT&&
  new Set(keys).size===keys.length&&keys.every(key=>belongsTo(day,key));
const live=(page:JournalPage)=>new Set([...(page.saved?.photos??[]),...(page.draft?.photos??[])]);
const owner=(key:string)=>key.slice(PICTURES.length).split(':')[0];
export interface PictureKV extends KV {getAllKeys():Promise<readonly string[]>}
export function photoVault(kv:PictureKV) {
  function path(id:string){
    if(!dateForDay(id.slice(0,10))||!belongsTo(id.slice(0,10),id))throw Error('photo_key');
    return PICTURES+id;
  }
  async function read(id:string,small=false){
    const name=path(id),raw=await kv.getItem(name);
    if(!raw)throw Error('photo_missing');
    const {count,size,thumb}=JSON.parse(raw);
    if(!Number.isInteger(count)||count<1||count>MAX_CHUNKS||!Number.isInteger(size)||
      typeof thumb!=='string'||thumb.length>256*1024||!thumb.startsWith('/9j/'))throw Error('photo_manifest');
    if(small)return thumb as string;
    let jpeg='';
    for(let i=0;i<count;i++){
      const part=await kv.getItem(name+':'+i);
      if(!part||part.length>CHUNK)throw Error('photo_part');
      jpeg+=part;
    }
    if(jpeg.length!==size||!jpeg.startsWith('/9j/'))throw Error('photo_size');
    return jpeg;
  }
  async function stage(before:JournalPage,after:JournalPage,assets?:PhotoMap){
    // A tiny write-ahead marker limits cold-start recovery to interrupted
    // transactions. Never scan the bodies of every diary entry at launch.
    await kv.setItem(PENDING+before.day,'1');
    const original=live(before);
    for(const key of live(after)){
      // Already-owned but damaged photos must not block saving edits to the text.
      if(original.has(key))continue;
      const data=assets?.get(key);
      if(!data||!data.jpeg||data.jpeg.length>4*1024*1024||!belongsTo(before.day,key))throw Error('photo_unverified');
      const name=path(key);
      const count=Math.ceil(data.jpeg.length/CHUNK);
      const existing=await kv.getItem(name);
      if(!existing){
        for(let i=0;i<count;i++)await kv.setItem(name+':'+i,data.jpeg.slice(i*CHUNK,(i+1)*CHUNK));
        await kv.setItem(name,JSON.stringify({thumb:data.thumb,count,size:data.jpeg.length}));
      }
      if(await read(key)!==data.jpeg||await read(key,true)!==data.thumb)throw Error('photo_incomplete');
    }
  }
  // Runs only with the corresponding day lock held and a fresh, readable page.
  // If the page became unreadable, never guess which objects can be removed.
  async function collect(page:JournalPage) {
    const linked=live(page);
    for(const key of await kv.getAllKeys()){
      if(!key.startsWith(PICTURES+page.day+'~'))continue;
      const id=owner(key);
      if(belongsTo(page.day,id)&&!linked.has(id))await kv.removeItem(key);
    }
    await kv.removeItem(PENDING+page.day);
  }
  async function pendingDays(){
    return (await kv.getAllKeys()).filter(k=>k.startsWith(PENDING))
      .map(k=>k.slice(PENDING.length)).filter(day=>!!dateForDay(day));
  }
  return {read,stage,collect,pendingDays};
}
export type PhotoVault=ReturnType<typeof photoVault>;
