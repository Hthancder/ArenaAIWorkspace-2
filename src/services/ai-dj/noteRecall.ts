// One foreground Chat run. Rank only *after* partitioning: a private, imported,
// expired or differently released note cannot affect even a page boundary.
import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {foldNotePhrase, relevantLocalNotes, type LocalNoteLookup} from './localNoteLookup';
import {AI_DJ_MEMORY_BLOCK_MAX_CHARS, AI_DJ_MEMORY_MAX_NOTE_LENGTH, AI_DJ_MEMORY_MAX_NOTES,
  currentDjNote, memoryBlockHeader, noteTerms, noteTermOverlap, type AiDjMemoryNote} from './memoryNotes';

const PAGE_SIZE=2;
export const RECALL_CALLS=3;
export type NoteReadScope={manual:boolean;requested:boolean};
export type NoteLookupResult=
  | {status:'handled_on_device'|'empty'|'miss'|'covered'|'limited'}
  | {status:'matched'|'nearby';requestedPreferences?:string[];savedTasteNotes?:string[];nextPage?:2|3;limited?:true};
export const noteResultSchema:RuntimeSchema<NoteLookupResult>={
  id:'dj-note-window',version:1,
  parse(v){
    const fail={ok:false as const,issues:[{path:'$',code:'invalid_value' as const,message:'Invalid note window'}]};
    if(!isPlainRecord(v))return fail;
    const status=v.status;
    if(status==='handled_on_device'||status==='empty'||status==='miss'||status==='covered'||status==='limited')
      return Object.keys(v).length===1?{ok:true,value:{status}}:fail;
    if(status!=='matched'&&status!=='nearby'||Object.keys(v).some(k=>
      !['status','requestedPreferences','savedTasteNotes','nextPage','limited'].includes(k)))return fail;
    const {nextPage,limited,requestedPreferences,savedTasteNotes}=v;
    const valid=(a:unknown):a is string[]=>Array.isArray(a)&&a.length>0&&a.length<=PAGE_SIZE&&
      a.every(s=>typeof s==='string'&&s.trim()&&s.length<=AI_DJ_MEMORY_MAX_NOTE_LENGTH&&!/[\u0000-\u001f\u007f]/u.test(s));
    if((nextPage!==undefined&&nextPage!==2&&nextPage!==3)||(limited!==undefined&&(limited!==true||nextPage))||
       (requestedPreferences!==undefined&&!valid(requestedPreferences))||
       (savedTasteNotes!==undefined&&!valid(savedTasteNotes)))return fail;
    const text=[...(requestedPreferences??[]),...(savedTasteNotes??[])];
    if(!text.length||text.length>PAGE_SIZE||new Set(text).size!==text.length)return fail;
    return {ok:true,value:{status,...(requestedPreferences?{requestedPreferences}:{}),
      ...(savedTasteNotes?{savedTasteNotes}:{}),...(nextPage?{nextPage}:{}),...(limited?{limited:true as const}:{})}};
  },
};

const priority=(n:AiDjMemoryNote)=>Math.max(n.updatedAt??0,n.confirmedAt??0,n.createdAt);
export function rankNoteLookup(rows:readonly AiDjMemoryNote[],q:LocalNoteLookup,now=Date.now()){
  const current=rows.filter(row=>currentDjNote(row,now)).sort((a,b)=>priority(b)-priority(a));
  if(q.view==='overview'){
    // Give a small cross-section rather than several adjacent variations of one taste.
    const first=new Set<AiDjMemoryNote['topic']>(),heads:AiDjMemoryNote[]=[],tail:AiDjMemoryNote[]=[];
    for(const row of current){
      (first.has(row.topic)?tail:heads).push(row);
      first.add(row.topic);
    }
    return {matches:[...heads,...tail],nearby:false};
  }
  const exact=relevantLocalNotes(current,q,now,AI_DJ_MEMORY_MAX_NOTES);
  if(exact.length||!q.phrase)return {matches:exact,nearby:false};

  // Labels are optional and can be wrong. Try the same literal subject across
  // labels first, then meaningful terms from that subject. Never fill a miss
  // with an arbitrary recent fact or run a language-specific intent classifier.
  const literal=relevantLocalNotes(current,{...q,topic:undefined},now,AI_DJ_MEMORY_MAX_NOTES);
  if(literal.length)return {matches:literal,nearby:true};
  const terms=noteTerms(q.phrase);
  const ranked=current.map(row=>({row,overlap:noteTermOverlap(row.text,terms)}))
    .filter(item=>item.overlap>0).sort((a,b)=>b.overlap-a.overlap||
      Number(b.row.topic===q.topic)-Number(a.row.topic===q.topic));
  return {matches:ranked.map(item=>item.row),nearby:true};
}

