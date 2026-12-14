import type { Playlist } from '../../types/music';
import { isSourceDoor, type HomeLayout } from './homeLayout';

export type PlaylistDoor = `playlist:${string}`;
export const playlistDoor = (id:string):PlaylistDoor=>`playlist:${id}`;
export function isPlaylistDoor(id:string):id is PlaylistDoor{
  return id.startsWith('playlist:') && isSourceDoor(id);
}
export function pinChoices(rows:Playlist[],vi:boolean){
  const counts=new Map<string,number>();
  const titles=new Map<string,number>();
  const title=(p:Playlist)=>p.name.normalize().trim().toLowerCase();
  for(const p of rows){
    counts.set(p.id,(counts.get(p.id)??0)+1);
    titles.set(title(p),(titles.get(title(p))??0)+1);
  }
  const result=new Map<PlaylistDoor,string>();
  const seen=new Map<string,number>();
  for(const p of rows){
    const id=playlistDoor(p.id);
    if(!isPlaylistDoor(id) || counts.get(p.id)!==1)continue;
    const name=title(p);
    if(titles.get(name)===1){result.set(id,p.name);continue;}
    const n=(seen.get(name)??0)+1;
    seen.set(name,n);
    const first=p.tracks[0]?.title;
    result.set(id,[p.name,'#'+n,p.creator,p.tracks.length+(vi?' bài':' tracks'),first].filter(Boolean).join(' · '));
  }
  return result;
}

// The original slot must still be missing. Never append, merge or match by name.
export function repairPin(layout:HomeLayout,slot:number,old:PlaylistDoor,
  next:PlaylistDoor|null,rows:Playlist[]):HomeLayout|null {
  if(layout.doors[slot]!==old || rows.some(p=>playlistDoor(p.id)===old))return null;
  if(next && (!isPlaylistDoor(next) || layout.doors.includes(next) ||
    rows.filter(p=>playlistDoor(p.id)===next).length!==1))return null;
  const doors=layout.doors.slice();
  if(next)doors[slot]=next;
  else doors.splice(slot,1);
  return {...layout,doors};
}
