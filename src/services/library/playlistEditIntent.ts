import type {Playlist,Track} from '../../types/music';
export type PlaylistPatch={name?:string; description?:string; coverUrl?:string|null; tracks?:Track[]; creator?:string|null};
/** Apply only fields the editor changed. Caller commits this candidate against the opening
 * snapshot through the playlist owner; unrelated fields from other tabs stay untouched. */
export function editedPlaylist(base:Playlist,patch:PlaylistPatch,now:number):Playlist {
 const row={...base,updatedAt:now};
 if(patch.name!==undefined)row.name=patch.name.trim()||base.name;
 if(patch.description!==undefined)row.description=patch.description.trim()||undefined;
 if(patch.coverUrl!==undefined)row.coverUrl=patch.coverUrl||undefined;
 if(patch.creator!==undefined)row.creator=patch.creator?.trim()||undefined;
 if(patch.tracks!==undefined){row.tracks=patch.tracks;row.trackIds=patch.tracks.map(t=>t.id);}
 return row;
}
export function uniqueAdditions(existing:readonly string[],tracks:readonly Track[]){
 const seen=new Set(existing);return tracks.filter(t=>!!t?.id&&!seen.has(t.id)&&!!seen.add(t.id));
}
