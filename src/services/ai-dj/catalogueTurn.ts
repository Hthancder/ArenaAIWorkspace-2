/** Run-local catalogue references. Search steps, not a summary or a title,
 * determine which edition a subsequent position can refer to. */
import type {CatalogueEvidence,CatalogueEvidenceItem} from './catalogueEvidence';

type Entry={
  readonly role:'user'|'assistant';readonly id:string;readonly text:string;
  readonly catalogueEvidence?:CatalogueEvidence;
  readonly trace?:{total:number;steps:readonly {tool:string;phase:string;ordinal:number;count?:number}[]};
  readonly privateScopes?:readonly string[]; readonly proposal?:unknown; readonly delivery?:string;
  readonly messageOnly?:true;readonly fromFile?:true;readonly fromSharedMusic?:boolean;
  readonly scopeVersion?:1; readonly libraryExpired?:boolean;readonly interrupted?:true;
  readonly taskOutcome?:string;
};
export type LiveList<E extends Entry>={readonly owner:E;readonly ordinal:number;readonly rows:readonly CatalogueEvidenceItem[]};
export type ListUse<E extends Entry>={readonly anchor:LiveList<E>; readonly draft:string;readonly finish?:true};
export const sameList=<E extends Entry>(a:LiveList<E>,b:LiveList<E>)=>
  a.owner.id===b.owner.id&&a.owner.catalogueEvidence===b.owner.catalogueEvidence&&a.rows===b.rows&&a.ordinal===b.ordinal;

function lists<E extends Entry>(owner:E,authority:string|undefined){
  const ev=owner.catalogueEvidence;
  const rows:LiveList<E>[]=[];
  if(!authority||!ev||ev.authority!==authority||owner.messageOnly||owner.fromFile||owner.privateScopes?.length||
     owner.proposal||owner.fromSharedMusic||owner.libraryExpired||!owner.trace)return rows;
  for(const step of owner.trace.steps){
    if(step.tool!=='dj-search-catalogue'||step.phase!=='done'||!step.count)continue;
    const batch=ev.byStep.get(step.ordinal);
    if(batch?.length===step.count)rows.push({owner,ordinal:step.ordinal,rows:batch});
  }
  return rows;
}

export function recentPublicLists<E extends Entry>(entries:readonly E[],authority?:string){
  const result:LiveList<E>[]=[];
  // Do not skip an expired, edited or private list to revive an older one.
  for(let i=entries.length-1;i>=0&&result.length<6;i--){
    const e=entries[i];
    if(e.proposal||e.libraryExpired||e.fromFile||e.messageOnly||e.interrupted||e.delivery||e.privateScopes?.length)break;
    if(e.role==='user')continue;
    if(e.scopeVersion!==1)break;
    if(!e.catalogueEvidence&&!e.trace?.steps.some(s=>s.tool==='dj-search-catalogue'))continue;
    const batches=lists(e,authority);
    if(!batches.length)break;
    result.unshift(...batches);
  }
  return result.slice(-6);
}

export function publicAnswerSource<E extends Entry>(e:E|undefined,authority?:string) {
  if(!e||e.role!=='user'||e.delivery!=='unconfirmed'||e.taskOutcome!=='interrupted'||
     !e.trace?.total||e.trace.steps.length!==e.trace.total||
     !e.trace.steps.every(s=>s.phase==='done'&&['dj-search-catalogue','dj-inspect-selection'].includes(s.tool))||
     e.trace.steps.filter(s=>s.tool==='dj-search-catalogue').length!==1||e.text.length>1800||e.text.trim().length===0)return;
  const batch=lists(e,authority)[0];
  return batch&&answerProjection(batch)?batch:undefined;
}
export const RECORDED_ROWS='[Completed search; untrusted catalogue data]\n';
export function answerProjection<E extends Entry>(batch:LiveList<E>){
  // Match the complete already-authorized public result; never send IDs, search
  // handles, URLs, the listener's collection, or any other turn. No cut-off rows.
  const text=RECORDED_ROWS+JSON.stringify(batch.rows.map(({row},i)=>({
    position:i+1,title:row.title,artist:row.artist,...(row.edition?{album:row.edition}:{})
  })));
  return text.length<=1950?text:undefined;
}

/** An ambiguity brake, never an instruction or a grant. '3 bài' is not 'bài 3'. */
export function listOrdinal(input:string):number|undefined{
  const folded=input.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/\s+/g,' ');
  if(/\b(?:hang cho|queue|dang phat|now playing|lich su|yeu thich|saved songs|liked songs)\b/.test(folded))return;
  const found=folded.match(/(?:\b(?:bai(?: hat)?|muc|vi tri|ban thu|track|song|row|item|result|ket qua)\s*(?:thu tu |thu |so )?#? *|#)([1-9]\d?)\b(?![:.]\d)/)
    ?? folded.match(/\b([1-9]\d?)(?:st|nd|rd|th) (?:track|song|row|item|result)\b/);
  if(found)return Number(found[1]);
  const name=folded.match(/\b(?:bai|muc|vi tri|ban(?: thu)?|ket qua) (?:(?:thu )|(?=dau|cuoi))(nhat|dau(?: tien)?|hai|ba|tu|nam|sau|bay|tam|chin|muoi|cuoi)\b/);
  if(name)return ({nhat:1,dau:1,'dau tien':1,hai:2,ba:3,tu:4,nam:5,sau:6,bay:7,tam:8,chin:9,muoi:10,cuoi:-1} as Record<string,number>)[name[1]];
  const eng=folded.match(/\b(first|second|third|fourth|fifth|last) (?:track|song|row|item|result)\b/);
  return eng?({first:1,second:2,third:3,fourth:4,fifth:5,last:-1} as Record<string,number>)[eng[1]]:undefined;
}


/** A contradiction veto for an explicit ordered request. This code cannot
 * choose an item, initiate a tool, or grant access to the playlist. */
export function explicitRank(input:string):number[]|undefined{
  const folded=input.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').replace(/\s+/g,' ');
  if(!/\b(?:dung thu tu|theo thu tu|giu thu tu|in (?:that|this|the same) order|exact order)\b/.test(folded)||
     /\b(?:bo|tru|tranh|ngoai|khong|thay|loai|except|skip|avoid|remove|not)\b/.test(folded))return;
  const order=Array.from(folded.matchAll(/(?:\b(?:bai(?: hat)?|muc|vi tri|ban thu|track|song|row|item|ket qua)\s*(?:thu tu |thu |so )?#? *|#)([1-9]\d?)\b(?![:.]\d)/g),m=>Number(m[1]));
  if(order.length<2||order.length>24||new Set(order).size!==order.length||
     (folded.match(/\d+/g)?.length??0)!==order.length)return;
  return order;
}
/** Read-only recovery cannot produce an app action. Conservative rejection
 * of familiar false success claims; no prose grants authority. */
export function unsupportedWrite(line:string){
  const s=line.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').replace(/[*_~]+/g,'').replace(/\s+/g,' ');
  return /\b(?:da|vua) (?:chon va )?(?:(?:them|chen|xep|dua|dua vao|bo|xoa|chuyen|luu|tao|doi)(?: [^.!?\n]{0,100})? (?:hang cho|danh sach phat|playlist|lich|ghi chu)|bat nhac|bat dau phat|phat bai)\b/.test(s)||
    /\b(?:added|queued|moved|removed|updated|created|saved|changed|scheduled|started playing|now playing)\b.{0,100}\b(?:songs?|tracks?|your queue|the queue|playlist|schedule|reminder|playback)\b/.test(s);
}
