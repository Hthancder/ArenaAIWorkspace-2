// A short-lived read receipt: category permission alone does not prove that a
// recording is still in the particular collection the listener asked about.
// Snapshot the disclosed recordings only. No Track, URL or proof is persisted.
import type { Playlist, Track } from '../../types/music';
import type { AiDjSavedCollectionResult } from './savedCollection';

type View={likedTracks:readonly Track[];playlists:readonly Playlist[];isBlocked:(track:Track)=>boolean};
type Source={id?:string;name?:string;created?:number;rows:readonly {id:string;edition:string}[]};
export type PrimaryLibrary=(likes:boolean,lists:boolean)=>Promise<()=>View>;
const edition=(t:Track)=>JSON.stringify([t.id,t.source,t.localIdentity,t.title,t.artist,t.artists,t.artistId,
  t.album,t.albumId,t.isrc,t.durationSec,!!t.durationEstimated,!!t.isLive]);

function matches(s:Source,view:View) {
  let tracks=view.likedTracks;
  if(s.id!==undefined){
    const all=view.playlists.filter(p=>p.id===s.id),p=all[0];
    if(all.length!==1||p.isSystem||p.createdAt!==s.created||p.name!==s.name)return false;
    tracks=p.tracks;
  }
  const recorded=new Map(s.rows.map(r=>[r.id,r.edition])), found=new Set<string>();
  for(const track of tracks){
    if(!recorded.has(track.id))continue;
    if(edition(track)!==recorded.get(track.id)||view.isBlocked(track))return false;
    found.add(track.id);
  }
  return found.size===recorded.size;
}

export function createLibraryRead(live:()=>View,primary:PrimaryLibrary){
  const sources:Source[]=[];
  let expired=false, snapshot:(()=>View)|undefined;
  const reject=():never=>{expired=true;throw {code:'cancelled'};};
  function current(){
    if(expired)return false;
    if(!sources.length)return true;
    try{
      const visible=live(), stored=snapshot?.();
      if(stored&&sources.every(s=>matches(s,visible)&&matches(s,stored)))return true;
    }catch{/* A missing or unreadable primary cannot authorize a new transfer. */}
    expired=true;return false;
  }
  async function verify(){
    if(expired)reject();
    if(!sources.length)return;
    try{
      snapshot=await primary(sources.some(s=>s.id===undefined),sources.some(s=>s.id!==undefined));
      if(!current())reject();
    }catch{reject();}
  }
  async function capture(result:AiDjSavedCollectionResult){
    if(!result.tracks.length)return;
    const rows=result.tracks.map(t=>({id:t.id,edition:edition(t)}));
    if(result.origin?.collection==='liked')sources.push({rows});
    else if(result.origin?.collection==='playlist'){
      const id=result.origin.playlistId,p=live().playlists.find(list=>list.id===id);
      if(!p||!id||!p.name||!Number.isSafeInteger(p.createdAt))return reject();
      sources.push({id,name:p.name,created:p.createdAt,rows});
    }else return reject();
    await verify();
  }
  return {
    verify,current,capture,
    // Copy the previous card's exact origins, not a by-ID union or a
    // reference to an older turn's full transcript.
    async reuse(previous:{readonly sources:readonly Source[];current:()=>boolean}|undefined){
      if(!previous||!previous.sources.length||!previous.current())return reject();
      for(const s of previous.sources)if(!sources.includes(s))sources.push(s);
      await verify();
    },
    get sources():readonly Source[]{return sources;},
    get active(){return sources.length!==0;},
    get stale(){return expired;},
  };
}
export type DjLibraryRead=ReturnType<typeof createLibraryRead>;
