// One local record per civil day. Saved and draft bodies share a single atomic write;
// no auto-recovery, library backup, provider, analytics or secondary text index.
import {civilDay, dateForDay, type ListeningCalendar} from './listeningCalendar';
import {photoList,type PhotoMap,type PhotoVault} from './journalAssets';
import type {KV} from '../storage/durable';

export const JOURNAL_PREFIX='@holysic/journal_v1:';
export const NOTE_LIMIT=2000;
export const MOODS={
  calm:['Bình yên','Calm'],bright:['Vui','Happy'],energy:['Đầy năng lượng','Energised'],
  wistful:['Bâng khuâng','Wistful'],blue:['Buồn','Sad'],focused:['Tập trung','Focused'],
} as const;
export type Mood=keyof typeof MOODS;
export type JournalBody={text:string;mood:Mood|null;photos?:readonly string[]};
type Entry=JournalBody & {version:number;updatedAt:number;photos:readonly string[]};
export type JournalPage={schema:1;day:string;version:number;saved:Entry|null;draft:(Entry&{base:number})|null};
export type JournalChange={type:'draft'|'save'|'restore';value:JournalBody;assets?:PhotoMap}|{type:'discard'}|{type:'delete'};
export type JournalIndex=Map<string,NonNullable<JournalPage['saved']>>;
export const hasContent=(v:JournalBody)=>!!(v.text.trim()||v.mood||v.photos?.length);
export const validMood=(m:unknown):m is Mood|null=>m===null||(typeof m==='string'&&Object.prototype.hasOwnProperty.call(MOODS,m));

const segmenter=typeof Intl!=='undefined'&&typeof Intl.Segmenter==='function'
  ?new Intl.Segmenter(undefined,{granularity:'grapheme'}):undefined;
/** Do not use RN maxLength here. It counts UTF-16 code units and can split a Vietnamese
 * accent or a family emoji. Older Hermes lacks Segmenter; keep common sequences together. */
