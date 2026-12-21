import {reviewOnlyProse} from './toolPreview';
import type {DjNoteIssue} from './memorySuggestion';
// Presentation only. Only the listener's own current
// utterance can produce a note. No provider lookup, artist database or catalogue disclosure.
const fold=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d');
/** A model is not the authority on local saves or permissions. Never stream one of
 * these claims as an app receipt; computed state wins after the tool result is checked. */
export function remoteMemoryClaim(reply:string,inContext=false):boolean {
 const s=fold(reply);
 const memory=/(?:ghi nho|ghi chu|bo nho|so thich|luu.{0,16}(?:gu|lai)|preferenc|memor(?:y|ies|ize)|remember|(?:saved|stored|recorded) (?:this |that |a )?note\b|your notes?)/u;
 const operation=/(?:quyen|cap phep|cho phep|chua (?:duoc |the )?luu|da (?:ghi nho|ghi chu|ghi lai|luu|nho)|se (?:ghi nho|ghi chu|luu|nho)|khong the (?:ghi|luu)|permission|authoriz|access|saved|stored|remembered|recorded|can(?:not|'t) (?:save|remember)|i(?:'ll| will) remember)/u;
 const implicit=/(?:^|[ .,:;!?])(?:da luu(?: roi)?|(?:chua|khong|can|thieu).{0,12}(?:quyen|cap phep)|(?:you|i|we).{0,18}(?:permission|authoriz)|(?:i(?:'ve| have| already)? |already )?(?:saved|stored|remembered)(?: it| that)?)(?:[ .,:;!?]|$)/u;
 const claimed=/(?:^|[ .,:;!?])(?:(?:miu|minh|toi|em|dj) )?(?:da (?:ghi nho|ghi chu)|(?:da )?nho roi)(?:[ .,:;!?]|$)/u;
 const acknowledgement=/^\s*(?:(?:miu|minh|toi|em|dj)\s+)?(?:da nho(?: roi)?(?: (?:nhe|nha|a|anh|ban))*|remembered(?: it| that)?)\s*(?:[.!…]|$)/u;
 return acknowledgement.test(s) || claimed.test(s) || (memory.test(s)&&operation.test(s)) || (inContext&&implicit.test(s));
}

// Presentation-only: no wording test here grants, withholds or executes a tool.
export function safeDjVisibleStream(reply:string):string{
 const parts=reviewOnlyProse(reply,true).match(/[^.!?。！？\n]+[.!?。！？]*|\n+/gu)??[];
 return parts.filter(s=>!remoteMemoryClaim(s,true)).join('');
}
export function localMemoryReply(vi:boolean,hasCard:boolean,reason?:DjNoteIssue):string{
 // Keep local failures out of the provider's history. In particular a duplicate
 // or a storage error is not an invitation to turn on sharing.
 if(hasCard)return vi?'Miu đã đề xuất một ghi chú.':'Miu suggested a note.';
 switch(reason){
   case 'disabled':return vi?'Tự ghi nhớ đang tắt. Chưa có ghi chú nào được lưu.':'Memory suggestions are off. No note was saved.';
   case 'duplicate':return vi?'Ghi chú này đã có trên máy. Miu không thêm bản trùng.':'That note is already on this device. No duplicate was added.';
   case 'lapsed':return vi?'Ghi chú này đã hết hạn. Mở ghi chú để chọn lại thời hạn.':'That note expired. Open it to set a new lifetime.';
   case 'full':return vi?'Chưa lưu được vì bộ nhớ đã đủ 200 ghi chú. Bạn có thể xoá bớt rồi thử lại.':'All 200 note slots are full. Remove a note and try again.';
   case 'target':return vi?'Chưa sửa. Bạn muốn đổi ghi chú nào?':'Nothing changed. Which note did you want to update?';
   case 'changed':case 'expired':return vi?'Chưa lưu vì ghi chú hoặc cài đặt đã thay đổi. Mở Bộ nhớ để kiểm tra lại.':'The note or settings changed. Check Memory before trying again.';
   case 'storage':return vi?'Chưa xác minh được ghi chú trên máy. Kiểm tra Bộ nhớ và dung lượng trước khi thử lại.':'Could not verify the saved note. Check Memory and free space before retrying.';
   case 'invalid':return vi?'Miu chưa lưu ghi chú này vì chưa xác minh được nội dung cần nhớ.':'Miu did not save this note. The requested detail could not be verified.';
   default:return vi?'Miu chưa lưu ghi chú. Mô hình chưa gửi lệnh lưu hợp lệ.':'Miu did not save a note. The model did not send a valid save action.';
 }
}

/** Retain the useful non-memory sentences of a mixed answer. The app, never
 * provider prose, supplies the action/receipt state for the local note. */
interface MemoryReview {
  memoryTurn:boolean; attempted:boolean; standalone:boolean; hasCard:boolean;
  readOnlyRecall?:boolean; saved?:boolean; issue?:DjNoteIssue; catalogueReadOnly?:boolean;
}
export function reconcileMemoryReply(reply:string,vi:boolean,options:MemoryReview):string{
 return reviewMemoryReply(reply,vi,options).text;
}
export function reviewMemoryReply(reply:string,vi:boolean,options:MemoryReview):{text:string;quiet?:true}{
 const {memoryTurn,attempted,standalone,hasCard}=options;
 // Successful automatic writes already have a host-owned inline receipt. Do not
 // invent a second assistant message (or append a status paragraph to a music answer).
 const status=options.saved?'':localMemoryReply(vi,hasCard,options.issue);
 if(standalone && (hasCard||attempted))return {text:status};
 const parts=reply.match(/[^.!?。！？\n]+[.!?。！？]*|\n+/gu)??[];
 const safe=parts.filter(s=>!remoteMemoryClaim(s,memoryTurn||attempted));
 const disputed=safe.length!==parts.length;
 if(!disputed&&!attempted)return {text:reply};
 const text=safe.join('').trim();
 // A mistaken save claim during recall is not a failed write. Keep the
 // evidence-based answer, never append an unrelated write receipt.
 if(options.readOnlyRecall&&!attempted)return {text:text||
   (vi?'Bạn có thể xem lại lời mình đã ghi ở bên dưới.':'You can review the original notes below.')};
 // Verified public catalogue reads, with useful prose and no note action
 // whatsoever, do not justify a storage-error paragraph or a memory CTA.
 // Keep a small correction in case saving had also been the user's intent;
 // do not try to infer that from a phrase in the user's question.
 if(options.catalogueReadOnly&&text&&disputed&&!attempted&&!hasCard&&!options.issue&&!options.saved){
   return {text:text+'\n\n'+(vi?'Chưa lưu ghi chú.':'No note was saved.'),quiet:true};
 }
 return {text:[text,status].filter(Boolean).join('\n\n')};
}
