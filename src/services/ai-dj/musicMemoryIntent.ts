// Music-specific self reports, not general profiling. Only the listener's own current
// utterance can produce a note. No provider lookup, artist database or catalogue disclosure.
const fold=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d');
/** A model is not the authority on local saves or permissions. Never stream one of
 * these claims as an app receipt; computed state wins after the tool result is checked. */
export function remoteMemoryClaim(reply:string,inContext=false):boolean {
 const s=fold(reply);
 const memory=/(?:ghi nho|ghi chu|bo nho|so thich|luu.{0,16}(?:gu|lai)|preferenc|memor(?:y|ies|ize)|remember|saved note|your notes?)/u;
 const operation=/(?:quyen|cap phep|cho phep|chua (?:duoc |the )?luu|da (?:ghi nho|luu)|se (?:ghi nho|luu)|khong the (?:ghi|luu)|permission|authoriz|access|saved|stored|remembered|recorded|can(?:not|'t) (?:save|remember)|i(?:'ll| will) remember)/u;
 const implicit=/(?:^|[ .,:;!?])(?:da (?:luu|nho)(?: roi)?|(?:chua|khong|can|thieu).{0,12}(?:quyen|cap phep)|(?:you|i|we).{0,18}(?:permission|authoriz)|(?:i(?:'ve| have| already)? |already )?(?:saved|stored|remembered)(?: it| that)?)(?:[ .,:;!?]|$)/u;
 return (memory.test(s)&&operation.test(s)) || (inContext&&implicit.test(s));
}

// Presentation-only: no wording test here grants, withholds or executes a tool.
export function safeDjVisibleStream(reply:string):string{
 const parts=reply.match(/[^.!?。！？\n]+[.!?。！？]*|\n+/gu)??[];
 return parts.filter(s=>!remoteMemoryClaim(s,true)).join('');
}
export function localMemoryReply(vi:boolean,hasCard:boolean):string{
 // The action card itself is not transcript history. Don't persist 'click below' or a claim
 // that the card still exists after closing/rewinding. Only the local save action is a receipt.
 return hasCard
   ? vi?'Bạn quyết định có giữ ghi chú được đề nghị hay không.':'You choose whether to keep the proposed note.'
   : vi?'Không có xác nhận lưu ghi chú cho lượt này. Bạn có thể xem Bộ nhớ ngay trên máy, không cần bật chia sẻ.':'There’s no confirmed note save for this turn. You can check Memory on this device without enabling sharing.';
}

/** Retain the useful non-memory sentences of a mixed answer. The app, never
 * provider prose, supplies the action/receipt state for the local note. */
export function reconcileMemoryReply(reply:string,vi:boolean,options:{memoryTurn:boolean;attempted:boolean;standalone:boolean;hasCard:boolean;saved?:boolean}):string{
 const {memoryTurn,attempted,standalone,hasCard}=options;
 // Successful automatic writes already have a host-owned inline receipt. Do not
 // invent a second assistant message (or append a status paragraph to a music answer).
 const status=options.saved?'':localMemoryReply(vi,hasCard);
 if(standalone && (hasCard||attempted))return status;
 const parts=reply.match(/[^.!?。！？\n]+[.!?。！？]*|\n+/gu)??[];
 const safe=parts.filter(s=>!remoteMemoryClaim(s,memoryTurn||attempted));
 const disputed=safe.length!==parts.length;
 if(!disputed&&!attempted)return reply;
 const text=safe.join('').trim();
 return [text,status].filter(Boolean).join('\n\n');
}
