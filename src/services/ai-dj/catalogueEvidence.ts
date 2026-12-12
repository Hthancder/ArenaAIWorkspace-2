// Only an actual completed search can mint this session-local receipt. This is not
// executable data, a transcript field, a catalogue cache or model input.
import type {Track} from '../../types/music';
import { compareRecordings } from '../playback/recordingComparison';
import { AI_DJ_CATALOG_SOURCES } from './catalogSearch';
export const editionKey=(t:Pick<Track,'source'|'id'>)=>JSON.stringify([t.source,t.id]);
export interface CatalogueEvidenceRow {key:string;title:string;artist:string;edition?:string}
export interface CatalogueEvidenceItem {row:CatalogueEvidenceRow;track:Track;querySlots?:readonly number[]}
export interface CatalogueComparison {
  rows: readonly [CatalogueEvidenceItem, CatalogueEvidenceItem];
  result: ReturnType<typeof compareRecordings>;
}
export interface CatalogueEvidence {
  authority:string;
  byStep:ReadonlyMap<number,readonly CatalogueEvidenceItem[]>;
  comparison?:CatalogueComparison;
  // Only includes shared-text searches. Step numbers reference validated, live receipts.
  phrases?:ReadonlyMap<number, readonly string[]>;
}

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
    const slots = Array.isArray(row.querySlots) && row.querySlots.length <= 3 &&
      row.querySlots.every((n:unknown) => n===1 || n===2 || n===3) ? row.querySlots as number[] : undefined;
    found.push({track,...(slots?{querySlots:slots}:{}),row:{key,title:row.title,artist:row.artist,...(label(track.album)?{edition:track.album.trim()}: {})}});
  }
  return found;
}
/** The comparison can only reference the exact catalogue rows already disclosed this turn. */
export function captureCatalogueComparison(value:unknown,byHandle:ReadonlyMap<string,Track>,
  batches:ReadonlyMap<number,readonly CatalogueEvidenceItem[]>):CatalogueComparison|undefined {
  if(!value || typeof value!=='object')return;
  const {status,left,right,relationship,leftSeconds,rightSeconds}=value as Record<string,unknown>;
  if(status!=='checked' || typeof left!=='string' || typeof right!=='string' || left===right)return;
  const items=[...batches.values()].flat();
  const first=items.find(item=>item.track===byHandle.get(left));
  const second=items.find(item=>item.track===byHandle.get(right));
  if(!first || !second || first.row.key===second.row.key)return;
  const result=compareRecordings(first.track,second.track);
  if(relationship!==result.relationship || leftSeconds!==result.leftSeconds || rightSeconds!==result.rightSeconds)return;
  return {rows:[first,second],result};
}

export function eligibleCatalogueResult(items:readonly CatalogueEvidenceItem[]|undefined,allowed:readonly string[],blocked:(t:Track)=>boolean):boolean{
  try{return !!items?.length&&items.every(({track})=>allowed.includes(track.source)&&!blocked(track));}
  catch{return false;}
}

/** Once invalidated, a call cannot be reconstructed from later source settings. */
export function retainCatalogueResults(ev:CatalogueEvidence|undefined,allowed:readonly string[],blocked:(t:Track)=>boolean):CatalogueEvidence|undefined{
  if(!ev)return;
  const byStep=new Map([...ev.byStep].filter(([step,rows])=>!rows.length && ev.phrases?.has(step) || eligibleCatalogueResult(rows,allowed,blocked)));
  const comparison=eligibleCatalogueResult(ev.comparison?.rows,allowed,blocked)?ev.comparison:undefined;
  if(byStep.size===ev.byStep.size && comparison===ev.comparison)return ev;
  return byStep.size || comparison ? {...ev,byStep,comparison} : undefined;
}

export interface SharedSearchGroup {
  key: string;
  phrase: string;
  partial: boolean;
  items: readonly CatalogueEvidenceItem[];
}

export function sharedSearchGroups(ev: CatalogueEvidence, incomplete: ReadonlySet<number>): SharedSearchGroup[] {
  const groups: SharedSearchGroup[] = [];
  for (const [step, phrases] of ev.phrases ?? []) {
    const batch = ev.byStep.get(step);
    if (!batch) continue;
    phrases.forEach((phrase, index) => {
      const items = batch.filter(item => item.querySlots?.includes(index + 1));
      groups.push({ key: step + '-' + index, phrase, items, partial: incomplete.has(step) });
    });
  }
  return groups;
}

/** Only replace a single, unambiguous occurrence. Never collapse several existing picks. */
export function chooseSharedRecording(current: readonly Track[], group: SharedSearchGroup, choice: Track): Track[] | undefined {
  if (!group.items.some(item => item.track === choice) || current.some(t => editionKey(t) === editionKey(choice))) return;
  const keys = new Set(group.items.map(item => item.row.key));
  const matching = current.filter(track => keys.has(editionKey(track)));
  if (matching.length > 1) return;
  if (matching.length === 1) return current.map(track => track === matching[0] ? choice : track);
  if (current.length < 40) return [...current, choice];
}
