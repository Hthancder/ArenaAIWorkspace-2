// Only an actual completed search can mint this session-local receipt. This is not
// executable data, a transcript field, a catalogue cache or model input.
import type {Track} from '../../types/music';
import { AI_DJ_CATALOG_SOURCES } from './catalogSearch';
export const editionKey=(t:Pick<Track,'source'|'id'>)=>JSON.stringify([t.source,t.id]);
export interface CatalogueEvidenceRow {key:string;title:string;artist:string;edition?:string}
export interface CatalogueEvidenceItem {row:CatalogueEvidenceRow;track:Track}
export interface CatalogueEvidence {authority:string;byStep:ReadonlyMap<number,readonly CatalogueEvidenceItem[]>}

const label=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=180&&
  !/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:^|[\s(])(?:[a-z]:[\\/]|~?\/|\\\\)|[\u0000-\u001f])/i.test(v);

/** Bind handles actually returned in THIS result in order, not every candidate encountered in the run. */
export function captureCatalogueResult(value:unknown,byHandle:ReadonlyMap<string,Track>):readonly CatalogueEvidenceItem[]|undefined{
  if(!value||typeof value!=='object')return;
  const {status,tracks}=value as {status?:unknown;tracks?:unknown};
  if((status!=='ok'&&status!=='partial')||!Array.isArray(tracks)||!tracks.length||tracks.length>24)return;
  const found:CatalogueEvidenceItem[]=[],keys=new Set<string>();
  for(const row of tracks){
    if(!row||typeof row!=='object'||typeof row.id!=='string'||!/^t[1-9]\d{0,2}$/.test(row.id)||!label(row.title)||!label(row.artist))return;
    const track=byHandle.get(row.id);
    if(!track||!AI_DJ_CATALOG_SOURCES.some(s=>s===track.source)||row.title!==track.title.trim().slice(0,120)||
      row.artist!==(track.artists?.[0]||track.artist).trim().slice(0,120))return;
    const key=editionKey(track);if(keys.has(key))return;keys.add(key);
    // Only sanitized visible metadata; no art/URLs and no fetch when opening a row.
    found.push({track,row:{key,title:row.title,artist:row.artist,...(label(track.album)?{edition:track.album.trim()}: {})}});
  }
  return found;
}
export function eligibleCatalogueResult(items:readonly CatalogueEvidenceItem[]|undefined,allowed:readonly string[],blocked:(t:Track)=>boolean):boolean{
  try{return !!items?.length&&items.every(({track})=>allowed.includes(track.source)&&!blocked(track));}
  catch{return false;}
}

/** Once invalidated, a call cannot be reconstructed from later source settings. */
export function retainCatalogueResults(ev:CatalogueEvidence|undefined,allowed:readonly string[],blocked:(t:Track)=>boolean):CatalogueEvidence|undefined{
  if(!ev)return;
  const byStep=new Map([...ev.byStep].filter(([,rows])=>eligibleCatalogueResult(rows,allowed,blocked)));
  return byStep.size===ev.byStep.size?ev:byStep.size?{...ev,byStep}:undefined;
}
