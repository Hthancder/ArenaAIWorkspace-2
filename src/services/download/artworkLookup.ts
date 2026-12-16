import type {DownloadIndex} from './downloadRecord';

// A previous Documents container or an expired Web blob is not the cover
// itself. An exact recording ID can recover this copy; filenames, artists
// and titles cannot. Explicit custom artwork is not a generated download.
export const downloadArtworkPath=(s:string)=>/^file:\/\//i.test(s)&&s.includes('/holysic-offline/');
export function artworkLookup(downloads:DownloadIndex,online:boolean,normalize:(s?:string)=>string){
  const local=new Map<string,string>();
  const add=(key:string,uri:string)=>{
    const old=local.get(key);
    local.set(key,old===undefined||old===uri?uri:'');
  };
  for(const m of Object.values(downloads)){
    if(!m.artworkLocalUri)continue;
    const src=normalize(m.track.artworkUrl);
    if(/^https?:\/\//i.test(src))add(src,m.artworkLocalUri);
    add(m.artworkLocalUri,m.artworkLocalUri);
  }
  return (raw:string,id?:string)=>{
    const file=downloadArtworkPath(raw),blob=/^blob:/i.test(raw),remote=/^https?:\/\//i.test(raw);
    if(!file&&/^(file:|content:|data:)/i.test(raw))return raw; // custom user override
    const row=id&&Object.prototype.hasOwnProperty.call(downloads,id)?downloads[id]:undefined;
    if(row?.artworkLocalUri&&(!raw||file||blob||
       (remote&&(!online||normalize(row.track.artworkUrl)===raw))))return row.artworkLocalUri;
    if(file)return local.get(raw)||'';
    if(remote)return local.get(raw)||(online?raw:'');
    return raw; // non-download blob is allowed; display-time failure falls back
  };
}
