// Music videos: find the official video for a song and a stream the iPhone can decode.
//
//   findMusicVideo(track)      → YouTube video id (InnerTube search, Piped fallback), cached
//   setMvChoice(track, …)      → the user's own pick for a song (another video / no video /
//                                automatic again); it beats the search, always
//   searchMvCandidates(track)  → the videos to choose from, best match first
//   resolveVideoStream(id, h)  → H.264 MP4 (video-only, hardware decoded) ≤ h, or the HLS master,
//                                range-probed like the audio links; Piped / Invidious as fallbacks
//
// The picture is always played muted next to the audio engine (EQ, lock screen and gapless keep
// working); "Tiếng từ video" makes the audio come from the same video so both stay in sync.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Track } from '../../types/music';
import {privateDeviceTrack} from '../audio/devicePlayback';
import {discoverVideos, suitable, type MatchIssue, type MvCandidate} from './mvDiscovery';
export {scoreVideo, type MvCandidate} from './mvDiscovery';
import {
  fetchInnerTubePlayer,
  fetchTimeout,
  PIPED_INSTANCES,
  probeMediaUrl,
  searchYouTubeVideos,
  type YouTubeVideoHit,
} from '../providers/innertubeProvider';
import {
  invidiousAbs,
  invidiousInstances,
  markInvidiousGood,
  servedAt,
} from '../providers/invidiousProvider';

export interface VideoStream {
  url: string;
  headers?: Record<string, string>;
  height: number;
  /** "720p · H.264 · YouTube visionOS" */
  label: string;
  isHls: boolean;
  /** file size when the host says (InnerTube): lets a save fetch it in ranged chunks */
  bytes?: number;
}

const CACHE_KEY = '@holysic/mv_ids_v1';
// A failed search, weak shortlist or transient empty response is not a
// permanent decision. Ignore legacy 12-hour negative entries at read time.
type CacheEntry = { id: string | null; at: number };
let cache: Record<string, CacheEntry> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let opening:Promise<void>|undefined;

async function readMap<T>(key:string):Promise<Record<string,T>> {
  try {
    const value=JSON.parse((await AsyncStorage.getItem(key)) || '{}');
    if (value && typeof value==='object' && !Array.isArray(value)) return value;
  } catch { /* a lookup can still work without storage */ }
  return {};
}

async function loadCache() {
  // A late warm-up must not overwrite a pick made from the first open sheet.
  opening ??= Promise.all([readMap<CacheEntry>(CACHE_KEY),readMap<MvPick>(PICKS_KEY)])
    .then(([ids,manual])=>{cache=ids;picks=manual});
  await opening;
  return cache!;
}

// ── the user's own choice per song ("this video" / "no video"), kept until changed ──
const PICKS_KEY = '@holysic/mv_picks_v1';
export interface MvPick {
  /** the chosen video (null = the song has no music video) */
  id: string | null;
  at: number;
  /** shown in the picker: what was chosen */
  title?: string;
  channel?: string;
  /** Explicitly chosen from the files on this device, not an online quality request. */
  preferSaved?: true;
}
let picks: Record<string, MvPick> | null = null;
const pickSubs = new Set<(trackId:string) => void>();
let pendingPick=Promise.resolve();

/** a song that is itself a video (Search › Video MV): its video is the song, nothing to pick */
export const isVideoSong = (track: Pick<Track, 'id'>) => track.id.startsWith('ytv-');

/** the user's pick for a song: a video id, null = "no video", undefined = automatic */
export function mvChoiceOf(track: Pick<Track, 'id'>): MvPick | undefined {
  if (isVideoSong(track)) return undefined;
  return picks && Object.prototype.hasOwnProperty.call(picks,track.id) ? picks[track.id] : undefined;
}

/** choose the song's video: a video, `null` (it has none) or 'auto' (search again by itself) */
export async function setMvChoice(
  track: Pick<Track, 'id'>,
  pick: { id: string; title?: string; channel?: string; preferSaved?:true } | null | 'auto'
): Promise<void> {
  const run=pendingPick.then(async()=>{
    const c=await loadCache();
    const p={...picks};
    if (pick === 'auto') delete p[track.id];
    else p[track.id] = pick
      ? { id: pick.id, at: Date.now(), title: pick.title, channel: pick.channel,
          ...(pick.preferSaved?{preferSaved:true}:null) }
      : { id: null, at: Date.now() };
    const next=Object.fromEntries(Object.entries(p).sort((a,b)=>b[1].at-a[1].at).slice(0,1500));
    const raw=JSON.stringify(next);
    await AsyncStorage.setItem(PICKS_KEY,raw);
    if (await AsyncStorage.getItem(PICKS_KEY)!==raw) throw Error('Video choice not stored');
    picks=next;
    if (pick==='auto') {delete c[track.id];saveCache();}
    shortlists.delete(track.id);
    pickSubs.forEach(f=>f(track.id));
  });
  pendingPick=run.catch(()=>{});
  return run;
}

