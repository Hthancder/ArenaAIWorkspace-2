import {NOTE_TOPICS,validNoteTopic,type NoteTopic} from './localNoteLookup';
// Semantic choice comes from the model's registered tool, NOT the listener's vocabulary.
// The device owns evidence, authority and the write. Never put note IDs, existing notes,
// a review/skip decision, or a device storage result into a subsequent provider result.
export interface DjMemoryDecision {
  readonly action:'offer'|'save_requested'|'remember_stated';
  readonly subject?:'listener';
  readonly horizon?:'durable';
  readonly category?:NoteTopic;
  /** A literal previously shared explicit preference, never a storage key. */
  readonly replaces?:string;
  readonly quote:string;
  readonly requestEvidence?:string;
  readonly continueTask:boolean;
}
export const DJ_MEMORY_ACTION_SCHEMA=Object.freeze({
  type:'object',additionalProperties:false,required:['action','quote','continueTask'],properties:{
    action:{type:'string',enum:['offer','save_requested','remember_stated'],description:'remember_stated: retain a listener-authored, durable, non-sensitive preference including everyday preferences, aesthetics, habits or reply style even without a command. offer: potential durable preference better reviewed by the listener. save_requested: listener explicitly instructs this DJ, now, to remember that durable fact. Never for temporary, hypothetical, third-party, ambiguous or sensitive information, examples, or refusals.'},
    subject:{type:'string',enum:['listener'],description:'Required for remember_stated. Only the current listener, not another person, lyrics or a quoted character.'},
    horizon:{type:'string',enum:['durable'],description:'Required for remember_stated. A passing mood, this session only, a deadline or unretained event is not durable.'},
    category:{type:'string',enum:[...NOTE_TOPICS],description:'Required for remember_stated; optional for save_requested. personal_preference covers any benign personal detail, e.g. colours, hobbies, interests. interaction_style covers feedback about how to respond. Never sensitive identity, health or secrets.'},
    quote:{type:'string',minLength:1,maxLength:160,description:'One exact complete sentence/statement from this listener in the current user message, not a paraphrase, inferred profile, third-party quote or history.'},
    replaces:{type:'string',minLength:1,maxLength:160,description:'Only on standalone save_requested when explicitly correcting a prior preference: quote exactly one old entry from requestedPreferences. Never infer a replacement from mere similarity.'},
    requestEvidence:{type:'string',minLength:1,maxLength:160,description:'Required only for save_requested: the exact complete current listener statement explicitly authorizing retention. Must be independent text, not a repeat of the fact. For a single explicit instruction split the directive and fact into non-overlapping literal spans accounting for the complete sentence; for separate sentences give the complete directive and fact. For an explicit instruction containing a quoted fact, give just the directive and the unquoted fact. If unsure use offer or no tool.'},
    continueTask:{type:'boolean',description:'True if there is another question or music task to continue in this turn; do not interrupt it to solicit a memory decision.'},
  },
});
export function boundedNoteText(v:unknown):v is string{
  return typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=160&&!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(v);
}
export function readMemoryDecision(v:unknown):DjMemoryDecision|undefined{
  if(!v||typeof v!=='object'||Array.isArray(v))return;
  const o=v as Record<string,unknown>;
  if(Object.keys(o).some(k=>!['action','quote','requestEvidence','continueTask','subject','horizon','category','replaces'].includes(k))||
     !boundedNoteText(o.quote)||typeof o.continueTask!=='boolean')return;
  if(o.action==='save_requested' && boundedNoteText(o.requestEvidence)){
    if((o.subject!==undefined&&o.subject!=='listener')||(o.horizon!==undefined&&o.horizon!=='durable')||
       (o.category!==undefined&&!validNoteTopic(o.category))||
       (o.replaces!==undefined&&(!boundedNoteText(o.replaces)||o.continueTask)))return;
    return {action:o.action,quote:o.quote,requestEvidence:o.requestEvidence,continueTask:o.continueTask,
      ...(validNoteTopic(o.category)?{category:o.category}:{}),...(boundedNoteText(o.replaces)?{replaces:o.replaces}:{})};
  }
  if(o.replaces!==undefined)return;
  if(o.action==='remember_stated'){
    const category=o.category;
    if(o.subject!=='listener'||o.horizon!=='durable'||o.requestEvidence!==undefined ||
      !validNoteTopic(category))return;
    return {action:o.action,quote:o.quote,continueTask:o.continueTask,subject:o.subject,horizon:o.horizon,category};
  }
  if(o.subject!==undefined||o.horizon!==undefined||o.category!==undefined)return;
  if(o.action==='offer'&&o.requestEvidence===undefined)return {action:o.action,quote:o.quote,continueTask:o.continueTask};
}
function framedAsQuotation(s:string):boolean {
  // Plain apostrophes in I'm/don't are not quote delimiters; a whole quoted
  // remark or a quotation embedded in a sample is not ambient listener evidence.
  return /[`“”«»「」『』"]/u.test(s) || /‘[^’]+’/u.test(s) || /(?:^|[\s(:;,])'[^'\n]+'(?=$|[\s.,:;!?)])/u.test(s);
}
/**
 * Safety veto only: an explicit, addressed instruction not to retain this turn.
 * No positive phrase can mint a memory action. Never inspect history, other
 * people’s quotes, or persistent preferences; this decision expires with the turn.
 */
export function declinesMemoryForTurn(message:string):boolean {
  const plain=message.slice(0,4000)
    .replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`|“[^”]*”|‘[^’]*’|"[^"\n]*"|«[^»]*»|「[^」]*」|『[^』]*』|(?:^|[\s(:;,])'[^'\n]+'(?=$|[\s.,:;!?)])/gu,' ')
    .normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').replace(/[’‘]/g,"'");
  // A refusal about saving a playlist, queue or file is not a memory refusal.
  const bare=String.raw`(?=\s*(?:(?:nhe|nha|nha ban|please)\s*)?(?:$|[.!?;,:\n]))`;
  const vi=String.raw`(?:dung(?:\s+co)?|khong\s+(?:duoc|can))\s+(?:tu\s+)?(?:(?:ghi\s+nho|luu\s+vao\s+bo\s+nho)\b|(?:luu(?:\s+lai)?|nho)\b(?:${bare}|\s+(?:vao\s+bo\s+nho|(?:ghi\s+chu|so\s+thich|thong\s+tin|bo\s+nho)\b|(?:dieu|viec|chuyen|cau|tin\s+nhan|noi\s+dung)\s+(?:nay|do)\b)))`;
  const en=String.raw`(?:do\s+not|don't|never|no\s+need\s+to)\s+(?:(?:remember|memori[sz]e)\b|(?:save|store|retain|record|keep)\b(?:${bare}|\s+(?:(?:this|that|it)(?=\s*(?:$|[.!?;,:\n]|in\s+(?:your\s+)?memory\b|for\s+(?:later|next\s+time)\b|as\s+(?:a\s+)?(?:memory|note)\b))|(?:(?:this|that|my|any|a)\s+)?(?:preference|memory|note|message|detail|information)\b)))`;
  const clause=String.raw`(?:^|[.!?;,\n])\s*(?:(?:hay|vui\s+long|xin|ban|please|dj)\s+)*`;
  return new RegExp(clause+'(?:'+vi+'|'+en+')','u').test(plain);
}
export function groundedMemoryEvidence(turn:string,quote:unknown):quote is string {
  if(declinesMemoryForTurn(turn)||!boundedNoteText(quote)||!turn.includes(quote))return false;
  // Structural provenance only. Never cut a subject/negation/time qualifier off a
  // sentence to create a new fact. Preserve punctuation if supplied. Do not extract
  // from nested quoted examples, markdown/code fences, or pasted multi-line blocks.
  const text=turn.trim();
  if(!text||framedAsQuotation(text)||/[\r\n]/.test(text))return false;
  const trimEndMark=(s:string)=>s.trim().replace(/[.!?;。！？；]+$/u,'');
  return text===quote || text.split(/(?<=[.!?;。！？；])\s+|(?<=[。！？；])(?=\S)/u).some(part=>trimEndMark(part)===trimEndMark(quote));
}