export const noteQueryKey=(q:LocalNoteLookup)=>JSON.stringify([q.view,q.topic,foldNotePhrase(q.phrase??''),q.continueTask]);

/** A cursor belongs to this one scope and exact filter. The caller must recheck
 * every selected revision against the primary before handing off or rendering. */
export function createNoteRecall(rows:readonly AiDjMemoryNote[],language:'vi'|'en',requestedFor?:string){
  let next:{key:string;page:number}|undefined;
  let calls=0;
  return (q:LocalNoteLookup,scope:NoteReadScope,disclosed:readonly AiDjMemoryNote[],now=Date.now()):
    {result:NoteLookupResult;selected:readonly AiDjMemoryNote[]}|undefined=>{
    const key=JSON.stringify([noteQueryKey(q),scope.manual,scope.requested]),page=q.page??1;
    if(++calls>RECALL_CALLS||page!==1&&(next?.key!==key||next.page!==page))return;
    next=undefined;
    const stop=(status:'handled_on_device'|'empty'|'miss'|'covered'|'limited')=>({result:{status},selected:[]});
    if(!scope.manual&&!(scope.requested&&requestedFor))return stop('handled_on_device');
    const allowed=rows.filter(n=>currentDjNote(n,now)&&n.origin!=='imported'&&n.origin!=='automatic'&&
      (n.autoLocalOnly?scope.requested&&!!requestedFor&&n.requestedFor===requestedFor:
        scope.manual&&n.origin!=='requested'&&!n.id.startsWith('nauto-')));
    if(!allowed.length)return stop('empty');
    const {matches,nearby}=rankNoteLookup(allowed,q,now);
    if(!matches.length)return stop('miss');

    // The two grants each keep their original five-note / 900-character ceiling,
    // including the initial prompt, all pages and any alternate filter.
    const used=new Set(disclosed.map(n=>n.id));
    const fresh=matches.filter(n=>!used.has(n.id));
    if(!fresh.length)return stop('covered');
    const counts=[0,0],chars=[0,0];
    const charge=(n:AiDjMemoryNote)=>{
      const i=n.autoLocalOnly?1:0;
      const cost=n.text.length+3;
      if(counts[i]>=5||chars[i]+cost+memoryBlockHeader(language).length>AI_DJ_MEMORY_BLOCK_MAX_CHARS)return false;
      ++counts[i];chars[i]+=cost;return true;
    };
    disclosed.forEach(charge);
    const available=fresh.filter(charge);
    if(!available.length)return stop('limited');
    const selected=available.slice(0,PAGE_SIZE);
    const savedTasteNotes=selected.filter(n=>!n.autoLocalOnly).map(n=>n.text);
    const requestedPreferences=selected.filter(n=>n.autoLocalOnly).map(n=>n.text);
    const nextPage=available.length>PAGE_SIZE&&calls<RECALL_CALLS&&page<3?(page===1?2:3):undefined;
    if(nextPage)next={key,page:nextPage};
    return {selected,result:{status:nearby?'nearby':'matched',
      ...(savedTasteNotes.length?{savedTasteNotes}:{}),...(requestedPreferences.length?{requestedPreferences}:{}),
      ...(nextPage?{nextPage}:fresh.length>selected.length?{limited:true as const}:{})}};
  };
}