export const MvPicks = {
  forVideo(videoId:string) {
    if(!picks)return [];
    return Object.keys(picks).filter(id=>picks![id]?.id===videoId);
  },
  subscribe(f: (trackId:string) => void) {
    pickSubs.add(f);
    return () => {
      pickSubs.delete(f);
    };
  },
};
function saveCache() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!cache) return;
    // keep it small: newest 600
    const entries = Object.entries(cache)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 600);
    cache = Object.fromEntries(entries);
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(cache)).catch(() => {});
  }, 800);
}

export function peekMusicVideo(track: Track): string | null | undefined {
  const pick=mvChoiceOf(track);
  if (pick) return pick.id;
  if (privateDeviceTrack(track)) return;
  return track.mvId || cache?.[track.id]?.id || undefined;
}

export const warmVideoCache = () => loadCache().then(() => undefined);

// One short-lived chooser shortlist per recently inspected song. Never
// share a list by title: a studio release and a concert can have both the
// same title and the same credits. No directory names or local file tags.
type List = {signature:string;at:number;items: MvCandidate[]};
const shortlists=new Map<string,List>();
const signature=(t:Track)=>JSON.stringify([t.source,t.artist,t.artists,t.title,t.durationSec]);
const discovery=new Map<string,Promise<MvCandidate[]>>();

function automatic(track:Track) {
  const identity=JSON.stringify([track.id,signature(track)]);
  let pending=discovery.get(identity);
  if(!pending) {
    pending=discoverVideos(track,undefined,searchYouTubeVideos,true)
      .finally(()=>discovery.delete(identity));
    discovery.set(identity,pending);
  }
  return pending;
}

type Match = {id:string|null; issue?:MatchIssue};
export async function matchMusicVideo(track:Track,opts?:{fresh?:boolean}):Promise<Match> {
  if(isVideoSong(track)&&track.mvId)return {id:track.mvId};
  if(track.isLive||track.source==='radio'||track.source==='synth')return {id:null,issue:'unsupported'};
  await loadCache();
  const pick=mvChoiceOf(track);
  if (pick) return pick.id ? {id:pick.id} : {id:null,issue:'declined'};
  if (privateDeviceTrack(track)) return {id:null,issue:'private'};
  if (track.mvId) return {id:track.mvId};
  const hit=cache?.[track.id]?.id;
  if(hit&&!opts?.fresh)return {id:hit};
  const list=await automatic(track);
  // A user decision made during a slow search wins even for a pending save.
  const newest=mvChoiceOf(track);
  if (newest) return newest.id ? {id:newest.id} : {id:null,issue:'declined'};
  if (!list.length) return {id:null,issue:'unknown'};
  if (!suitable(list[0])) {
    shortlists.set(track.id,{signature:signature(track),at:Date.now(),items:list});
    if(shortlists.size>6)shortlists.delete(shortlists.keys().next().value!);
    return {id:null,issue:'choice'};
  }
  const id=list[0].hit.videoId;
  if(cache){cache[track.id]={id,at:Date.now()};saveCache()}
  shortlists.delete(track.id);
  return {id};
}

export async function findMusicVideo(track:Track,opts?:{fresh?:boolean}):Promise<string|null> {
  return (await matchMusicVideo(track,opts)).id;
}

export async function searchMvCandidates(track:Track,query?:string,fresh=false):Promise<MvCandidate[]> {
  if(!query?.trim()){
    if(privateDeviceTrack(track))return [];
    const found=shortlists.get(track.id);
    if(!fresh&&found&&signature(track)===found.signature&&Date.now()-found.at<90_000)return found.items;
  }
  return discoverVideos(track,query,searchYouTubeVideos);
}

/** a YouTube link (watch, youtu.be, shorts, music, embed, live) or a bare id → the video id */
export function parseYouTubeId(text: string): string | null {
  const t = text.trim();
  // a bare id: 11 characters with a digit, - or _ in them (not a typed 11-letter word)
  if (/^[A-Za-z0-9_-]{11}$/.test(t) && /[0-9_-]/.test(t)) return t;
  const m =
    t.match(
      /(?:youtube\.com|youtube-nocookie\.com)\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|v\/)([A-Za-z0-9_-]{11})/i
    ) || t.match(/youtu\.be\/([A-Za-z0-9_-]{11})/i);
  return m ? m[1] : null;
}

const streamCache = new Map<string, { s: VideoStream; at: number }>();

/** A stream for the picture, ≤ maxHeight. Links expire after a few hours: cached for 1 h. */
export async function resolveVideoStream(
  videoId: string,
  maxHeight = 720,
  fresh = false
): Promise<VideoStream | null> {
  const key = `${videoId}@${maxHeight}`;
  const memo = streamCache.get(key);
  if (!fresh && memo && Date.now() - memo.at < 3600_000) return memo.s;
  const s =
    (await fromInnerTube(videoId, maxHeight)) ||
    (await fromPiped(videoId, maxHeight)) ||
    (await fromInvidious(videoId, maxHeight));
  if (s) streamCache.set(key, { s, at: Date.now() });
  return s;
}

const isAvc = (mime: string) => /video\/mp4/i.test(mime) && /avc1/i.test(mime);

