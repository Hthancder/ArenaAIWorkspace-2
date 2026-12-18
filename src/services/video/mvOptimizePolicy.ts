import type {MvCandidate} from '../../../modules/holysic-mv-optimize';

export type ReviewSource={file:string;bytes:number;savedAt:number};
export function validSavedVideoHeader(bytes:Uint8Array,allowWebm:boolean){
  if(bytes.length<12)return false;
  return bytes[4]===102&&bytes[5]===116&&bytes[6]===121&&bytes[7]===112||
    allowWebm&&bytes[0]===26&&bytes[1]===69&&bytes[2]===223&&bytes[3]===163;
}
export function readReviewPath(s:string){
  return /^file:\/\/\/[^?#%\\\u0000-\u0020]+\/Documents\/\.holysic-mv\/mv-lite-[A-F0-9]{8}-[A-F0-9]{4}-4[A-F0-9]{3}-[89AB][A-F0-9]{3}-[A-F0-9]{12}\.(?:mp4|mov)$/.test(s);
}
export function compactable(x:ReviewSource & {review?:MvCandidate;compact?:boolean}){
  return !x.review&&!x.compact&&x.bytes>=8_000_000&&x.bytes<=160_000_000&&
    /^file:\/\/\/[^?#%\\\u0000-\u0020]+\/Documents\/\.holysic-mv\/[A-Za-z0-9_-]+\.mp4$/.test(x.file)&&!readReviewPath(x.file);
}
export function acceptMvCandidate(s:ReviewSource,r:MvCandidate){
  return compactable(s)&&r&&typeof r.file==='string'&&readReviewPath(r.file)&&
    [r.proof,r.originalProof].every(p=>typeof p==='string'&&p.length>6&&p.length<140&&/^[\d.e+\-]+$/.test(p))&&
    s.file.slice(0,s.file.lastIndexOf('/'))===r.file.slice(0,r.file.lastIndexOf('/'))&&
    Number.isInteger(r.bytes)&&r.bytes>=100_000&&r.bytes<s.bytes*.82&&s.bytes-r.bytes>=1_000_000&&
    Number.isInteger(r.width)&&Number.isInteger(r.height)&&Math.min(r.width,r.height)>=360&&Math.max(r.width,r.height)<=1920&&
    Number.isFinite(r.fps)&&r.fps>=15&&r.fps<=31&&Number.isFinite(r.seconds)&&r.seconds>=10&&r.seconds<=480;
}
