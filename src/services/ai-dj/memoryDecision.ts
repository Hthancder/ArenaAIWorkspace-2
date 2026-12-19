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
    action:{type:'string',enum:['offer','save_requested','remember_stated'],description:'save_requested: explicit order now. remember_stated: durable self-stated preference without an order. offer: needs review. Never store secrets, sensitive or third-party facts, examples, refusals, hypotheticals or passing moods.'},
    subject:{type:'string',enum:['listener'],description:'Required for remember_stated. Only this listener.'},
    horizon:{type:'string',enum:['durable'],description:'Required for remember_stated. No one-off events.'},
    category:{type:'string',enum:[...NOTE_TOPICS],description:'Required for remember_stated. personal_preference includes colours, hobbies; interaction_style covers reply feedback. No health or sensitive identity.'},
    quote:{type:'string',minLength:1,maxLength:160,description:'Whole fact verbatim from this message, including qualifiers. No inference or hearsay. “Ghi chú: mình tập đàn” → “mình tập đàn”.'},
    replaces:{type:'string',minLength:1,maxLength:160,description:'Standalone explicit save_requested correction only: one exact old requestedPreferences entry. Try subject + topic if missing; clarify ambiguity.'},
    requestEvidence:{type:'string',minLength:1,maxLength:160,description:'save_requested: exact directive without fact, e.g. “Ghi chú”. With quote cover the full instruction. Separate following task? continueTask=true.'},
    continueTask:{type:'boolean',description:'True to continue another task this turn without pausing for review.'},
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
  const timeScope=String.raw`(?:(?:trong\s+|o\s+)?(?:lan|luot|phien|cuoc\s+tro\s+chuyen)\s+nay|hom\s+nay|bay\s+gio|tam\s+thoi|(?:for\s+)?(?:this\s+(?:time|turn|chat)|now|today))`;
  const bare=String.raw`(?=\s*(?:${timeScope}\s*)?(?:(?:nhe|nha|nha ban|please)\s*)?(?:$|[.!?;,:\n]))`;
  const vi=String.raw`(?:dung(?:\s+(?:co|bao\s+gio))?|khong(?:\s+(?:duoc|can|muon|cho\s+phep|bao\s+gio))?)\s+(?:(?:em|anh|ban|miu|dj)\s+)?(?:tu(?:\s+(?:dong|y))?\s+)?(?:(?:ghi\s+(?:nho|chu)|luu\s+vao\s+bo\s+nho)\b|(?:luu(?:\s+lai)?|nho)\b(?:${bare}|\s+(?:vao\s+bo\s+nho|(?:ghi\s+chu|so\s+thich|thong\s+tin|bo\s+nho)\b|(?:dieu|viec|chuyen|cau|tin\s+nhan|noi\s+dung)\s+(?:nay|do)\b)))`;
  const en=String.raw`(?:do\s+not|don't|never|no\s+need\s+to)\s+(?:want\s+(?:(?:you|miu|dj)\s+)?to\s+)?(?:(?:remember|memori[sz]e)\b|(?:save|store|retain|record|keep)\b(?:${bare}|\s+(?:(?:this|that|it)(?=\s*(?:$|[.!?;,:\n]|in\s+(?:your\s+)?memory\b|for\s+(?:later|next\s+time)\b|as\s+(?:a\s+)?(?:memory|note)\b))|(?:(?:this|that|my|any|a)\s+)?(?:preference|memory|note|message|detail|information)\b)))`;
  const clause=String.raw`(?:^|[.!?;,\n])\s*(?:(?:${timeScope}|hay|vui\s+long|xin|ban|please|dj|miu|thoi|nhung|ma|anh|em|minh|toi|i(?=\s+(?:do\s+not|don't|never)\s+want\b)|but)\s+)*`;
  return new RegExp(clause+'(?:'+vi+'|'+en+')','u').test(plain);
}
const wrappers=[['“','”'],['‘','’'],['"','"'],["'","'"],['«','»'],['「','」'],['『','』']] as const;
const literal=(s:string)=>s.trim().normalize('NFC').replace(/[ \u00a0]+/g,' ');
export function groundedMemoryEvidence(turn:string,quote:unknown):quote is string {
  if(declinesMemoryForTurn(turn)||!boundedNoteText(quote))return false;
  turn=literal(turn);
  const expected=literal(quote);
  if(!turn.includes(expected))return false;
  // Structural provenance only. Never cut a subject/negation/time qualifier off a
  // sentence to create a new fact. Preserve punctuation if supplied. Do not extract
  // from nested quoted examples, markdown/code fences, or pasted multi-line blocks.
  const text=turn.trim();
  if(!text||framedAsQuotation(text)||/[\r\n]/.test(text))return false;
  const trimEndMark=(s:string)=>s.trim().replace(/[.!?;。！？；]+$/u,'');
  return text===expected || text.split(/(?<=[.!?;。！？；])\s+|(?<=[。！？；])(?=\S)/u).some(part=>trimEndMark(part)===trimEndMark(expected));
}

