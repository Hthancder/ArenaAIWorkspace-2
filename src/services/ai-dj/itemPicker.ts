import { aiDjSafeItemLabel } from './selectedSubject';
// A one-shot, in-process handoff: never retain a Track, Playlist, ID, URL, or member list.
export type AiDjPickedItem = Readonly<{kind:'track'|'playlist';title:string;artist?:string}>;
function label(value:unknown):string|undefined {
  if(typeof value!=='string'||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value) ||
    /(?:[a-z][a-z0-9+.-]*:\/\/|(?:^|\s)[~/\\]|[A-Za-z]:\\|[\w.-]+@[\w.-]+\.[a-z]{2,}|\b(?:www\.|sk-[a-z0-9]{12,}))/i.test(value))return;
  const text=value.replace(/\s+/g,' ').trim();return aiDjSafeItemLabel(text);
}
export function pickAiDjItem(kind:'track'|'playlist',name:unknown,artist?:unknown):AiDjPickedItem|undefined{
  const title=label(name);if(!title)return;
  const by=kind==='track'?label(artist):undefined;
  return Object.freeze({kind,title,...(by?{artist:by}:{})});
}
const listeners=new Set<(item:AiDjPickedItem)=>void>();
export function onAskAiDjItem(fn:(item:AiDjPickedItem)=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};}
const proofs=new WeakMap<AiDjPickedItem,()=>Promise<boolean>>();
export async function aiDjPickedItemCurrent(item:AiDjPickedItem):Promise<boolean>{
  try{return await proofs.get(item)?.()===true;}catch{return false;}
}
export function askAiDjItem(kind:'track'|'playlist',title:unknown,artist:unknown,verify:()=>Promise<boolean>){
  const item=pickAiDjItem(kind,title,artist);if(item){proofs.set(item,verify);listeners.forEach(fn=>fn(item));}
}
