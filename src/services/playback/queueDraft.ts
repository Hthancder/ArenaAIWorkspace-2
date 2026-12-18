import type {Track} from '../../types/music';
import type {QueueAppendSnapshot} from './queueAppendReceipt';
import type {ShuffleRound} from './listeningOrder';
import {matchingDownload,samePinnedCopy,type DownloadIndex} from '../download/downloadRecord';
import {downloadPlaybackTrack} from '../download/downloadGroups';
import {privateDeviceTrack} from '../audio/devicePlayback';
import {editionKey} from './recordingIdentity';

export type DraftPlace='next'|'end';
export type DraftRow={id:string; track:Track; playlist?:string};
export type DraftAnchor=QueueAppendSnapshot & {shuffle:boolean;repeat:string};
export const MAX_DRAFT=50;
export type DraftStatus='saved'|'local'|'preview'|'online'|'missing'|'blocked'|'unsupported';

export const draftKey=(row:Track)=>editionKey(row);

/** Resolve a saved copy once, at selection. Never silently rebind a deleted/
 * re-downloaded file. Narrow other catalogue choices to exact adapters. */
export function draftTrack(track:Track,downloads:DownloadIndex):Track{
  const saved=matchingDownload(track,downloads);
  // A synthetic demo or another exact configured source may continue to use
  // its own adapter; a download must become a generation-pinned row.
  if(saved){
    const pinned=downloadPlaybackTrack(saved);
    if(pinned)return pinned;
  }
  if(track.source==='itunes'&&!saved&&/^itunes-\d+$/.test(track.id))return {...track,exactAppleRecording:true};
  return {...track};
}

export function draftStatus(track:Track,downloads:DownloadIndex,online:boolean,
    modules:Partial<Record<string,boolean>>,previews:boolean,local:boolean,blocked:boolean):DraftStatus{
  if(blocked)return 'blocked';
  if(track.savedAlbumAt!==undefined)return samePinnedCopy(track,downloads[track.id])?'saved':'missing';
  if(privateDeviceTrack(track))return local?'local':'missing';
  if(track.source==='synth'||track.synthPreset)return 'local';
  if(track.isLive)return 'unsupported';
  if(track.exactAppleRecording)return online&&modules.itunes&&previews?'preview':'missing';
  // These existing adapters consume a native ID or the recording's own
  // stream. Zing/general search can fall back to a different recording.
  const direct=(track.source==='audius'&&/^https?:\/\//i.test(track.streamUrl??''))||
    (track.source==='soundcloud'&&track.id.startsWith('sc-'))||
    (track.source==='bandcamp'&&track.id.startsWith('bc-'));
  if(direct)return online&&modules[track.source]!==false?'online':'missing';
  return 'unsupported';
}
export const canStageStatus=(s:DraftStatus)=>s==='saved'||s==='local'||s==='preview'||s==='online';

export function sameDraftAnchor(a:DraftAnchor,b:DraftAnchor){
  return a.queue===b.queue&&a.index===b.index&&a.token===b.token&&
    a.shuffle===b.shuffle&&a.repeat===b.repeat;
}
export function addDraftBatch(anchor:DraftAnchor,rows:readonly Track[],place:DraftPlace){
  if(!rows.length||!anchor.queue[anchor.index])return;
  const at=place==='next'?anchor.index+1:anchor.queue.length;
  return [...anchor.queue.slice(0,at),...rows,...anchor.queue.slice(at)];
}
export function undoDraftBatch(anchor:DraftAnchor,rows:readonly Track[],pending?:readonly number[]){
  const added=new Set(rows);
  if(!rows.length||added.size!==rows.length||!anchor.queue[anchor.index])return;
  const inRound=anchor.shuffle?new Set(pending??[]):undefined;
  let found=0;
  for(let i=0;i<anchor.queue.length;i++){
    if(!added.has(anchor.queue[i]))continue;
    if(i===anchor.index||(inRound?!inRound.has(i):i<anchor.index))return;
    found++;
  }
  if(found!==rows.length)return;
  return anchor.queue.filter(t=>!added.has(t));
}

/** Remap the physical list by occurrence, then place the added set as one
 * ordered batch in the actual shuffled lineup. Removal preserves old order. */
export function roundWithDraft(before:ShuffleRound,queue:readonly Track[],added:readonly Track[],place:DraftPlace):ShuffleRound{
  const slots=new Map(queue.map((row,i)=>[row,i]));
  const index=slots.get(before.queue[before.at])!;
  const missing=(i:number)=>slots.get(before.queue[i]);
  const remap=(items:number[])=>items.flatMap(i=>{const key=missing(i);return key===undefined?[]:[key]});
  const pins=added.map(t=>slots.get(t)!).filter(i=>i!==undefined);
  const pending=remap(before.pending);
  return {queue,at:index,bridge:before.bridge===undefined?undefined:missing(before.bridge),
    past:remap(before.past),pending:place==='next'?[...pins,...pending]:[...pending,...pins]};
}
