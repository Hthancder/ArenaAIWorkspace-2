// The provider chooses a topic/phrase from this request. Only the device ever sees the matches.
import type { RuntimeSchema } from '../ai/contracts/types';
import { isPlainRecord } from '../ai/contracts/validation';
import type { AiDjMemoryNote } from './memoryNotes';
export const NOTE_TOPICS = ['listening_preference','listening_context','interaction_style','accessibility_preference','personal_preference'] as const;
export type NoteTopic = typeof NOTE_TOPICS[number];
export const validNoteTopic = (v:unknown):v is NoteTopic => NOTE_TOPICS.some(t=>t===v);
export interface LocalNoteLookup { readonly topic?:NoteTopic; readonly phrase?:string; readonly continueTask:boolean; }
const fold=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const contains=(text:string,part:string)=>(' '+fold(text)+' ').includes(' '+fold(part)+' ');
export const noteLookupSchema:RuntimeSchema<LocalNoteLookup>={
 id:'dj-local-note-lookup',version:1,
 jsonSchema:{type:'object',additionalProperties:false,required:['continueTask'],properties:{
  topic:{type:'string',enum:[...NOTE_TOPICS],description:'Topic the listener asks to recall. Use personal_preference for any everyday non-musical preference and interaction_style for how the listener likes to be addressed or receive replies.'},
  phrase:{type:'string',minLength:2,maxLength:64,description:'Optional specific phrase copied from this request, e.g. the artist name or listening situation. Do not guess a private fact. When supplied it must match the note, not just the topic.'},
  continueTask:{type:'boolean',description:'False for a standalone recall question, true for a separate music task in the same turn.'}
 }},
 parse(v){
  if(!isPlainRecord(v)||Object.keys(v).some(k=>!['topic','phrase','continueTask'].includes(k))||typeof v.continueTask!=='boolean'||
   (v.topic!==undefined&&!validNoteTopic(v.topic))||
   (v.phrase!==undefined&&(typeof v.phrase!=='string'||v.phrase.length>64||fold(v.phrase).length<2||/[\u0000-\u001f\u007f]/u.test(v.phrase)))||
   (!v.phrase&&!v.topic)) return {ok:false,issues:[{path:'$',code:'invalid_value',message:'Provide a valid local note topic or current phrase'}]};
  return {ok:true,value:{...(validNoteTopic(v.topic)?{topic:v.topic}:{}),...(typeof v.phrase==='string'?{phrase:v.phrase}:{}),continueTask:v.continueTask}};
 }
};
export const groundedLookup=(message:string,args:LocalNoteLookup)=>!args.phrase||contains(message,args.phrase);
export function relevantLocalNotes(rows:readonly AiDjMemoryNote[],q:LocalNoteLookup, now=Date.now()):readonly AiDjMemoryNote[] {
 return rows.filter(n=>(n.expiresAt===undefined||n.expiresAt>now)&&(!q.phrase||contains(n.text,q.phrase))&&
   (!q.topic||n.topic===q.topic||(!n.topic&&!!q.phrase))).slice(0,3);
}