async function fromInnerTube(videoId: string, maxH: number): Promise<VideoStream | null> {
  const res = await fetchInnerTubePlayer(videoId);
  if (!res) return null;
  const headers = { 'User-Agent': res.userAgent, Accept: '*/*' };
  const fmts: any[] = res.data?.streamingData?.adaptiveFormats || [];
  const vids = fmts
    .filter((f) => f?.url && isAvc(String(f.mimeType || '')) && Number(f.height) > 0)
    .filter((f) => Number(f.height) <= maxH)
    .sort((a, b) => Number(b.height) - Number(a.height) || Number(b.fps) - Number(a.fps));
  for (const f of vids.slice(0, 3)) {
    if (await probeMediaUrl(f.url, headers, Number(f.contentLength) || undefined)) {
      return {
        url: f.url,
        headers,
        height: Number(f.height),
        label: `${f.height}p · H.264 · YouTube ${res.client}`,
        isHls: false,
        bytes: Number(f.contentLength) || undefined,
      };
    }
  }
  const hls = res.data?.streamingData?.hlsManifestUrl;
  if (hls)
    return { url: hls, headers, height: maxH, label: `HLS · YouTube ${res.client}`, isHls: true };
  return null;
}

async function fromPiped(videoId: string, maxH: number): Promise<VideoStream | null> {
  for (const base of PIPED_INSTANCES) {
    try {
      const res = await fetchTimeout(`${base}/streams/${videoId}`, {}, 4000);
      if (!res.ok) continue;
      const data = await res.json();
      const list: any[] = data?.videoStreams || [];
      const h = (v: any) =>
        Number(String(v?.quality || '').match(/(\d+)p/)?.[1]) || Number(v?.height) || 0;
      // web plays anything; iOS wants H.264 in MP4
      const ok = list
        .filter((v) => v?.url && h(v) > 0 && h(v) <= maxH)
        .filter((v) =>
          Platform.OS === 'web'
            ? true
            : isAvc(`${v.mimeType} ${v.codec}`) || /mp4/i.test(v.format || '')
        )
        .sort((a, b) => h(b) - h(a));
      const pick = ok[0];
      if (pick)
        return { url: pick.url, height: h(pick), label: `${h(pick)}p · Piped`, isHls: false };
      if (data?.hls) return { url: data.hls, height: maxH, label: 'HLS · Piped', isHls: true };
    } catch {
      // next instance
    }
  }
  return null;
}

async function fromInvidious(videoId: string, maxH: number): Promise<VideoStream | null> {
  for (const base of await invidiousInstances()) {
    try {
      const res = await fetchTimeout(`${base}/api/v1/videos/${videoId}?local=true`, {}, 4000);
      if (!res.ok) continue;
      const data = await res.json();
      const h = (v: any) =>
        Number(String(v?.resolution || v?.qualityLabel || '').match(/(\d+)p/)?.[1]) || 0;
      const abs = (u: string) => invidiousAbs(base, u);
      const adaptive = ((data?.adaptiveFormats || []) as any[])
        .filter((v) => v?.url && isAvc(String(v.type || '')) && h(v) > 0 && h(v) <= maxH)
        .sort((a, b) => h(b) - h(a));
      const muxed = ((data?.formatStreams || []) as any[]).filter((v) =>
        v?.url && h(v) <= maxH && (h(v) > 0 || maxH >= 360));
      // the player route first (reaches invidious-companion), then the API's proxied link
      for (const pick of [adaptive[0], muxed[muxed.length - 1]].filter(Boolean)) {
        const tries = [
          ...(pick.itag
            ? [`${base}/latest_version?id=${videoId}&itag=${pick.itag}&local=true`]
            : []),
          abs(pick.url),
        ];
        for (const u of tries) {
          const url = await servedAt(u, Number(pick.clen) || undefined);
          if (!url) continue;
          markInvidiousGood(base);
          return {
            url,
            height: h(pick) || 360,
            label: `${h(pick) || 360}p · Invidious`,
            isHls: false,
          };
        }
      }
    } catch {
      // next instance
    }
  }
  return null;
}

/** Turn a video search hit into a playable song: audio + picture come from the same video */
export function videoHitToTrack(v: YouTubeVideoHit): Track {
  // "Artist - Title (Official MV)" → artist / title
  const m = v.title.match(/^\s*(.+?)\s+[-–|]\s+(.+)$/);
  const clean = (s: string) =>
    s
      .replace(/[([|【][^)\]】]*(official|mv|m\/v|video|audio|lyric|4k|hd)[^)\]】]*[)\]】]?/gi, '')
      .replace(/\|.*$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  const title = clean(m ? m[2] : v.title) || v.title;
  const artist = (m ? m[1].trim() : '') || v.channel || 'YouTube';
  return {
    id: `ytv-${v.videoId}`,
    videoId: v.videoId,
    mvId: v.videoId,
    title,
    artist,
    artists: [artist],
    artworkUrl: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
    durationSec: v.durationSec || 0,
    source: 'innertube',
    qualityBadge: 'MV · YouTube',
  };
}
