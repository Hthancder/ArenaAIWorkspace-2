import AsyncStorage from '@react-native-async-storage/async-storage';
import { lyricsLock } from './lyricsLock';
export interface LyricsDraftStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
export const MAX_DRAFT_CHARS = 500_000;
const keyFor = (id: string) => '@holysic/lyrics_draft_v1/' + encodeURIComponent(id);
const prefix='{"format":"holysic-lyrics-draft-v2",';
export interface DraftSnapshot {text:string;base?:string}
export function createLyricsDraftStore(storage: LyricsDraftStorage) {
  const loadSnapshot = async (id: string):Promise<DraftSnapshot|null> => {
    const raw = await storage.getItem(keyFor(id));
    if(raw===null)return null;
    let snapshot:DraftSnapshot={text:raw};
    if(raw.startsWith(prefix)){
      const data=JSON.parse(raw);
      if(typeof data.text!=='string'||(data.base!==undefined&&typeof data.base!=='string'))throw Error('lyrics_unreadable');
      snapshot={text:data.text,base:data.base};
    }
    if(snapshot.text.length>MAX_DRAFT_CHARS)throw Error('lyrics_too_large');
    return snapshot;
  };
  const mutate = (id:string, next:string|null, expected?:string|null, base?:string,expectedBase?:string|null) => lyricsLock(keyFor(id), async()=>{
    if (next !== null && next.length > MAX_DRAFT_CHARS) throw Error('lyrics_too_large');
    const old = await loadSnapshot(id),previous=old?.text??null;
    if(expectedBase!==undefined&&(old?.base??null)!==expectedBase)throw Error('lyrics_draft_conflict');
    if (expected !== undefined && expected !== previous) throw Error('lyrics_draft_conflict');
    if (previous === next && (next===null||base===old?.base)) return;
    if (next === null) await storage.removeItem(keyFor(id));
    else await storage.setItem(keyFor(id), JSON.stringify({format:'holysic-lyrics-draft-v2',text:next,base}));
  });
  return { loadSnapshot,load:async(id:string)=>(await loadSnapshot(id))?.text??null,
    save:(id:string,text:string,expected?:string|null,base?:string,expectedBase?:string|null)=>mutate(id,text,expected,base,expectedBase),
    clear:(id:string,expected?:string|null,expectedBase?:string|null)=>mutate(id,null,expected,undefined,expectedBase) };
}
const drafts = createLyricsDraftStore(AsyncStorage);
export const loadLyricsDraftSnapshot = drafts.loadSnapshot;
export const loadLyricsDraft = drafts.load;
export const saveLyricsDraft = drafts.save;
export const clearLyricsDraft = drafts.clear;
