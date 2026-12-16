import {validLabel} from './recordingFilters';
/**
 * A listener's instruction travels with a small, inspectable local projection.
 * Only the reviewed fields execute. Free text is data, never code, a provider
 * request, a source grant or an instruction to another tool.
 */
export type ScheduleKind='mix'|'recap'|'compare'|'note'|'play';
export interface ScheduleJob {
  kind:ScheduleKind;
  instruction:string;
  query?:string;
  exclude?:string;
  count?:number;
  days?:number;
  versus?:string;
  order?:'recent'|'frequent'|'duration';
  historyApproved?:true;
}
export interface ScheduleJobResult {
  kind:Exclude<ScheduleKind,'mix'|'play'>;
  title:string;
  summary:string;
  lines:string[];
}
export interface ScheduleResultProof {
  kind:ScheduleJobResult['kind'];
  stamp:string;
  asOf:number;
}
export const scheduleJobLabel=(kind:ScheduleKind,vi:boolean)=>({
  play:vi?'Phát một bài':'Play a song',
  mix:vi?'Bản nháp riêng':'Custom mix',
  recap:vi?'Tổng kết nghe':'Listening recap',
  compare:vi?'So sánh bản thu':'Compare recordings',
  note:vi?'Lời nhắn riêng':'Private prompt',
})[kind];

const positive=(n:unknown,max:number)=>typeof n==='number' && Number.isInteger(n) && n>=1 && n<=max;
const text=(s:unknown,n:number)=>typeof s==='string' && s.trim() && s.length<=n && !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
const common=['kind','instruction'];
const fields:Record<ScheduleKind,string[]>={
  mix:[...common,'query','exclude','count'],
  recap:[...common,'days','count','order','query','historyApproved'],
  compare:[...common,'query','versus'],
  note:common,
  play:[...common,'query'],
};
export function scheduleJobIssue(job:ScheduleJob,vi:boolean,inertTemplate=false):string|undefined {
  if(!job || !['mix','recap','compare','note','play'].includes(job.kind) ||
      Object.keys(job).some(k=>!fields[job.kind].includes(k) && job[k as keyof ScheduleJob]!==undefined))
    return vi?'Kiểm tra lại công việc.':'Check the task.';
  if(!text(job.instruction,500))return vi?'Nhập yêu cầu từ 1 đến 500 ký tự.':'Write a request of 1–500 characters.';
  if([job.query,job.exclude,job.versus].some(s=>s!==undefined && (!text(s,80)||!foldTerm(s))))
    return vi?'Dùng cụm tìm kiếm từ 1 đến 80 ký tự.':'Use search terms of 1–80 characters.';
  if(job.kind==='mix' && !positive(job.count,50))return vi?'Chọn từ 1 đến 50 bài.':'Choose 1–50 tracks.';
  if(job.kind==='compare' && (!job.query || !job.versus || foldTerm(job.query)===foldTerm(job.versus)))
    return vi?'Nhập hai cụm tìm kiếm khác nhau.':'Enter two different searches.';
  if(job.kind==='recap'){
    if(job.query && !validLabel(job.query))return vi?'Dùng tên nghệ sĩ, không dùng đường dẫn.':'Use an artist name, not a link or path.';
    if(!positive(job.days,90))return vi?'Chọn từ 1 đến 90 ngày.':'Choose 1–90 days.';
    if(!positive(job.count,8))return vi?'Chọn từ 1 đến 8 bản thu.':'Choose 1–8 recordings.';
    if(!['recent','frequent','duration'].includes(job.order??''))return vi?'Chọn cách xếp thứ tự.':'Choose a ranking.';
    if(!inertTemplate && job.historyApproved!==true)return vi?'Cho phép lịch này đọc lịch sử nghe trên máy.':'Allow this schedule to read listening history on this device.';
  }
}
export function describeScheduleJob(job:ScheduleJob,vi:boolean){
  const name=scheduleJobLabel(job.kind,vi);
  const count=job.count && Number.isInteger(job.count) ? job.count+(vi?' bài':job.count===1?' track':' tracks') : '';
  if(job.kind==='play')return [name,job.query].filter(Boolean).join(' · ');
  if(job.kind==='mix')return [name,count,job.query,job.exclude && (vi?'bỏ ':'except ')+job.exclude].filter(Boolean).join(' · ');
  if(job.kind==='compare')return [name,job.query,job.versus].filter(Boolean).join(' · ');
  if(job.kind==='recap')return [name,job.days && Number.isInteger(job.days)?job.days+(vi?' ngày':job.days===1?' day':' days'):'',
    job.query,job.order==='duration'?(vi?'nghe lâu':'time listened'):job.order==='recent'?(vi?'gần đây':'recent'):(vi?'nghe nhiều':'frequent'),count].filter(Boolean).join(' · ');
  return name;
}
export const usesTracks=(job:ScheduleJob|undefined)=>!job || job.kind==='mix'||job.kind==='compare';
export const foldTerm=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/giu,'d').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

