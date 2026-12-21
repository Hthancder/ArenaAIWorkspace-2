// A read of the current review card only; not a timed-mix generator or a playback prediction.
import type { Track } from '../../types/music';
import { aiDjMixTiming } from './timedMix';
export interface ProposalTiming { count:number; known:number; estimate:number; estimatedCount:number; unknown:number }
const MAX=40,MAXSEC=86400;
export function measureProposal(rows:readonly Track[]):ProposalTiming|undefined {
  if(!rows.length || rows.length>MAX)return;
  const safe=rows.map(t=>t.durationSec>MAXSEC ? {...t,durationSec:0} : t);
  const {known,estimate,estimatedCount,unknown}=aiDjMixTiming(safe);
  return {count:rows.length,known,estimate,estimatedCount,unknown};
}
export function validProposalTiming(t:unknown):t is ProposalTiming {
  if(!t||typeof t!=='object')return false;
  const v=t as ProposalTiming;
  return ['count','known','estimate','estimatedCount','unknown'].every(k=>Number.isSafeInteger(v[k as keyof ProposalTiming]) && v[k as keyof ProposalTiming]>=0) &&
    v.count>0 && v.count<=MAX && v.unknown+v.estimatedCount<=v.count && v.estimate<=MAXSEC*v.estimatedCount && v.known<=MAXSEC*(v.count-v.unknown-v.estimatedCount);
}
export function asksOnlyForProposalDuration(text:string) {
  const q=text.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').trim().toLowerCase().replace(/[?.!]+$/,'').trim();
  return /^(?:how long is|what(?:'s| is) the (?:total )?(?:length|duration) of) (?:this|that|the (?:last|previous)) (?:mix|shortlist|proposal|preview|playlist)(?: in (?:total|minutes))?$/.test(q) ||
    /^(?:(?:tong )?thoi luong (?:cua )?)?(?:danh sach|danh sach bai hat|ban mix|playlist|de xuat)(?: nay| do| vua (?:roi|tao|goi y|de xuat)) (?:tong |dai |mat |la |keo dai )?(?:bao lau|(?:bao nhieu|may) phut)(?: nhi)?$/.test(q);
}
export function proposalTimingReply(t:ProposalTiming|undefined,vi:boolean):string {
  if(!t)return vi?'Không có đề xuất đủ điều kiện trong cuộc trò chuyện này để tính thời lượng.':'There is no eligible proposal in this chat to measure.';
  const clock=(n:number)=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
  if(t.unknown) return vi?`Chưa xác định được tổng: ${clock(t.known)} đã biết${t.estimatedCount?', khoảng '+clock(t.estimate)+' ước tính':''}; còn ${t.unknown} bài chưa rõ thời lượng.`:
    `Total unknown: ${clock(t.known)} confirmed${t.estimatedCount?', about '+clock(t.estimate)+' estimated':''}; ${t.unknown} track(s) have no known duration.`;
  return vi?(t.estimatedCount?`Khoảng ${clock(t.known+t.estimate)} cho ${t.count} bài; ${t.estimatedCount} bài có thời lượng ước tính.`:`Theo thời lượng bài hát, ${t.count} bài dài tổng cộng ${clock(t.known)}.`):
    (t.estimatedCount?`About ${clock(t.known+t.estimate)} for ${t.count} tracks; ${t.estimatedCount} duration(s) are estimated.`:`The ${t.count} tracks total ${clock(t.known)} by their listed durations.`);
}