/** Presence of a user fact is not proof they asked to retain it. Require a
 * distinct, literal directive. Distinguishing a real request from its counter-
 * examples is a semantic model judgment; this is a provenance check only. */
export function hasDistinctSaveEvidence(turn:string,d:DjMemoryDecision):boolean{
 if(declinesMemoryForTurn(turn)||d.action!=='save_requested'||!boundedNoteText(d.requestEvidence)||!boundedNoteText(d.quote))return false;
 const source=turn.trim(),q=d.quote,r=d.requestEvidence;
 if(!source||/[\r\n]/u.test(source)||q.includes(r)||r.includes(q)||!safeNoteEvidence(q))return false;
 const trim=(s:string)=>s.trim().replace(/^[,;:，；：\s]+|[,.!?;:，。！？；：\s]+$/gu,'');
 if(trim(q)===trim(r)||trim(q).length<2||trim(r).length<3)return false;
 if(framedAsQuotation(source)){
   // A literal quoted fact is allowed only when the tool selected explicit retention,
   // and the entire rest of this turn is one distinct directive. Never use a quote
   // for ambient writes, or extract an example from another person's quoted speech.
   if(framedAsQuotation(q)||framedAsQuotation(r))return false;
   for(const [open,close] of [['“','”'],['‘','’'],['"','"'],["'","'"],['«','»'],['「','」'],['『','』']]){
     const literal=open+q+close;
     if(!source.includes(literal))continue;
     const [left,right,...others]=source.split(literal);
     if(!others.length && trim(left)===trim(r) && !trim(right))return true;
   }
   return false;
 }
 if(groundedMemoryEvidence(source,q)&&groundedMemoryEvidence(source,r))return true;
 // A single instruction such as "Pour la suite, appelle-moi …" can supply a
 // directive and a fact without a fixed-language prefix. Neither quote is free to
 // drop qualifiers or reorder words from another sentence.
 const clean=trim(source);
 if(!source.includes(q) || !source.includes(r))return false;
 for(const [first,last] of [[r,q],[q,r]]){
   const a=trim(first),b=trim(last);
   if(!clean.startsWith(a)||!clean.endsWith(b))continue;
   const middle=clean.slice(a.length,clean.length-b.length);
   if(clean.length>a.length+b.length && /^[\s,;:，；：.。]+$/u.test(middle))return true;
 }
 return false;
}

/** The subscriber selected Auto for a bounded slice of listening/app personalization.
 * An indirect automatic write must retain the complete current declaration (including
 * qualifiers), never a snippet clipped from another person's story, a tool, or history.
 * A bounded separate clause can still be reviewed manually in a compound message.
 * Structural identifiers are not suitable for ambient retention. These guards do
 * not attempt to infer taste, language, genre, intent, subject or duration by keywords. */
export function safeNoteEvidence(q:string){
 return !/https?:\/\/|[\w.+-]+@[\w.-]+\.\w+|\d{7,}|(?:[A-Za-z0-9+/=_-]){26,}/iu.test(q);
}
export function canAutoRemember(turn:string,d:DjMemoryDecision):boolean{
 const norm=(s:string)=>s.trim().replace(/[.!。！]+$/u,'');
 return d.action==='remember_stated' && !!readMemoryDecision(d) && groundedMemoryEvidence(turn,d.quote) &&
   norm(turn)===norm(d.quote) && !/[?？]$/.test(d.quote) && safeNoteEvidence(d.quote);
}
