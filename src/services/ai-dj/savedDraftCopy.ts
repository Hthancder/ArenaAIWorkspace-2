// A local digest binds the exact public proposal to its Save receipt across restarts.
// No names, row IDs, route, grant or old selections are persisted in the transcript.
import {sha256Hex} from '../crypto/sha2';
import {AI_DJ_CATALOG_SOURCES} from './catalogSearch';
import type {Playlist,Track} from '../../types/music';
import {exactReceiptRow,type ChatPlaylistReceipt} from './chatPlaylistReceipt';
export interface SavedDraftCopy {
  readonly receipt:ChatPlaylistReceipt; readonly name:string; readonly tracks:readonly Track[];
  readonly authority:string; readonly recipient:string;
}
export function publicCopyDigest(receipt:ChatPlaylistReceipt,name:string,tracks:readonly Track[]):string|undefined{
  if(!tracks.length||tracks.length>40||tracks.length!==receipt.count||typeof name!=='string'||!name||name.length>80||
     !tracks.every(t=>t&&typeof t.title==='string'&&typeof t.id==='string'&&t.id&&AI_DJ_CATALOG_SOURCES.some(s=>s===t.source)))return;
  const bytes=JSON.stringify(['holysic:public-draft-copy:1',receipt.id,receipt.createdAt,receipt.count,name,tracks]);
  return bytes.length<=128_000?'v1:'+sha256Hex(bytes):undefined;
}
export function publicCopyRow(r:ChatPlaylistReceipt,rows:readonly Playlist[]):Playlist|undefined{
  if(r.status!=='saved'||!r.publicCopyV1)return;
  try{const p=exactReceiptRow(r,rows);
    if(p&&p.updatedAt===r.createdAt&&Array.isArray(p.tracks)&&JSON.stringify(p.trackIds)===JSON.stringify(p.tracks.map(t=>t.id))&&
       publicCopyDigest(r,p.name,p.tracks)===r.publicCopyV1)return p;
  }catch{/* Local records may be incomplete or unreadable. */}
}
export function savedCopyMatches(proof:SavedDraftCopy,rows:readonly Playlist[]):boolean{
  try{
    const p=publicCopyRow(proof.receipt,rows);
    return !!p&&p.name===proof.name&&p.updatedAt===p.createdAt&&p.tracks.length===proof.receipt.count&&
      JSON.stringify(p.tracks)===JSON.stringify(proof.tracks)&&
      JSON.stringify(p.trackIds)===JSON.stringify(proof.tracks.map(t=>t.id));
  }catch{return false;}
}
