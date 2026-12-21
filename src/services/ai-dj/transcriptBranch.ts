import {readSharedMusicMessage} from './sharedMusic';
// Rewind removes transcript content, not previously approved changes to music or notes.
import { createSession, normalizeSession, deriveSessionTitle, type AiDjSession, type AiDjSessionTurn } from './sessions';
export type AiDjBranchMode = 'rewind' | 'edit';
export interface AiDjBranchEntry extends AiDjSessionTurn { readonly id: string }
export function planAiDjRewind(input: {
  stored: readonly AiDjSession[]; originalId: string; entries: readonly AiDjBranchEntry[];
  anchorId: string; vi: boolean; now?: number;
}): {ok:true; session:AiDjSession; sessions:readonly AiDjSession[]; removed:number} | {ok:false} {
  const {stored,originalId,entries,vi}=input;
  const was=stored.find(s=>s.id===originalId);
  const index=entries.findIndex(e=>e.id===input.anchorId && e.role==='user');
  if(!was || index<0) return {ok:false};
  const matches=(a:AiDjSessionTurn,b?:AiDjSessionTurn)=>!!b && a.role===b.role && a.text===b.text &&
    a.queueReceipt?.id===b.queueReceipt?.id && a.queueReceipt?.status===b.queueReceipt?.status && a.queueReceipt?.count===b.queueReceipt?.count &&
    a.playlistReceipt?.id===b.playlistReceipt?.id && a.playlistReceipt?.createdAt===b.playlistReceipt?.createdAt &&
    a.playlistReceipt?.count===b.playlistReceipt?.count && a.playlistReceipt?.status===b.playlistReceipt?.status &&
    a.playlistReceipt?.publicCopyV1===b.playlistReceipt?.publicCopyV1 && a.delivery===b.delivery &&
    a.fromFile===b.fromFile && a.messageOnly===b.messageOnly && a.interrupted===b.interrupted && a.interruptedRecipient===b.interruptedRecipient &&
    a.roleStamp===b.roleStamp && a.profileStamp===b.profileStamp && a.clockRecipient===b.clockRecipient && a.hasPlaybackStatus===b.hasPlaybackStatus &&
    a.scopeVersion===b.scopeVersion && a.privateRecipient===b.privateRecipient &&
    (a.privateScopes??[]).join('|')===(b.privateScopes??[]).join('|');
  // A display page is never a transcript: only rewind an exact, complete local snapshot.
  if(was.turns.length!==entries.length || !was.turns.every((t,i)=>matches(t,entries[i]))) return {ok:false};
  const prefix=entries.slice(0,index);
  // Do not retain an inferred title derived from removed content. Never serialize cards or edit drafts.
  const session=normalizeSession({id:was.id,responseMode:was.responseMode,createdAt:was.createdAt,updatedAt:input.now??Date.now(),turns:prefix,
    title:deriveSessionTitle(prefix,vi),rewound:true})!;
  return {ok:true, session, sessions:[session,...stored.filter(s=>s.id!==originalId)], removed:entries.length-index};
}

// A fork copies only the durable projection. Never transfer a live action,
// queued task, ephemeral evidence, pending authorization or a mutable view.
export function planChatFork(base:AiDjSession,index:number,vi:boolean,now=Date.now()){
  if(!Number.isSafeInteger(index)||index<0)return;
  const selected=base.turns[index];
  if(!selected||selected.fromFile||selected.delivery||selected.interrupted||
    selected.privateScopes?.length||selected.privateRecipient||selected.playlistReceipt||selected.queueReceipt)return;
  const edit=selected.role==='user';
  if(edit&&(selected.text.length>2000||readSharedMusicMessage(selected.text)))return;
  if(!edit&&selected.scopeVersion!==1)return;
  const turns=base.turns.slice(0,index+(edit?0:1));
  const title=(vi?'Nhánh · ':'Branch · ')+deriveSessionTitle(turns,vi);
  const session=normalizeSession({...createSession(now),turns,title:title.slice(0,60).replace(/[\uD800-\uDBFF]$/,''),
    responseMode:base.responseMode,rewound:turns.length===0});
  if(!session||session.turns.length!==turns.length)return;
  return {session,draft:edit?selected.text:'',messageOnly:edit&&!!selected.messageOnly};
}
