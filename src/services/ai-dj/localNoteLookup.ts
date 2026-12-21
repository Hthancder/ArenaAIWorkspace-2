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
export const notePhraseKey=(s:string)=>s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu,' ').trim();
// An omitted accent is fine, two contrary tones are not. In particular
// “về” in a general question is not the subject “vẽ” (drawing).
export function containsNotePhrase(text:string,part:string){
  const words=notePhraseKey(text).split(' '),subject=notePhraseKey(part).split(' ');
  if(!subject[0]||words.length<subject.length)return false;
  return words.some((_,i)=>subject.every((q,j)=>{
    const word=words[i+j];
    if(!word||q===word)return q===word;
    const plain=foldNotePhrase(word);
    return (plain===word||plain===q)&&plain===foldNotePhrase(q);
  }));
}
export const noteLookupSchema:RuntimeSchema<LocalNoteLookup>={
 id:'dj-local-note-lookup',version:2,
 jsonSchema:{type:'object',additionalProperties:false,required:['continueTask'],properties:{
  view:{type:'string',enum:['overview','recent'],description:'Broad recall: overview=all topics, recent=newest. No filters.'},
  topic:{type:'string',enum:[...NOTE_TOPICS],description:'Optional subject filter.'},
  phrase:{type:'string',minLength:2,maxLength:64,description:'Exact subject from request. Not pronoun, command or guessed fact.'},
  page:{type:'integer',minimum:1,maximum:3,description:'Start 1/null. Then nextPage, filters null, same continueTask. Never guess.'},
  continueTask:{type:'boolean',description:'True only for another music task or explicit same-subject correction.'}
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
