import type {Playlist,Track} from '../../types/music';
type Outcome='started'|'failed'|'blocked'|'superseded';
export type LinkActionResult={kind:'played';title:string}|{kind:'playlist';playlist:Playlist}|{kind:'none';message:string};
/** Resolve metadata first; both consequential actions remain guarded at the action boundary.
 * The durable insert must run check() once again inside the playlist owner's transaction. */
export function linkActions(vi:boolean,active:()=>boolean,eligible:(t:Track)=>boolean,
 play:(t:Track)=>Promise<Outcome>,showPlayer:()=>void,
 insert:(name:string,tracks:Track[],description:string,cover:string|undefined,check:()=>boolean)=>Promise<Playlist|null>){
 const fail=(message:string):LinkActionResult=>({kind:'none',message});
 const stale=()=>fail(vi?'Yêu cầu đã thay đổi.':'The request changed.');
 return {
  async play(track:Track):Promise<LinkActionResult>{
   if(!active())return stale();
   if(!eligible(track))return fail(vi?'Bài này đã bị chặn.':'This track is blocked.');
   const outcome=await play(track);if(!active()||outcome==='superseded')return stale();
   if(outcome!=='started')return fail(outcome==='blocked'?(vi?'Không thể phát bài này lúc này.':'This track cannot play right now.'):(vi?'Không phát được bài. Bạn có thể thử lại.':'Playback failed. You can try again.'));
   showPlayer();return {kind:'played',title:track.title};
  },
  async save(name:string,rows:Track[],description:string,cover?:string):Promise<LinkActionResult>{
   if(!active())return stale();const safe=rows.filter(eligible);
   if(!safe.length)return fail(vi?'Không có bài nào phù hợp để lưu.':'No eligible songs to save.');
   const playlist=await insert(name,safe,description,cover,()=>active()&&safe.every(eligible));
   if(!active())return stale();
   return playlist?{kind:'playlist',playlist}:fail(vi?'Chưa lưu được playlist. Hãy thử lại.':'The playlist was not saved. Try again.');
  }
 };
}
