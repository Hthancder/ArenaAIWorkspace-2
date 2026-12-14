// Rewind removes transcript content, not previously approved changes to music or notes.
import { aiDjLocalMessageCap, normalizeSession, deriveSessionTitle, type AiDjSession, type AiDjSessionTurn } from './sessions';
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
    a.messageOnly===b.messageOnly && a.interrupted===b.interrupted && a.interruptedRecipient===b.interruptedRecipient &&
    a.scopeVersion===b.scopeVersion && a.privateRecipient===b.privateRecipient &&
    (a.privateScopes??[]).join('|')===(b.privateScopes??[]).join('|');
  // Storage caps a long session to its tail. Reject any other divergence, including
  // an edit from a newer writer, rather than resurrecting older rows to "fix" it.
  const offset=Math.max(0,entries.length-aiDjLocalMessageCap(was));
  if(was.turns.length!==entries.length-offset || !was.turns.every((t,i)=>matches(t,entries[offset+i]))) return {ok:false};
  const prefix=entries.slice(0,index);
  // Do not retain an inferred title derived from removed content. Never serialize cards or edit drafts.
  const session=normalizeSession({id:was.id,responseMode:was.responseMode,localMessageCap:was.localMessageCap,createdAt:was.createdAt,updatedAt:input.now??Date.now(),turns:prefix,
    title:deriveSessionTitle(prefix,vi),rewound:true})!;
  return {ok:true, session, sessions:[session,...stored.filter(s=>s.id!==originalId)], removed:entries.length-index};
}
