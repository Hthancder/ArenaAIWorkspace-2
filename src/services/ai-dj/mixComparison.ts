import type {Track} from '../../types/music';
import {aiDjTrackIdentity} from './curate';
import {countAiDjArtists} from './insight';

export type MixChoice={tracks:Track[];changed:number[];artistsA:number;artistsB:number};
const artist=(t:Track)=>(t.artists?.[0]||t.artist||'').normalize('NFKC').trim().toLowerCase();
export function compareVerifiedMix(a:readonly Track[],reserve:readonly Track[],locked:ReadonlySet<number>,removed:ReadonlySet<string>):MixChoice {
  // The caller passes only candidates which still pass *all* hard filters. Never requeries.
  // Originals cannot be recycled into a different slot. A reserve is used only once.
  const originals=new Set(a.map(aiDjTrackIdentity)),seen=new Set(originals),pool:Track[]=[];
  for(const track of reserve){const key=aiDjTrackIdentity(track);if(!seen.has(key)&&!removed.has(key)){pool.push(track);seen.add(key);}}
  const nByArtist=new Map<string,number>();const update=(t:Track,by:number)=>{const k=artist(t);if(k)nByArtist.set(k,(nByArtist.get(k)??0)+by);};
  a.forEach(t=>update(t,1));
  const b=[...a],changed:number[]=[];
  // Replace over-represented artists before one-off artists. For equivalent eligible candidates preserve the curator's ordering.
  const editable=a.map((_,i)=>i).filter(i=>!locked.has(i)).sort((i,j)=>(nByArtist.get(artist(a[j]))??0)-(nByArtist.get(artist(a[i]))??0)||i-j);
  for(const i of editable){
    if(!pool.length)break;
    update(a[i],-1);
    const score=(t:Track)=>{const k=artist(t);return !k?10000:(nByArtist.get(k)??0)*10+Number(k===artist(a[i]));};
    let best=0;for(let j=1;j<pool.length;j++)if(score(pool[j])<score(pool[best]))best=j;
    const selected=pool.splice(best,1)[0];b[i]=selected;update(selected,1);changed.push(i);
  }
  return {tracks:b,changed:changed.sort((x,y)=>x-y),artistsA:countAiDjArtists(a),artistsB:countAiDjArtists(b)};
}
