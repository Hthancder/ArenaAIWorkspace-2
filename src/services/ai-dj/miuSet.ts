import type {Track} from '../../types/music';

// A set is an arc, not a concatenation of the next three recommendations.
// The exact generation belongs to the player, projected from the actual
// files. A language model can express preferences, never provide identities.
export type SetArc='orbit'|'close'|'roam';
export type SetDirection={arc:SetArc;bias:string;avoid:string;length:'short'|'long'|'any'};
export const plainDirection=(arc:SetArc='orbit'):SetDirection=>({arc,bias:'',avoid:'',length:'any'});
export const songKey=(t:Track)=>JSON.stringify([t.source,t.id]);
export const takeKey=(t:Track)=>JSON.stringify([t.source,t.id,t.localIdentity,t.savedAlbumAt]);
export const normalized=(value?:string)=>(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[đĐ]/g,'d').toLowerCase().replace(/[\s.,;:!?/()'’"_-]+/g,' ').trim();
const artist=(t:Track)=>normalized(t.artist);
export function hasWords(track:Track,term:string){
  const key=normalized(term);
  return !!key&&[track.title,track.artist,track.album,track.genre].some(field=>(' '+normalized(field)+' ').includes(' '+key+' '));
}
const same=(a?:string,b?:string)=>!!normalized(a)&&normalized(a)===normalized(b);
function relation(a:Track,b:Track){
  // A title such as Live or Studio is not an album identity.
  const by=same(a.artist,b.artist);
  const record=a.source===b.source&&!!a.albumId&&a.albumId===b.albumId||by&&same(a.album,b.album);
  return (by?5:0)+(record?3:0)+(same(a.genre,b.genre)?2:0);
}
export function parseDirection(value:unknown,brief:string):SetDirection|undefined{
  const v=value as Record<string,unknown>;
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==4||
    (v.arc!=='orbit'&&v.arc!=='close'&&v.arc!=='roam')||
    (v.length!=='short'&&v.length!=='long'&&v.length!=='any'))return;
  const term=(s:unknown):s is string=>typeof s==='string'&&(s===''||
    (s.trim()===s&&s.length<=80&&!!normalized(s)&&!(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(s))&&
     brief.normalize('NFC').toLowerCase().includes(s.normalize('NFC').toLowerCase())));
  if(!term(v.bias)||!term(v.avoid)||(v.bias&&same(v.bias,v.avoid)))return;
  return {arc:v.arc,length:v.length,bias:v.bias,avoid:v.avoid};
}
export type SetInput={
  anchor:Track; pool:readonly Track[]; played:readonly Track[]; // includes current if started
  likes:ReadonlySet<string>; direction:SetDirection; count:number; // count is remainder
  pins:ReadonlyMap<number,Track>; // absolute slots, never drift after a transition
  previous:readonly Track[]; skipped:readonly Track[]; variation:number;
};
export type SetChoice={tracks:Track[];pins:Map<number,Track>;removedPins:number;unmatched:boolean};
const cmp=(a:string,b:string)=>a===b?0:a<b?-1:1;
function weight(v:string){
  let h=2166136261;
  for(let i=0;i<v.length;i++)h=Math.imul(h^v.charCodeAt(i),16777619);
  return (h>>>0)/4294967296;
}
export function selectSet(o:SetInput):SetChoice{
  const {anchor,direction:d,previous,played,pool}=o;
  const occupied=new Set([anchor,...played].map(songKey));
  const prohibitedArtists=new Set(o.skipped.map(artist).filter(Boolean));
  const previousKeys=new Set(previous.map(songKey));
  const byKey=new Map<string,Track>();
  for(const t of pool){
    const id=songKey(t);
    if(!occupied.has(id)&&!byKey.has(id))byKey.set(id,t);
  }
  const pins=new Map<number,Track>();
  let removedPins=0;
  const size=Math.max(0,Math.min(8-played.length,Math.trunc(o.count)));
  for(const [i,pin] of o.pins){
    if(i<played.length)continue;
    const row=byKey.get(songKey(pin));
    if(!row||i>=played.length+size||takeKey(row)!==takeKey(pin)){removedPins++;continue;}
    // Holding a take beats a softer preference, including a later steer.
    pins.set(i,row);byKey.delete(songKey(pin));
  }
  const sorted=[...byKey.values()].filter(t=>!d.avoid||!hasWords(t,d.avoid))
    .sort((a,b)=>cmp(songKey(a),songKey(b)));
  const tracks:Track[]=[];
  for(let offset=0;offset<size;offset++){
    const slot=offset+played.length,pin=pins.get(slot);
    if(pin){tracks.push(pin);continue;}
    const part=size===1?0:offset/(size-1);
    const near=d.arc==='close'||d.arc==='orbit'&&part<.26;
    const landing=d.arc==='orbit'&&size>=3&&part>=.84;
    const prev=tracks[offset-1]??anchor;
    const seen=[...played,...tracks];
    let best=-Infinity,index=-1;
    for(let i=0;i<sorted.length;i++){
      const t=sorted[i],who=artist(t);
      const repeat=who?seen.reduce((n,r)=>n+Number(artist(r)===who),0):0;
      const familiar=o.likes.has(songKey(t));
      let score=near?relation(anchor,t)*3+relation(prev,t)-repeat*3:
        landing?relation(anchor,t)*2+(familiar?27:0)-repeat*4:
        -(relation(anchor,t)+relation(prev,t))-repeat*8-(familiar?2:0);
      if(landing&&artist(prev)===who)score-=8;
      if(d.bias&&hasWords(t,d.bias))score+=80;
      if(t.durationSec>0&&!t.durationEstimated&&d.length!=='any'){
        score+=(d.length==='long'?1:-1)*Math.min(15,t.durationSec/32);
      }
      if(prohibitedArtists.has(who))score-=500;
      if(o.variation&&previousKeys.has(songKey(t)))score-=36;
      if(o.variation&&previous[offset]&&songKey(previous[offset])===songKey(t))score-=120;
      if(who&&artist(pins.get(slot+1)??anchor)===who&&pins.has(slot+1))score-=6;
      score+=weight(JSON.stringify([t.id,anchor.id,slot,o.variation]));
      if(score>best){best=score;index=i;}
    }
    if(index<0)break;
    tracks.push(sorted[index]);sorted.splice(index,1);
  }
  // Do not move a later pin to hide a hole caused by a hard exclusion.
  if([...pins.keys()].some(i=>i>=tracks.length+played.length))removedPins++;
  return {tracks,pins,removedPins,unmatched:!!d.bias&&!tracks.some(t=>hasWords(t,d.bias))};
}

/** A skip is one finite signal. It is NOT a dislike or a profile update.
 * Replace matching future artist slots only; never churn unrelated rows. */
export function reactToSkip(input:SetInput,skipped:Track){
  const who=artist(skipped);
  if(!who)return;
  const pins=new Map(input.pins);
  const old=input.previous;
  if(!old.some((t,i)=>artist(t)===who&&!pins.has(input.played.length+i)))return;
  old.forEach((t,i)=>{if(artist(t)!==who)pins.set(input.played.length+i,t);});
  const result=selectSet({...input,pins,variation:1});
  if(result.removedPins||result.tracks.length!==old.length)return;
  const avoided=new Set(input.skipped.map(artist));
  const keep=new Set(old.map(takeKey));
  const tracks=old.map((t,i)=>{
    const r=result.tracks[i];
    return artist(t)===who&&!input.pins.has(input.played.length+i)&&!avoided.has(artist(r))&&!keep.has(takeKey(r))?r:t;
  });
  return tracks.some((t,i)=>takeKey(t)!==takeKey(old[i]))?tracks:undefined;
}

export function whyThisTake(t:Track,anchor:Track,liked:boolean,d:SetDirection,vi:boolean){
  if(d.bias&&hasWords(t,d.bias))return (vi?'Theo ý bạn: ':'Your cue: ')+d.bias;
  if(same(t.album,anchor.album)&&same(t.artist,anchor.artist))return vi?'Cùng album':'Same album';
  if(same(t.artist,anchor.artist))return vi?'Cùng nghệ sĩ':'Same artist';
  if(same(t.genre,anchor.genre))return t.genre!;
  if(liked)return vi?'Bạn đã thích':'You liked this';
  if(artist(t)&&artist(anchor)!==artist(t))return vi?'Đổi nghệ sĩ':'Different artist';
  return vi?'Đổi không khí':'Change of scene';
}