// Pass through a quoted prompt rather than asking the DJ to schedule the
// same reminder when the listener later opens it as an unsent Chat draft.
export function privatePrompt(text:string){
  const matches=[...text.matchAll(/["“]([^"”]{1,500})["”]/gu)];
  return matches.length===1 && matches[0][1].trim() &&
    /(?:lời nhắn|ghi chú|nhắc (?:tôi|mình|anh|em)|remind me|prompt|reminder|note)\s*(?::\s*)?$/iu
      .test(text.slice(0,matches[0].index)) && /^[.?!\s]*$/u.test(text.slice(matches[0].index!+matches[0][0].length))
    ?matches[0][1].trim():text;
}

/** Convenience for the explicit, on-device schedule command. Free phrasing
 * in ordinary Chat is interpreted by the model's proposal tool instead. */
export function localScheduleJob(input:string):ScheduleJob|undefined {
  const instruction=input.trim();
  if(!instruction)return;
  const q=foldTerm(instruction);
  const quoted=[...instruction.matchAll(/["“]([^"”]{1,80})["”]/gu)].map(m=>m[1]);
  const count=Number(/\b(\d+)\s*(?:bai|ban thu|tracks?|songs?)\b/u.exec(q)?.[1]);
  if(/(?:^|[\s,;:])(?:nhắc (?:tôi|mình|anh|em)|mua)(?=[\s,;:.!?]|$)/iu.test(instruction.normalize('NFC'))||
    /\b(?:ghi chu|nhac nho|loi nhan|remind|reminder|note|prompt|email|gmail|fetch|send|web|http|gui|thanh toan|pay|delete|xoa|dang bai|post|buy)\b/u.test(q))
    return {kind:'note',instruction:privatePrompt(instruction)};
  if(/\b(?:top artists?|top nghe si)\b/u.test(q))return {kind:'note',instruction};
  if(/\b(?:tong ket|thong ke|recap|report|listening history|luot nghe)\b/u.test(q)){
    const days=Number(/\b(\d+)\s*(?:ngay|days?)\b/u.exec(q)?.[1]??(/\b(?:hom nay|today)\b/u.test(q)?1:7));
    const order=/\b(?:thoi luong|lau nhat|duration|longest)\b/u.test(q)?'duration':/\b(?:gan day nhat|recent|latest)\b/u.test(q)?'recent':'frequent';
    return {kind:'recap',instruction,count:Number.isNaN(count)?5:count,days,order,...(quoted[0]?{query:quoted[0]}:{})};
  }
  if(/\b(?:so sanh|compare|doi chieu)\b/u.test(q))
    return {kind:'compare',instruction,...(quoted[0]?{query:quoted[0]}:{}),...(quoted[1]?{versus:quoted[1]}:{})};
  // A local shortcut only opens an editor. A title is a search hint,
  // never the playback target; only the listener can bind a recording.
  if(/\b(?:phat|bat bai|mo bai|play)\b/u.test(q)&&!/\b(?:playlist|mix|danh sach|ban nhap)\b/u.test(q)){
    const term=quoted[0]??/(?:^|\s)(?:phát|bật|mở|play)\s+(?:(?:bài(?: hát)?|bản|the song|the track)\s+)?(.+?)(?=\s+(?:lúc|vào|sau|mỗi|ngày|at|in|every)\s+|$)/iu
      .exec(instruction)?.[1]?.replace(/[.,!?]+$/u,'').trim();
    return {kind:'play',instruction,...(term&&term.length<=80?{query:term}:{})};
  }
  if(/\b(?:soan|chuan bi|mix|playlist|nhac|draft|session|music|bai|tracks?|songs?)\b/u.test(q)){
    if(!quoted.length && (Number.isNaN(count)||count===5))return; // Existing duration and quick draft flow.
    const exclude=/\b(?:bo|tru|exclude|except|without|khong lay)\b/u.test(q);
    return {kind:'mix',instruction,count:Number.isNaN(count)?5:count,...(quoted[0]&&(!exclude||quoted[1])?{query:quoted[0]}:{}),
      ...(exclude&&quoted.length?{exclude:quoted[quoted.length-1]}:{})};
  }
  return {kind:'note',instruction:privatePrompt(instruction)};
}