// Conservative only for a compound instruction or a late correction:
// never promote another person's statement or a conditional example.
export function listenerClause(text:string){
  return !framedAsQuotation(text)&&
    /^(?:anh|em|mình|tôi|tớ|i|my|i[’']m)\s+/iu.test(text)&&
    !/^(?:(?:anh|em) (?:ấy|đó|trai|gái|họ|tôi|tớ|mình)|my (?:friends?|parents?|brother|sister|partner)(?:[’']s)?)(?:\s|$)/iu.test(text)&&
    !/(?:^|[\s,:：])(?:nếu|giả sử|ví dụ|thử nói|nói|bảo|kể|hôm nay|tạm thời|if|unless|example|suppose|said|says|told|today|for now)(?=$|[\s,:：.!?])/iu.test(text);
}

// A compound turn can begin with a complete “directive: first-person
// fact.” followed by an independent question/task. This validates two
// model-selected literal spans, never chooses a tool or infers a new fact.
// Unclear attribution, examples, conditions and qualifications stay out.
function explicitClauseBeforeTask(source:string,quote:string,request:string){
  const parts=source.match(/^([^:：.!?。！？;；]+)[:：]\s*([^:：.!?。！？;；]+)[.!。！]\s+([^.!?。！？;；]+[.!?。！？]?)$/u);
  if(!parts||parts[1].trim()!==request.replace(/[:：]$/u,'').trim()||
     parts[2].trim()!==quote.replace(/[.!。！]$/u,'').trim())return false;
  const follow=parts[3],join=/^(?:rồi|sau đó|tiếp theo|then|after that|next)[,\s]+/iu;
  if(!/[?？]$/u.test(follow)&&!join.test(follow))return false;
  if(!listenerClause(quote))return false;
  if(/(?:^|[\s,:：])(?:nếu|giả sử|ví dụ|thử nói|nhưng|nói|bảo|kể|đừng|if|unless|example|suppose|said|says|told|but|never)(?=$|[\s,:：.!?])/iu.test(source))return false;
  if(/(?:^|\s)(?:hôm nay|tạm thời|today|for now)(?=$|\s)/iu.test(parts[1]+' '+parts[2]))return false;
  // A second request for “nhạc không lời” isn't a refusal to remember.
  const task=follow.replace(join,'');
  return !declinesMemoryForTurn(task)&&!/(?:^|\s)(?:chưa|thôi|khoan|quên|forget|cancel|ignore)(?=$|[\s,.!?])/iu.test(task);
}

/** Presence of a user fact is not proof they asked to retain it. Require a
 * distinct, literal directive. Distinguishing a real request from its counter-
 * examples is a semantic model judgment; this is a provenance check only. */
export function hasDistinctSaveEvidence(turn:string,d:DjMemoryDecision):boolean{
 if(declinesMemoryForTurn(turn)||d.action!=='save_requested'||!boundedNoteText(d.requestEvidence)||!boundedNoteText(d.quote))return false;
 const source=literal(turn),q=literal(d.quote),r=literal(d.requestEvidence);
 if(!source||/[\r\n]/u.test(source)||q.includes(r)||r.includes(q)||!safeNoteEvidence(q))return false;
 const trim=(s:string)=>s.trim().replace(/^[,;:，；：\s]+|[,.!?;:，。！？；：\s]+$/gu,'');
 if(trim(q)===trim(r)||trim(q).length<2||trim(r).length<3)return false;
 // A quoted sample is not authority even if the model echoes its entire frame.
 if(/^(?:ví dụ(?: như)?|for example|example|e\.g\.?|giả sử|sample)(?:$|[\s:])/iu.test(trim(r)))return false;
 // Only whitespace, punctuation, a linker and/or a trailing politeness particle
 // may be absent from the two spans. These words never trigger a tool on their own.
 const courtesy=/^(?:nhé|nhá|nha|ạ|please)$/iu;
 if(framedAsQuotation(source)){
   // A literal quoted fact is allowed only when the tool selected explicit retention,
   // and the entire rest of this turn is one distinct directive. Never use a quote
   // for ambient writes, or extract an example from another person's quoted speech.
   if(framedAsQuotation(q)||framedAsQuotation(r))return false;
   for(const [open,close] of wrappers){
     const literal=open+q+close;
     if(!source.includes(literal))continue;
     const [left,right,...others]=source.split(literal);
     if(!others.length && trim(left)===trim(r) && (!trim(right)||courtesy.test(trim(right))))return true;
   }
   return false;
 }
 if(groundedMemoryEvidence(source,q)&&groundedMemoryEvidence(source,r))return true;
 if(d.continueTask&&!d.replaces&&explicitClauseBeforeTask(source,q,r))return true;
 // A single instruction such as "Pour la suite, appelle-moi …" can supply a
 // directive and a fact without a fixed-language prefix. Neither quote is free to
 // drop qualifiers or reorder words from another sentence.
 const clean=trim(source);
 if(!source.includes(q) || !source.includes(r))return false;
 for(const [first,last] of [[r,q],[q,r]]){
   const a=trim(first),b=trim(last);
   const pair=clean.endsWith(b)?clean:trim(clean.replace(/(?:\s+|[,，])(?:nhé|nhá|nha|ạ|please)$/iu,''));
   if(!pair.startsWith(a)||!pair.endsWith(b))continue;
   const middle=pair.slice(a.length,pair.length-b.length);
   if(pair.length>a.length+b.length && (/^[\s,;:，；：.。]+$/u.test(middle) ||
      (first===r && /^[\s,;:，；：]+(?:là|rằng|that)[\s,;:，；：]+$/iu.test(middle))))return true;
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
 const norm=(s:string)=>literal(s).replace(/[.!。！]+$/u,'');
 return d.action==='remember_stated' && !!readMemoryDecision(d) && groundedMemoryEvidence(turn,d.quote) &&
   norm(turn)===norm(d.quote) && !/[?？]$/.test(d.quote) && safeNoteEvidence(d.quote);
}

/**
 * A model may echo the instruction AND the fact as evidence or include the quote
 * marks in its fact. Recover only a complete, uniquely delimited literal; do not
 * invent a directive from user keywords, slice off negation, or trust prior turns.
 * Any ungrounded call can be repaired by the model before a tool is executed.
 */
export function resolveMemoryDecision(turn:string,raw:unknown):DjMemoryDecision|undefined {
  const parsed=readMemoryDecision(raw);
  if(!parsed || declinesMemoryForTurn(turn))return;
  if(parsed.action!=='save_requested')return groundedMemoryEvidence(turn,parsed.quote)?parsed:undefined;
  const source=literal(turn);
  if(!source || /[\r\n]/u.test(source))return;
  const cleanTail=(s:string)=>s.replace(/[.!。！]+$/u,'').trimEnd();
  let quote=literal(parsed.quote);
  for(const [open,close] of wrappers){
    if(quote.startsWith(open)&&quote.endsWith(close)&&quote.length>2){
      quote=quote.slice(1,-1).trim();break;
    }
  }
  if(!source.includes(quote))quote=cleanTail(quote);
  if(!boundedNoteText(quote)||!source.includes(quote))return;
  let requestEvidence=literal(parsed.requestEvidence!);
  const whole=source.endsWith(quote)?source:cleanTail(source);
  if(cleanTail(requestEvidence)===cleanTail(whole)&&quote!==whole){
    // "Please note: fact" or "Please note “fact”". An arbitrary overlapping
    // substring in a longer unquoted sentence is ambiguous; request fresh evidence.
    const candidates=[quote,...wrappers.map(([a,b])=>a+quote+b)];
    for(const token of candidates){
      if(!whole.endsWith(token)||source.indexOf(quote)!==source.lastIndexOf(quote))continue;
      const before=whole.slice(0,-token.length).trimEnd();
      if(token===quote&&!/[:：]$/u.test(before))continue;
      const directive=before.replace(/[:：]$/u,'').trimEnd();
      if(!boundedNoteText(directive)||framedAsQuotation(directive)||/[.:：;!?。！？」]/u.test(directive))continue;
      requestEvidence=directive;
      break;
    }
  }
  const candidate={...parsed,quote,requestEvidence};
  if(hasDistinctSaveEvidence(source,candidate))return candidate;
  // In legacy clients a full stated fact used for both fields may be offered
  // for local review. It can never become an auto-save or a replacement.
  if(!parsed.replaces&&groundedMemoryEvidence(source,quote)&&groundedMemoryEvidence(source,requestEvidence))
    return candidate;
}
