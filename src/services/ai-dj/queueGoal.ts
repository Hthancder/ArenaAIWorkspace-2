import type { Track } from '../../types/music';
import { aiDjTrackIdentity } from './curate';

// Parse only user-authored, affirmative requests. A model argument cannot turn this on.
export interface AiDjQueueGoal { target:number; explicitCount:boolean; uniqueArtists?:true; exact?:true }
const fold=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/giu,'d').toLowerCase();

// Normalize only this local parser's copy. Never rewrite what the person typed or sent to a catalogue.
const units:Readonly<Record<string,number>>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,
  mot:1,hai:2,ba:3,bon:4,nam:5,sau:6,bay:7,tam:8,chin:9};
const tens:Readonly<Record<string,number>>={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
const teens:Readonly<Record<string,number>>={ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19};
const word=[...Object.keys(units),...Object.keys(tens),...Object.keys(teens),'muoi','tram','nghin','ngan','trieu','hundred','thousand','million'].join('|');
// A complete numeral is a single token. Discard unsupported magnitudes instead of accidentally
// treating the final "three" in "one hundred and three" as 3. Leave unrelated words unmodified.
const magnitude=/\b(?:hundred|thousand|million|tram|nghin|ngan|trieu)\b/;
const cluster=new RegExp('\\b(?:'+word+')(?:[\\s\\-‑–]+(?:'+word+'))*\\b','g');
function numbers(q:string):string {
  return q.replace(cluster,(phrase:string)=>{
    const a=phrase.split(/[\s\-‑–]+/);
    if(a.length===1)return String(units[a[0]]??tens[a[0]]??teens[a[0]]??(a[0]==='muoi'?10:a[0]));
    if(a.length===2 && tens[a[0]] && units[a[1]])return String(tens[a[0]]+units[a[1]]);
    if(a[0]==='muoi' && a.length===2 && units[a[1]])return String(10+units[a[1]]);
    if(units[a[0]]>=2 && a[1]==='muoi' && (a.length===2 || a.length===3 && units[a[2]]))return String(units[a[0]]*10+(units[a[2]]||0));
    return 'unsupported_number';
  });
}
export function aiDjQueueGoal(message:string):AiDjQueueGoal|undefined {
  const natural=fold(message).replace(/[’‘]/g,"'").trim();
  if(/^(?:please\s+)?(?:do not|don't|never|dung|khong|explain|what if|tell me how|how (?:do|can) i|giai thich|lam sao de|neu)\b/.test(natural) ||
    /\b(?:i (?:do not|don't) (?:want|need)|(?:minh|toi) khong (?:muon|can)|(?:please )?(?:don't|do not) (?:give|make|find|create)|dung (?:cho|tim|tao|chon))\b/.test(natural))return;
  // A request to look up a title is not a request for a playlist just
  // because the listener mentions the very action they don't want.
  if(/\b(?:(?:khong|dung|khong can|khoi) (?:tao|lap|soan|xep|them) (?:cho (?:minh|toi|anh|em) )?(?:mot )?(?:playlist|danh sach|hang cho|mix)|(?:do not|don't|no need to|without) (?:mak(?:e|ing)|creat(?:e|ing)|build(?:ing)?|prepar(?:e|ing)) (?:me )?(?:a |an )?(?:playlist|mix|queue|shortlist))\b/.test(natural))return;
  // Keep Vietnamese number variants distinct from ordinary từ/làm; only replace
  // tư/lăm when following a tens marker.
  const q=numbers(natural.replace(/\bmuoi (?:lam|tu)\b/g,s=>s==='muoi lam'?'muoi nam':'muoi bon'));
  if(q.includes('unsupported_number') || magnitude.test(natural) || /\b\d+\s+\d+\b/.test(q) || /\b\d+\s*(?:[-–—/]|to|den|or|hoac|hay|and|va|of)\s*\d+\b/.test(q)) return;
  // “In my queue” names an existing environment; it is not the imperative “queue …”.
  // Likewise finding a named item there isn't an implicit one-song mix. The model still
  // decides which admitted tool to use; this only prevents the goal watchdog forcing a draft.
  const existingQueue=/\b(?:in|from|of|at|on|within)\s+(?:(?:my|our|the|this|current|upcoming)\s+)*queue\b|\b(?:my|our|the|this|current|upcoming)\s+queue\b|\b(?:trong|o|cua)\s+(?:danh sach phat tiep|hang cho)\b|\bhang cho (?:cua|hien tai)\b/g;
  const verbText=q.replace(existingQueue,' '),looksInside=verbText!==q;
  // A request to move an existing occurrence is not an instruction to
  // discover N new songs. This only disables the mix watchdog, never
  // authorizes a tool or a change to the player.
  if(/\b(?:hang cho|queue|phat tiep|play next|up next)\b/.test(q)&&
    /\b(?:len|dua|day|doi cho|dao|chuyen|xep lai|xep truoc|phat tiep|uu tien|move|promote|bring|reorder|rearrange|swap|play next|prioriti[sz]e)\b/.test(q)&&
    !/\b(?:make|build|create|find|recommend|suggest|tao|tim|them|soan|goi y|add|append|playlist|mix|shortlist)\b/.test(verbText))return;
  const verb=/\b(?:make|build|create|find|choose|pick|queue|assemble|recommend|prepare|suggest|tao|len|chon|xep|goi y|tim|lam|lap|them)\b/.test(verbText);
  // Conversational equivalents are positive requests only when followed by a number or list.
  const ask=/^(?:hey[, ]+|please[, ]+|ban oi[, ]+|ban |vui long |lam on )*(?:give me|can i (?:have|get)|could i (?:have|get)|i(?:'d| would) like|i want|(?:can|could) you (?:give|send) me|cho (?:minh|toi|em)|(?:minh|toi|em) (?:muon|can))\s+(?:(?:please|exactly|just|dung|xin|nghe)\s+)*(?:\d+\b|(?:a |1 )?(?:playlist|mix|shortlist|setlist|danh sach|hang cho)\b)/.test(q);
  // “Soạn cho mình 5 bài” is the product’s own everyday phrasing. Do not treat
  // composing lyrics, an email or a review about five songs as a request for a mix.
  const composeMix=/^(?:(?:ban oi|vui long|lam on|ban|hay)\s*[,!]?\s+)*soan\s+(?:cho\s+(?:minh|toi|em)\s+)?(?:(?:dung|mot)\s+)?(?:\d+\s+(?:bai|ca khuc)\b|(?:playlist|mix|danh sach|hang cho)\b)/.test(q);
  if(!(verb||ask||composeMix)||!/\b(?:preview|shortlist|playlist|mix|queue|setlist|tracks?|songs?|danh sach|hang cho|bai)\b/.test(q))return;
  const count=/\b([1-9]\d{0,2})\s+(?:(?:jazz|rock|pop|ambient|classical|instrumental|acoustic|focus|lofi|new|different|distinct|verified)\s+){0,2}(?:tracks?|songs?|bai)\b/.exec(q);
  if(!count && looksInside && /\b(?:find|tim)\b/.test(verbText) && !/\b(?:make|build|create|choose|pick|queue|assemble|recommend|prepare|suggest|tao|chon|xep|goi y|soan|lap|them)\b/.test(verbText))return;
  if(!count)return /\b(?:zero|khong|0)\s+(?:songs?|tracks?|bai)\b/.test(q) ? undefined : {target:1,explicitCount:false};
  const target=Number(count[1]);
  const preceding=q.slice(0,count.index);
  const bounded=/\b(?:at least|at most|up to|about|around|toi thieu|toi da|it nhat|nhieu nhat|khoang)\s*$/.test(preceding)||/\d\s*(?:[-–—]|to|den)\s*$/.test(preceding);
  // Do not pronounce success on a range, an upper bound, or a conflicting constraint.
  if(bounded)return;
  // A per-track constraint is not a conflicting TOTAL of one artist. Real total
  // constraints elsewhere in the request still apply (e.g. five tracks, three artists).
  const totals=q.replace(/\bmoi bai (?:(?:cua|do) )?1 nghe si(?: khac nhau| rieng biet)?\b|\beach (?:song|track) (?:by|from) (?:1|a) (?:different|distinct|unique) artist\b/g,' ');
  const nArtist=/\b(\d+)\s+(?:(?:different|distinct|unique)\s+artists?|nghe si\s+(?:khac nhau|rieng biet))\b/.exec(totals) ||
    /\b(?:by|from|cua|tu)\s+(\d+)\s+(?:different |distinct |unique )?(?:artists?|nghe si)\b/.exec(totals);
  const onePer=/\b(?:1 (?:song |track )?per artist|no repeat(?:ed)? artists?|each (?:by|from) a different artist|moi nghe si 1 bai|moi bai (?:cua |do )?(?:1 nghe si|nghe si khac nhau)|each (?:song|track) (?:by|from) (?:a |1 )?different artist|khong (?:trung|lap) nghe si)\b/.test(q);
  const general=/\b(?:different|distinct|unique) artists\b|\bnghe si khac nhau\b/.test(q);
  if(nArtist && Number(nArtist[1])!==target)return;
  const relaxed=/\b(?:not necessarily|not (?:different|distinct)|no need|need not|do not (?:need|require)|don't (?:need|require)|khong (?:can|nhat thiet|bat buoc))\b/.test(q);
  return {target,explicitCount:true,exact:true,...(!relaxed&&(nArtist||onePer||general)?{uniqueArtists:true}:{})};
}

// iTunes currently supplies a canonical artistId with the search result. Other adapters
// only have display labels. Never invent an identity or make an extra request to resolve it.
export function verifiedPrimaryArtist(t:Track):string|undefined {
  if(t.source!=='itunes'||!/^itunes-[1-9]\d*$/.test(t.id)||typeof t.artistId!=='string'||!/^[1-9]\d{0,18}$/.test(t.artistId))return;
  const label=t.artist?.trim();
  if(!label || /^(?:unknown(?: artist)?|various(?: artists)?|n\/?a|nghe si khong ro)$/i.test(fold(label)) ||
    (t.artists && (t.artists.length!==1 || fold(t.artists[0].trim())!==fold(label))) ||
    /(?:\s(?:feat\.?|ft\.?|featuring|x|&|and|with)\s|[,;]|\s\/\s)/i.test(label))return;
  return 'itunes:'+t.artistId;
}
/** Evaluate already disclosed, eligible tracks only; rank order is preserved. */
export function selectAiDjGoalTracks(goal:AiDjQueueGoal|undefined, rows:readonly Track[]):readonly Track[] {
  if(!goal?.exact)return rows;
  const artists=new Set<string>(),recordings=new Set<string>(),ids=new Set<string>();
  const selected:Track[]=[];
  for(const t of rows){
    const artist=verifiedPrimaryArtist(t);
    if(goal.uniqueArtists && (!artist||artists.has(artist)))continue;
    const song=aiDjTrackIdentity(t);
    const byCredit=artist ? artist+'|'+song.split('|')[0] : song;
    const isrc=typeof t.isrc==='string' ? t.isrc.trim().toUpperCase().replace(/-/g,'') : '';
    const sameIsrc=/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc) ? 'isrc:'+isrc : undefined;
    if(ids.has(t.id)||recordings.has(byCredit)||(sameIsrc&&recordings.has(sameIsrc)))continue;
    ids.add(t.id);recordings.add(byCredit);if(sameIsrc)recordings.add(sameIsrc);if(artist)artists.add(artist);
    selected.push(t);if(selected.length===goal.target)break;
  }
  return selected;
}
export type AiDjGoalStatus='ready'|'partial'|'stalled';
export function aiDjGoalSummary(goal:AiDjQueueGoal,prepared:number,language:'vi'|'en'):string {
  if(goal.uniqueArtists){
    const missing=Math.max(0,goal.target-prepared);
    return language==='vi' ? `Đã xác minh ${prepared}/${goal.target} bài, mỗi bài của một nghệ sĩ khác nhau.${missing?' Còn thiếu '+missing+' nghệ sĩ xác minh được.':''} Chưa thay đổi hàng chờ hay playlist.` :
      `Verified ${prepared} of ${goal.target} tracks, one per artist.${missing?' Still short of '+missing+' verified '+(missing===1?'artist.':'artists.'):''} Your queue and playlists haven't changed.`;
  }
  if(prepared)return language==='vi' ? `Đã chuẩn bị ${prepared}${goal.explicitCount?'/'+goal.target:''} bài có thể xác minh để bạn duyệt. Chưa thay đổi hàng chờ hay playlist.` :
    `I prepared ${prepared}${goal.explicitCount?' of '+goal.target:''} verified tracks for your review. Your queue and playlists haven't changed.`;
  return language==='vi' ? 'Chưa tạo được danh sách bài có thể xác minh từ các nguồn và quyền đang có. Chưa thay đổi hàng chờ hay playlist. Bạn có thể thử một tên bài hoặc thể loại cụ thể.' :
    "I couldn't build a verified preview with the available sources and permissions. Your queue and playlists haven't changed. Try a specific artist or genre.";
}
