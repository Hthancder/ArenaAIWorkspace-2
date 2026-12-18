import type {DownloadedTrackMeta,Track} from '../../types/music';
import {deviceArtwork} from '../audio/devicePlayback';
import {verifiedDiscOrder} from '../home/savedAlbum';
import {creditKey} from '../library/deviceArtists';
import {foldDeviceText} from '../search/deviceSearch';
import {samePinnedCopy} from './downloadRecord';

export type DownloadGroupMode='folder'|'artist'|'album'|'none';
type GroupKind='all'|'folder'|'artist'|'album'|'unknown-album';
export type DownloadSection={
  key:string; kind:GroupKind; title:string; detail?:string; folder?:string;
  items:DownloadedTrackMeta[]; play:DownloadedTrackMeta[]; discOrder?:boolean;
};

const tidy=(s?:string)=>s?.normalize('NFC').replace(/\s+/g,' ').trim()||'';
const yearOf=(t:Track)=>Number.isInteger(t.releaseYear)&&t.releaseYear!>=1000&&t.releaseYear!<=9999
  ?t.releaseYear:undefined;
const sourceNames:Partial<Record<Track['source'],string>>={
  itunes:'Apple Music',innertube:'YouTube',invidious:'YouTube',monochrome:'TIDAL',zing:'Zing MP3',
  jiosaavn:'JioSaavn',soundcloud:'SoundCloud',audius:'Audius',deezer:'Deezer',bandcamp:'Bandcamp',
};

function bucket(d:DownloadedTrackMeta,by:DownloadGroupMode,vi:boolean) {
  const t=d.track;
  if(by==='none')return {key:'all',kind:'all' as const,title:''};
  if(by==='folder')return {
    key:JSON.stringify(['folder',d.folder||null]),kind:'folder' as const,folder:d.folder||undefined,
    title:d.folder||(vi?'Chưa xếp thư mục':'Not in a folder'),
  };
  if(by==='artist')return {
    key:tidy(t.artist)?JSON.stringify(['artist',creditKey(t)]):'unknown-artist',
    kind:'artist' as const,title:tidy(t.artist)||(vi?'Chưa rõ nghệ sĩ':'Unknown artist'),
  };
  const id=tidy(t.albumId);
  if(id&&!t.isLive&&!t.exactAppleRecording)return {
    key:JSON.stringify(['album',t.source,id]),kind:'album' as const,
    title:tidy(t.album)||(vi?'Album chưa có tên':'Untitled album'),
  };
  // A matching title, year or artist isn't evidence of a particular release.
  // Keep those songs browseable, but don't present the bucket as one album.
  return {key:'unknown-album',kind:'unknown-album' as const,
    title:vi?'Chưa rõ ấn bản':'Unverified releases'};
}

/** Build identity and readable labels from the full list, then project a
 * query. Searching cannot relabel surviving same-title editions or expand
 * what the current section play/check actions include. */
export function groupDownloads(rows:readonly DownloadedTrackMeta[],by:DownloadGroupMode,vi:boolean,discOrder=true):DownloadSection[]{
  const grouped=new Map<string,DownloadSection>();
  for(const row of rows){
    const b=bucket(row,by,vi);
    const old=grouped.get(b.key);
    if(old)old.items.push(row);
    else grouped.set(b.key,{...b,items:[row],play:[]});
  }
  const groups=[...grouped.values()];
  const editions=new Map<string,DownloadSection[]>();
  for(const g of groups){
    g.play=g.items;
    if(g.kind==='album'){
      const order=discOrder?verifiedDiscOrder(g.items,d=>d.track):undefined;
      if(order){g.items=order;g.play=order;g.discOrder=true;}
      const names=[...new Set(g.items.map(d=>tidy(d.track.artist)).filter(Boolean))];
      const year=yearOf(g.items[0].track);
      g.detail=[
        names.length===1?names[0]:names.length>1?(vi?'Nhiều nghệ sĩ':'Various artists'):null,
        year!==undefined&&g.items.every(d=>yearOf(d.track)===year)?year:null,
      ].filter(Boolean).join(' · ');
    }
    if(g.kind==='unknown-album')g.detail=vi?'Chưa có mã album · Chọn từng bài':'No release ID · Choose individual tracks';
    if(g.kind==='album'||g.kind==='artist'){
      const k=JSON.stringify([g.kind,foldDeviceText(g.title)]);
      const same=editions.get(k)??[];
      same.push(g);
      editions.set(k,same);
    }
  }
  for(const sameName of editions.values()){
    if(sameName.length<2)continue;
    const sameLabel=new Map<string,DownloadSection[]>();
    for(const g of sameName){
      const t=g.items[0].track;
      const source=sourceNames[t.source];
      const sample=g.kind==='artist'?tidy(t.album):undefined;
      g.detail=[g.detail,sample,source].filter(Boolean).join(' · ');
      const group=sameLabel.get(g.detail)??[];
      group.push(g);
      sameLabel.set(g.detail,group);
    }
    for(const tied of sameLabel.values()){
      if(tied.length<2)continue;
      tied.sort((a,b)=>a.key.localeCompare(b.key));
      for(const [i,g] of tied.entries())g.detail=[g.detail,vi?`Bản ${i+1}`:`Edition ${i+1}`].filter(Boolean).join(' · ');
    }
  }
  return groups.sort((a,b)=>{
    const other=(g:DownloadSection)=>g.kind==='unknown-album'||g.kind==='folder'&&!g.folder?1:0;
    return other(a)-other(b)||a.title.localeCompare(b.title)||String(a.detail??'').localeCompare(String(b.detail??''));
  });
}

export function visibleDownloadGroups(groups:DownloadSection[],results:readonly DownloadedTrackMeta[]){
  const visible=new Set(results);
  return groups.flatMap(g=>{
    const items=g.items.filter(d=>visible.has(d));
    if(!items.length)return [];
    const play=g.play.filter(d=>visible.has(d));
    return [{...g,items,play}];
  });
}

/** Direct playback in Downloads is about this physical copy, not a new
 * resolution of the catalogue track when it vanishes or is replaced. */
export function downloadPlaybackTrack(row:DownloadedTrackMeta):Track|undefined {
  const t={...row.track,savedAlbumAt:row.downloadedAt,
    artworkUrl:deviceArtwork(row.track,row.artworkLocalUri)};
  if(!samePinnedCopy(t,row))return undefined;
  delete t.streamUrl;
  delete t.synthPreset;
  return t;
}
