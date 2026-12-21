import type {ListeningEvent,Playlist,Track} from '../../types/music';
import {sha256Hex} from '../crypto/sha2';
import {compareRecordings} from '../playback/recordingComparison';
import {scheduleCandidates,selectScheduledTracks} from '../playback/scheduledTrackSelection';
import {listeningPatterns,recordingStamp} from './songEvidence';
import {buildScheduleDraft,scheduleSourceTracks,type MusicSchedule} from './musicSchedule';
import {foldTerm, scheduleJobIssue,scheduleJobLabel,type ScheduleJobResult,type ScheduleResultProof} from './scheduleJob';

export type ScheduleInputs={
  liked:readonly Track[];
  playlists:readonly Playlist[];
  history?:{events:readonly ListeningEvent[];epoch:string};
  blocked:(track:Track)=>boolean;
};
export type ScheduleOutput={trackIds:string[];draftStamp?:string;result?:ScheduleResultProof};
const name=(value:unknown)=>typeof value==='string'?value.replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,128):'';
const searchable=(track:Track)=>foldTerm([track.title,track.artist,track.album,track.genre,track.releaseYear,
  ...(Array.isArray(track.artists)?track.artists.slice(0,10):[])].filter(Boolean).join(' '));
function matches(term:string){
  const words=foldTerm(term).split(' ');
  return (track:Track)=>{
    const corpus=' '+searchable(track)+' ';
    return words.every(word=>corpus.includes(' '+word+' '));
  };
}
export const customDraftStamp=(tracks:readonly Track[])=>sha256Hex(JSON.stringify(tracks.map(t=>[recordingStamp(t),searchable(t)])));
export function matchesDraftProof(row:MusicSchedule,tracks:readonly Track[]){
  // Legacy ordinary mixes predate recording fingerprints. New quick mixes
  // bind to the exact edition just like custom mixes.
  return (!row.job&&!row.receipt?.draftStamp) ||
    ((!row.job||row.job.kind==='mix')&&row.receipt?.draftStamp===customDraftStamp(tracks));
}

function makeCustomMix(row:MusicSchedule,tracks:readonly Track[],blocked:ScheduleInputs['blocked']):ScheduleOutput{
  const job=row.job!;
  const include=job.query?matches(job.query):undefined;
  const exclude=job.exclude?' '+foldTerm(job.exclude)+' ':undefined;
  const rows=scheduleCandidates([],tracks,'',t=>!blocked(t) && (!include||include(t)) &&
    (!exclude||!(' '+searchable(t)+' ').includes(exclude)));
  const selected=selectScheduledTracks(rows,'variety','five',new Set(),job.count).map(r=>r.track);
  return {trackIds:selected.map(t=>t.id),...(selected.length?{draftStamp:customDraftStamp(selected)}:{})};
}

const duration=(seconds:number)=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
const label=(track:Track)=>[name(track.title),name(track.artist),name(track.album)].filter(Boolean).join(' · ');
function displayMatch(track:Track,seconds:number,vi:boolean){
  return [label(track),track.releaseYear||'',seconds?duration(seconds):vi?'chưa rõ độ dài':'length unknown'].filter(Boolean).join(' · ');
}

/** Reconstruct on demand. No copied history, library labels, model text or user
 * facts in the result ledger. Edits and erasures must revoke old receipts. */