export function noteText(text:string,split:Intl.Segmenter|null|undefined=segmenter) {
  let count=0,end=0;
  if(split){
    for(const {segment} of split.segment(text)){
      if(count===NOTE_LIMIT)break;
      count++;end+=segment.length;
    }
  }else{
    let last='',flags=0;
    for(const ch of text){
      const flag=/[\u{1f1e6}-\u{1f1ff}]/u.test(ch);
      const joined=last&&(last==='\u200d'||(last==='\r'&&ch==='\n')||
        /[\p{M}\u200d\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u.test(ch)||(flag&&flags%2===1));
      flags=flag?flags+1:0;
      if(!joined){if(count===NOTE_LIMIT)break;count++;}
      end+=ch.length;last=ch;
    }
  }
  return {text:text.slice(0,end),count};
}
export function parseJournal(day:string,raw:string|null):JournalPage {
  if(!dateForDay(day))throw Error('journal_day');
  if(raw===null)return {schema:1,day,version:0,saved:null,draft:null};
  const p:JournalPage=JSON.parse(raw);
  const entry=(v:Entry|null)=>v===null||(v&&Number.isSafeInteger(v.version)&&v.version>0&&v.version<=p.version&&
    Number.isFinite(v.updatedAt)&&v.updatedAt>0&&typeof v.text==='string'&&validMood(v.mood)&&
    photoList(day,v.photos));
  if(p?.schema!==1||p.day!==day||!Number.isSafeInteger(p.version)||p.version<1||
    !entry(p.saved)||!entry(p.draft)||(p.draft&&(!Number.isSafeInteger(p.draft.base)||p.draft.base<0)))throw Error('journal_unreadable');
  return p;
}

export class JournalConflict extends Error {
  constructor(readonly current:JournalPage){super('journal_conflict');}
}
/** Only rebase a single committed revision with no competing draft. More
 * revisions may contain a deletion followed by a restoration. Never silently
 * cross a deletion, restore, competing draft or overlapping field edit. */
function rebase(before:JournalPage,seen:JournalPage,intent:JournalChange){
  const prior=before.saved,latest=seen.saved;
  if(!prior||!latest||before.draft||seen.draft||seen.version!==before.version+1||
    latest.version!==seen.version||(intent.type!=='draft'&&intent.type!=='save'))throw new JournalConflict(seen);
  const merge=<T,>(was:T,now:T,mine:T)=>{
    const a=JSON.stringify(was),b=JSON.stringify(now),c=JSON.stringify(mine);
    if(c===a)return now;
    if(b!==a&&c!==b)throw new JournalConflict(seen);
    return mine;
  };
  const text=merge(prior.text,latest.text,intent.value.text);
  const mood=merge(prior.mood,latest.mood,intent.value.mood);
  const photos=merge(prior.photos,latest.photos,intent.value.photos??[]);
  return {...intent,value:{text,mood,photos}};
}
type Exclusive=<T>(key:string,run:()=>Promise<T>)=>Promise<T>;
/** Sync all callers, including the 750ms timer and going to background, before reading.
 * Web also wraps read-compare-write-read in an exclusive Web Lock across tabs. */
export function createJournal(kv:Pick<KV,'getItem'|'setItem'>,exclusive:Exclusive=(_,run)=>run(),now=Date.now,vault?:PhotoVault) {
  let previous=Promise.resolve();
  const read=async(day:string)=>parseJournal(day,await kv.getItem(JOURNAL_PREFIX+day));
  function change(before:JournalPage,requested:JournalChange,current=()=>true) {
    const day=before.day,key=JOURNAL_PREFIX+day;
    const turn=previous.then(()=>exclusive(key,async()=>{
      const seen=await read(day);
      if(!current())return;
      const intent=seen.version===before.version&&JSON.stringify(seen)===JSON.stringify(before)
        ?requested:rebase(before,seen,requested);
      const version=seen.version+1,updatedAt=now();
      const next={...seen,version};
      if(intent.type==='delete'){
        // Leave a revision only. An old tab that opened a blank day cannot recreate erased text.
        next.saved=null;next.draft=null;
      }else if(intent.type==='discard')next.draft=null;
      else{
        const v=intent.value;
        if(day>civilDay(new Date(updatedAt))||!validMood(v.mood)||noteText(v.text).text!==v.text)throw Error('journal_invalid');
        const photos=[...(v.photos??[])];
        if(!photoList(day,photos)||(!vault&&photos.length))throw Error('journal_photos');
        const entry={text:v.text,mood:v.mood,photos,version,updatedAt};
        if(intent.type==='draft'){
          const unchanged=(seen.saved?.text??'')===v.text&&(seen.saved?.mood??null)===v.mood&&
            JSON.stringify(seen.saved?.photos??[])===JSON.stringify(photos);
          next.draft=unchanged||(!seen.saved&&!hasContent(v))?null:{...entry,base:seen.saved?.version??0};
          if(!next.draft&&!seen.draft)return seen;
        }else{
          if(!hasContent(v))throw Error('journal_empty');
          next.saved=entry;
          // A restored entry must not discard or silently rebase a separate draft.
          if(intent.type!=='restore')next.draft=null;
        }
      }
      const data=JSON.stringify(next);
      const refs=(page:JournalPage)=>JSON.stringify([page.saved?.photos??[],page.draft?.photos??[]]);
      const touched=refs(seen)!==refs(next);
      try{
        if(!current())return;
        if(touched)await vault?.stage(seen,next,'assets' in intent?intent.assets:undefined);
        if(!current())return;
        await kv.setItem(key,data);
        if(await kv.getItem(key)!==data)throw new JournalConflict(await read(day));
        return next;
      }finally{
        // A write may have committed just before an exception or process death.
        // Read the durable links again, not the intent, before any deletion.
        if(touched&&vault)try{await vault.collect(await read(day));}catch{/* Retry on next journal open. */}
      }
    }));
    previous=turn.then(()=>{},()=>{});
    return turn;
  }
  function collect(day:string){
    const turn=previous.then(()=>exclusive(JOURNAL_PREFIX+day,async()=>{
      if(vault)await vault.collect(await read(day));
    }));
    previous=turn.then(()=>{},()=>{});
    return turn;
  }
  return {read,change,collect};
}

/** Last edit wins locally, but never clobbers another editor's revision. A write already
 * inside setItem must be accounted for before the next operation computes its base. */
export function journalWriter(store:ReturnType<typeof createJournal>,initial:JournalPage) {
  let page=initial,serial=Promise.resolve(),sequence=0;
  return {
    invalidate:()=>{sequence++;},
    compare:(fresh:JournalPage)=>{sequence++;page=fresh;},
    put:(intent:JournalChange)=>{
      const mine=++sequence;
      const turn=serial.then(async()=>{
        if(mine!==sequence)return;
        const next=await store.change(page,intent,()=>mine===sequence);
        if(next)page=next;
        return mine===sequence?next:undefined;
      });
      serial=turn.then(()=>{},()=>{});
      return turn;
    },
  };
}

const fold=(s:string)=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d').trim();
export function searchJournal(query:string,c:ListeningCalendar|undefined,notes:JournalIndex){
  const q=fold(query);
  if(!q)return [];
  const matches=(s:string)=>fold(s).includes(q);
  const results=new Set<string>();
  for(const day of new Set([...(c?.plays.keys()??[]),...notes.keys()])){
    const note=notes.get(day);
    if(day.includes(q)||day.split('-').reverse().join('/').includes(q)||
      (note&&(matches(note.text)||(note.mood&&MOODS[note.mood].some(matches))))||
      c?.plays.get(day)?.some(e=>matches(e.track.title)||matches(e.track.artist)))results.add(day);
  }
  return [...results].sort().reverse();
}
