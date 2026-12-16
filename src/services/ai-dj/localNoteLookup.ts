// Retrieval is proposed by the model, not inferred from phrases in one language.
// This schema grants no access: the foreground host controls the projection.
import type { RuntimeSchema } from '../ai/contracts/types';
import { isPlainRecord } from '../ai/contracts/validation';
import type { AiDjMemoryNote } from './memoryNotes';
export const NOTE_TOPICS = ['listening_preference','listening_context','interaction_style','accessibility_preference','personal_preference'] as const;
export type NoteTopic = typeof NOTE_TOPICS[number];
export const validNoteTopic = (v:unknown):v is NoteTopic => NOTE_TOPICS.some(t=>t===v);
export interface LocalNoteLookup {
  readonly topic?:NoteTopic;
  readonly phrase?:string;
  readonly view?:'overview'|'recent';
  readonly page?:1|2|3;
  readonly continueTask:boolean;
}
export const foldNotePhrase=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const containsNotePhrase=(text:string,part:string)=>(' '+foldNotePhrase(text)+' ').includes(' '+foldNotePhrase(part)+' ');
export const noteLookupSchema:RuntimeSchema<LocalNoteLookup>={
 id:'dj-local-note-lookup',version:2,
 jsonSchema:{type:'object',additionalProperties:false,required:['continueTask'],properties:{
  view:{type:'string',enum:['overview','recent'],description:'Only for broad recall: overview across topics, recent for newest notes. No filters then.'},
  topic:{type:'string',enum:[...NOTE_TOPICS],description:'Optional filter for a specific subject.'},
  phrase:{type:'string',minLength:2,maxLength:64,description:'Short literal subject from this message, not a guessed fact.'},
  page:{type:'integer',minimum:1,maximum:3,description:'Start at 1. Follow nextPage with unchanged filters only as needed.'},
  continueTask:{type:'boolean',description:'True only for a separate music task too.'}
 }},
 parse(v){
  if(!isPlainRecord(v)||Object.keys(v).some(k=>!['view','topic','phrase','page','continueTask'].includes(k))||typeof v.continueTask!=='boolean'||
   (v.view!==undefined&&v.view!=='overview'&&v.view!=='recent')||
   (v.page!==undefined&&v.page!==1&&v.page!==2&&v.page!==3)||
   (v.topic!==undefined&&!validNoteTopic(v.topic))||
   (v.phrase!==undefined&&(typeof v.phrase!=='string'||v.phrase.length>64||foldNotePhrase(v.phrase).length<2||/[\u0000-\u001f\u007f]/u.test(v.phrase)))||
   (!!v.view===!!(v.topic||v.phrase)))return {ok:false,issues:[{path:'$',code:'invalid_value',message:'Use either a broad view or a specific topic / current phrase'}]};
  return {ok:true,value:{...(v.view?{view:v.view}:{}),...(v.page?{page:v.page}:{}),
    ...(validNoteTopic(v.topic)?{topic:v.topic}:{}),...(typeof v.phrase==='string'?{phrase:v.phrase}:{}),continueTask:v.continueTask}};
 }
};
export const groundedLookup=(message:string,args:LocalNoteLookup)=>!args.phrase||containsNotePhrase(message,args.phrase);
export function relevantLocalNotes(rows:readonly AiDjMemoryNote[],q:LocalNoteLookup, now=Date.now(),limit=3):readonly AiDjMemoryNote[] {
 return rows.filter(n=>(n.expiresAt===undefined||n.expiresAt>now)&&(!q.phrase||containsNotePhrase(n.text,q.phrase))&&
   (!q.topic||n.topic===q.topic||(!n.topic&&!!q.phrase))).slice(0,limit);
}
