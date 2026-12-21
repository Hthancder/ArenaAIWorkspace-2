import {unsupportedWrite} from './catalogueTurn';
import type {RuntimeSchema} from '../ai/contracts/types';
import type {ScheduleProposal} from './scheduleProposal';

// A presentation sidecar, not part of an app action. Strip it before
// validating the closed operation schema. Never include it in a commit.
export function previewParts(raw:unknown):{args:unknown;reply?:string}{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Object.prototype.hasOwnProperty.call(raw,'reply'))return {args:raw};
 const {reply,...args}=raw as Record<string,unknown>;
 if(reply==null)return {args};
 if(typeof reply!=='string'||reply.length>240)return {args:raw}; // base schema rejects unknown key
 return {args,reply:reply.trim()};
}
export function withPreviewReply<T>(schema:RuntimeSchema<T>):RuntimeSchema<T>{
 const json=schema.jsonSchema!;
 return {...schema,jsonSchema:{...json,properties:{...json.properties as Record<string,unknown>,
    reply:{type:'string',maxLength:240,description:'Brief review invitation. Never claim actions or permissions.'}}},
    parse(value:unknown){return schema.parse(previewParts(value).args);}};
}
const fold=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/[Đđ]/g,'d').toLowerCase().replace(/\s+/g,' ');
// Suppress likely claims of execution in an optional preview sentence.
// Even a statement passing this presentation filter has zero authority:
// the adjacent app-owned preview and commit receipt are the source of truth.
export function previewLine(line?:string):string|undefined {
 if(!line||line.length>240||/[\p{C}<>⟪⟫{}]|https?:|www\./iu.test(line))return;
 const l=fold(line);
 if(/(?:^|\W)(?:saved|updated|done|already|scheduled|applied|activated|enabled|created|changed|sent|added|removed|deleted|set up|queued|playing|notification|permission|will|i['’]ll|i['’]ve|da|xong|roi nhe|se|luu roi|bat roi|dat roi|hen roi|tao roi|thong bao|cap quyen|cho phep|tu dong|bao thuc|kich hoat|dang phat)(?:$|\W)/u.test(l))return;
 return line;
}
export function mixInvitation(reply:string,prepared:number){
 const line=previewLine(reply.trim());
 if(!line||line.length<12||/(?:^|\s)(?:t|h)\d+\b/i.test(line))return;
 const label=fold(line);
 if(/(?:^|\W)(?:khong co|khong tim|khong du|con thieu|that bai|chua co|chua the|thieu|cannot|unable|could not|no results|fell short|only|failed|nothing|not enough|couldn't|error|chua thay doi)(?:$|\W)/u.test(label))return;
 if(Array.from(label.matchAll(/(\d+)\s*(?:bai|ban|ca khuc|tracks?|songs?)\b/gu)).some(x=>Number(x[1])!==prepared))return;
 return line;
}
// A model may still select the old one-item mix for an explicit play
// request. Only reject a known contradiction. This test cannot grant a
// capability, propose a different operation, select an ID or start audio.
export function claimsScheduledAction(text:string){
 const line=fold(text.trim()).replace(/^[😀🎵🎶✅✨💛🌙\s*]+/u,'');
 return /^(?:(?:ok|duoc|vang|da|roi)\s*[,!.:]\s*)?(?:(?:minh|miu|em|toi|dj)\s+)?(?:da (?:hen (?:gio|lich|phat|nghe)|(?:dat|tao|len|luu|bat|sua|doi) lich)\b|se phat (?:bai |ban )?.{1,130} (?:sau \d+ (?:phut|gio)|luc \d{1,2}(?::\d\d|h)))/u.test(line)||
   /^(?:(?:i['’]ve|i have|i|we['’]ve|we have|miu)\s+(?:just |already )?(?:scheduled\b|set (?:up )?(?:the |a |your )?(?:reminder|schedule)\b)|(?:scheduled|reminder set)\s+(?:for|in|at)\b)/u.test(line);
}
// Miu can offer media and schedule changes, not commit them in provider
// prose. Remove direct success claims only. References to the listener,
// examples, instructions and ordinary now-playing reports are not receipts.
// Presentation only: no text here dispatches or authorizes an operation.
export function reviewOnlyProse(text:string,streaming=false):string{
  const guarded=text.replace(/[^.!?。！？\n]+(?:[.!?。！？]+[*_~]*)?/gu,(sentence:string,at:number)=>{
    const line=fold(sentence.trim()).replace(/[*_~]+/g,'')
      .replace(/^[😀🎵🎶✅✨💛🌙\s•#-]+/u,'').replace(/^(?:ok|duoc|vang|da|roi)\s*[,:]\s*/u,'');
    // Gate the existing contradiction veto by subject. “Anh đã thêm …”
    // and “Câu ‘Miu đã thêm …’ …” must remain the listener's conversation.
    const action=/^(?:(?:miu|minh|toi|em|dj) )?(?:da|vua) (?:chon va )?(?:them|chen|xep|dua|bo|xoa|chuyen|luu|tao|doi|bat|phat|dat|hen|sua|len)\b/u.test(line)||
      /^(?:(?:i|we|miu)(?:['’]ve| have)? )?(?:just |already )?(?:added|queued|moved|removed|created|saved|changed|scheduled|updated|set|started playing)\b/u.test(line);
    if(claimsScheduledAction(line))return '';
    if(!action)return sentence;
    // Hold an unfinished claim until its object arrives. In particular,
    // “Miu đã thêm 5 bài…” need not flash before “…vào hàng chờ.”
    if(streaming&&at+sentence.length===text.length&&!/[.!?。！？]$/u.test(sentence))return '';
    if(/\b(?:ghi chu|ghi nho|bo nho|notes?|memory)\b/u.test(line))return sentence; // Separate local receipt.
    const direct=/^(?:(?:i|we|miu)(?:['’]ve| have)? )?(?:just |already )?(?:queued|scheduled|started playing)\b/u.test(line);
    return direct||unsupportedWrite(line)?'':sentence;
  });
  return guarded===text?text:guarded.trimStart();
}
export function explicitPlayMismatch(kind:string,message:string){
 if(kind!=='mix')return false;
 const q=fold(message);
 return !/\b(?:playlist|mix|danh sach|ban phoi|nhac tuong tu|nhac cung|recommend|similar|khong phat|dung phat|do not play)\b/.test(q)&&
  /\b(?:phat|mo|bat)\s+(?:giup |cho )?(?:anh |em |minh |toi )?(?:bai|ca khuc|ban thu)\s+\S|\bplay (?:me )?(?:the )?(?:song|track|recording)\s+\S/.test(q);
}
export function scheduleCaption(op:ScheduleProposal,vi:boolean):string {
 const every=vi?'Mỗi ':'Every ',min=vi?' phút':' min';
 const count=op.limit+(vi?' lần':op.limit===1?' run':' runs');
 if(op.delayMinutes)return (vi?'Sau ':'In ')+op.delayMinutes+min+' · '+count;
 if(op.timing==='interval')return every+op.interval+min+' · '+count;
 const frequency=op.timing==='daily'?(vi?'Hằng ngày':'Daily'):op.timing==='weekly'?(vi?'Hằng tuần':'Weekly'):op.date==='tomorrow'?(vi?'Ngày mai':'Tomorrow'):op.date;
 return [frequency,op.time,count].filter(Boolean).join(' · ');
}
