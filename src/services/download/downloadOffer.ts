import type {Track} from '../../types/music';
import {privateDeviceTrack} from '../audio/devicePlayback';

/** Plan only: scope is the displayed order, and eligibility is evaluated before the offer cap. */
export function downloadOffer(rows:readonly Track[],downloads:Readonly<Record<string,unknown>>,active:Readonly<Record<string,boolean>>,limit=50){
  const seen=new Set<string>(),tracks:Track[]=[];
  let remaining=0,device=0,live=0,running=0,stored=0;
  for(const track of rows){
    if(seen.has(track.id))continue;
    seen.add(track.id);
    if(privateDeviceTrack(track)){device++;continue;}
    if(track.isLive){live++;continue;}
    if(downloads[track.id]){stored++;continue;}
    if(active[track.id]){running++;continue;}
    remaining++;
    if(tracks.length<limit)tracks.push(track);
  }
  return {tracks,remaining,device,live,running,stored,unique:seen.size};
}
export function downloadOfferLabel(offer:ReturnType<typeof downloadOffer>,vi:boolean,filtered=false){
  const {tracks,remaining,device,live,running,stored,unique}=offer;
  if(remaining){
    const n=tracks.length===remaining ? String(remaining) : (vi?tracks.length+'/'+remaining:tracks.length+' of '+remaining);
    return vi?'Tải '+n+' bài'+(filtered?' khớp bộ lọc':''):'Download '+n+(filtered?' matching':'')+(remaining===1?' song':' songs');
  }
  if(!unique)return vi?'Không có bài phù hợp':'No matching songs';
  if(running)return vi?'Không còn bài để thêm · '+running+' đang tải':'Nothing to add · '+running+' downloading';
  if(stored===unique)return vi?'Đã tải tất cả':'All downloaded';
  if(device===unique)return vi?'Các bài đã có trên thiết bị':'Songs already on this device';
  if(live===unique)return vi?'Không thể tải đài trực tiếp':'Live stations cannot be downloaded';
  return vi?'Không còn bài có thể tải':'No remaining eligible downloads';
}
