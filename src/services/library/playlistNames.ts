import type {Playlist} from '../../types/music';

type Parts={prefix:string;tail:string};
/** Only a distinction the listener explicitly wrote, and only when the
 * prefix is shared by different tails. All search, keys and stored names
 * remain unchanged. */
export function playlistTitleQualifiers(rows:readonly Pick<Playlist,'id'|'name'>[]):Map<string,Parts>{
  const names=new Map<string,Parts>();
  const groups=new Map<string,{id:string;tail:string}[]>();
  for(const {id,name} of rows){
    const at=name.lastIndexOf(' · ');
    if(at<23)continue;
    const prefix=name.slice(0,at),tail=name.slice(at+3);
    if(!tail||tail.length>36)continue;
    const group=groups.get(prefix)??[];
    group.push({id,tail});groups.set(prefix,group);
  }
  for(const [prefix,group] of groups)
    if(new Set(group.map(e=>e.tail)).size>1)
      for(const {id,tail} of group)names.set(id,{prefix,tail});
  return names;
}
