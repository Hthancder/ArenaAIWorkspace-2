import type {AlbumSummary,Track} from '../../types/music';
import type {DownloadIndex} from '../download/downloadRecord';
import {foldDeviceText} from '../search/deviceSearch';
import {albumsOf,type DeviceArtist} from './deviceArtists';

/** Keep the existing collection identity: release ID under an exact credit,
 * never a guessed title/artist/cover merge. All items come from the verified
 * device index and albums reuse the same release reader as the detail page. */
export type DeviceCollectionHit =
  | {kind:'artist'; key:string; artistKey:string; title:string; count:number; jacket:Track}
  | {kind:'album'; key:string; artistKey:string; albumId:string; title:string; artist:string;
    count:number; total?:number; year?:number; jacket:Track};

export function deviceCollectionIndex(artists:readonly DeviceArtist[],downloads:DownloadIndex) {
  const rows: {hit:DeviceCollectionHit; title:string; detail:string}[]=[];
  for(const credit of artists) {
    rows.push({
      hit:{kind:'artist',key:credit.key,artistKey:credit.key,title:credit.name,
        count:credit.works.length,jacket:credit.jacket},
      title:foldDeviceText(credit.name),detail:'',
    });
    for(const album of albumsOf(credit,downloads)) {
      const jacket=album.tracks.find(t=>t.artworkUrl)||album.tracks[0];
      if(!jacket)continue;
      const year=album.tracks[0].releaseYear;
      rows.push({
        hit:{kind:'album',key:JSON.stringify([credit.key,album.id]),artistKey:credit.key,
          albumId:album.id,title:album.title,artist:credit.name,count:album.tracks.length,
          total:album.trackCount,year:Number.isInteger(year)&&!!year&&year>=1000&&year<=9999&&
            album.tracks.every(t=>t.releaseYear===year)?year:undefined,jacket},
        title:foldDeviceText(album.title),detail:foldDeviceText(credit.name),
      });
    }
  }
  return rows;
}

export function matchDeviceCollections(rows:ReturnType<typeof deviceCollectionIndex>,query:string) {
  const q=foldDeviceText(query);
  if(!q)return [];
  const words=q.split(' ');
  const matches:{hit:DeviceCollectionHit;rank:number}[]=[];
  for(const {hit,title,detail} of rows) {
    const taken=words.filter(w=>title.includes(w));
    // A year can narrow a named release. Never surface an entire shelf
    // for a bare year, or treat an incomplete/conflicting year as proof.
    if(!taken.length || !words.every(w=>title.includes(w)||detail.includes(w)||
      (hit.kind==='album' && hit.year!==undefined && w===String(hit.year))))continue;
    // A credit-only query finds that artist, not every album they recorded.
    // It is still useful to search for an album title AND its credit.
    if(detail && taken.length<words.length && !taken.some(w=>!detail.includes(w)))continue;
    const rank=title===q?0:title.startsWith(q)?1:title.includes(q)?2:taken.length===words.length?3:4;
    matches.push({hit,rank});
  }
  return matches.sort((a,b)=>a.rank-b.rank||
    (a.hit.kind===b.hit.kind?0:a.hit.kind==='artist'?-1:1)).map(row=>row.hit);
}

/** Deduplicate only a proven full copy of the same Apple release. Counts on
 * partial or conflicting metadata aren't proof, nor are same-name releases. */
export function remainingCatalogueAlbums(albums:AlbumSummary[],local:readonly DeviceCollectionHit[]) {
  const completed=new Map<string,number>();
  for(const hit of local){
    if(hit.kind!=='album'||hit.jacket.source!=='itunes'||!hit.total||hit.count!==hit.total)continue;
    const prior=completed.get(hit.albumId);
    completed.set(hit.albumId,prior===undefined||prior===hit.count?hit.count:0);
  }
  if(!completed.size)return albums;
  return albums.filter(album=>!album.trackCount||completed.get(album.id)!==album.trackCount);
}