export function projectTextJob(row:MusicSchedule,data:ScheduleInputs,asOf:number,vi:boolean){
  const job=row.job;
  if(!job||job.kind==='mix'||job.kind==='play'||scheduleJobIssue(job,vi))return;
  const title=scheduleJobLabel(job.kind,vi);
  const t=(a:string,b:string)=>vi?a:b;
  const deliver=(summary:string,lines:string[],witness:unknown)=>{
    const view:ScheduleJobResult={kind:job.kind as ScheduleJobResult['kind'],title,summary,lines};
    const proof:ScheduleResultProof={kind:view.kind,asOf,stamp:sha256Hex(JSON.stringify(['hs-local-v1',row.id,row.anchor,job,asOf,witness]))};
    return {view,proof};
  };
  if(job.kind==='note')return deliver(t('Chỉ hiện trên máy. Mở trong Chat để sửa và gửi nếu muốn.','Only on this device. Open in Chat to edit and send if you choose.'),[job.instruction],null);
  if(job.kind==='recap'){
    if(job.historyApproved!==true || !data.history)return;
    const report=listeningPatterns({order:job.order!,days:job.days!,...(job.query?{artist:job.query}:{})},data.history.events,data.blocked,asOf);
    const top=report.rows.slice(0,job.count);
    const summary=[report.start+' → '+report.end,
      report.plays?report.plays+t(' lượt · ',' plays · ')+report.recordings+t(' bản thu',' recordings'):
        t('Không có lượt nghe phù hợp trong dữ liệu còn lưu.','No matching plays in retained history.'),
      report.incomplete?t('Dữ liệu có thể thiếu.','Coverage may be incomplete.'):''].filter(Boolean).join('\n');
    const lines=top.map((r,i)=>(i+1)+'. '+label(r.track)+'\n'+r.plays+t(' lượt',' plays')+' · '+duration(r.seconds)+' · '+r.lastDay);
    if(top.some(r=>r.unknown))lines.push(t('Có lượt cũ chưa phân loại.','Includes older, unclassified plays.'));
    // The set of witnessed plays is fixed at the check. A play still in
    // progress can accrue time. Recompute its duration and rank on open,
    // without keeping raw events, titles or listening totals after erasure.
    if(top.length)lines.push(t('Thời lượng và thứ hạng cập nhật theo các lượt này khi mở.',
      'Time listened and ranking refresh for these plays when opened.'));
    return deliver(summary,lines,[data.history.epoch,report.start,report.end,report.plays,report.recordings,
      [...report.proof.keys()].sort()]);
  }
  const source=scheduleSourceTracks(row,data.liked,data.playlists);
  if(!source)return;
  const pool=scheduleCandidates([],source,'',track=>!data.blocked(track)).map(e=>e.track);
  const a=pool.filter(matches(job.query!)),b=pool.filter(matches(job.versus!));
  if(a.length!==1 || b.length!==1 || a[0].id===b[0].id) {
    const lines=[job.query+' · '+a.length+t(' kết quả',' matches'),job.versus+' · '+b.length+t(' kết quả',' matches')];
    return deliver(t('Chưa thể so sánh. Cần hai bản thu khác nhau, mỗi bên khớp đúng một bản.',
      'Not compared. Each side must match one recording, and the two must differ.'),lines,[a.length,b.length,a[0]?.id===b[0]?.id]);
  }
  const result=compareRecordings(a[0],b[0]);
  const summary=result.relationship==='same_recording'?t('Cùng bản thu theo dữ liệu đã lưu.','Saved metadata indicates the same recording.'):
    result.relationship==='different_recordings'?t('Hai bản thu khác nhau.','Different recordings.'):
    t('Chưa đủ bằng chứng để kết luận cùng bản thu.','Not enough evidence to establish a shared recording.');
  const delta=Math.abs(result.leftSeconds-result.rightSeconds);
  const lines=[displayMatch(a[0],result.leftSeconds,vi),displayMatch(b[0],result.rightSeconds,vi)];
  if(result.leftSeconds && result.rightSeconds)lines.push(t('Chênh lệch: ','Length difference: ')+duration(delta));
  return deliver(summary,lines,[recordingStamp(a[0]),recordingStamp(b[0]),result]);
}

export function buildScheduleOutput(row:MusicSchedule,data:ScheduleInputs,asOf:number):ScheduleOutput|undefined{
  if(!row.job){
    const ids=buildScheduleDraft(row,data.liked,data.playlists,data.blocked);
    if(!ids)return;
    const source=scheduleSourceTracks(row,data.liked,data.playlists)!;
    const selected=ids.map(id=>source.find(t=>t.id===id)!);
    return {trackIds:ids,...(ids.length?{draftStamp:customDraftStamp(selected)}:{})};
  }
  if(row.job.kind==='play'||scheduleJobIssue(row.job,false))return;
  if(row.job.kind==='mix'){
    const tracks=scheduleSourceTracks(row,data.liked,data.playlists);
    return tracks?makeCustomMix(row,tracks,data.blocked):undefined;
  }
  const result=projectTextJob(row,data,asOf,false);
  return result?{trackIds:[],result:result.proof}:undefined;
}
