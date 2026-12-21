import type { Track } from '../../types/music';
import type { YouTubeVideoHit } from '../providers/innertubeProvider';
import { coreTitle } from '../trackMatcher';

export type MvCandidate = { hit: YouTubeVideoHit; score: number };
export const suitable = (candidate: MvCandidate) => candidate.score >= .6;
export type MatchIssue = 'private' | 'declined' | 'choice' | 'unknown' | 'unsupported' | 'missing-local';

// Use the same wording and depth for automatic discovery and the chooser.
// A numbered track in a local folder must never become a background search.
export function videoQueries(track: Track): string[] {
  const artist = (track.artists?.[0] || track.artist || '')
    .replace(/^(Không rõ nghệ sĩ|Unknown Artist)$/i,'').trim();
  const title = coreTitle(track.title.normalize('NFC')) || track.title.trim();
  const simple = [artist, title].filter(Boolean).join(' ');
  return simple ? [simple + ' official music video', simple + ' MV', simple] : [];
}
const fold = (s: string) => s.toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const contains = (tokens: string[], query: string[]) => query.length > 0 &&
  tokens.some((_, i) => query.every((word, j) => word === tokens[i + j]));
const related = /\b(lyric[s]?|karaoke|cover|reaction|nightcore|8d|sped up|slowed|tutorial|instrumental|beat|loop|1 hour|fanmade|fan made|vietsub|tiktok|visuali[sz]er|demo|acoustic|unplugged|remix|live|piano|orchestral|mashup|speed up)\b/gi;
const versions = (s: string) => new Set(fold(s).match(related) || []);
const official = /\b(official|mv|m\/v|music video|video chinh thuc)\b/i;

/** Rank less certain results for manual selection. Popularity, an 'official'
 * label and a close duration cannot rescue a different artist or version.
 * Never assemble a title by concatenating song and channel names. */
export function scoreVideo(track: Track, v: YouTubeVideoHit): number {
  // The version may follow a label, e.g. "Song (Official MV) LIVE".
  // Compare the edition separately from the contiguous core title.
  const raw = coreTitle(track.title.normalize('NFC')) || track.title;
  const clean = words(fold(raw).replace(related,' '));
  const title = clean.length ? clean : words(raw);
  if (!title.length) return 0;
  const candidate = words(v.title).filter(word=>word!=='the'&&word!=='and');
  const channel = words(v.channel.replace(/(?:\s*-\s*Topic|VEVO)$/i,''));
  const credit = track.artists?.length ? track.artists : [track.artist];
  const titleHit = title.filter(w => candidate.includes(w)).length / title.length;
  const artistHit = credit.some(a => {
    const tokens = words(a || '');
    return contains(channel,tokens) || contains(candidate,tokens);
  });
  const strong = contains(candidate,title) && artistHit;
  const song = versions(track.title), clip = versions(v.title);
  const edition = song.size === clip.size && [...song].every(tag => clip.has(tag));
  const audioOnly = /\b(official )?audio\b/i.test(v.title) && !/\bvideo\b/i.test(v.title);
  const delta = track.durationSec > 40 && v.durationSec > 0 ? v.durationSec - track.durationSec : 0;
  if (!strong || !edition || audioOnly || delta < -12 || delta > 240)
    return .36 * titleHit + (artistHit ? .12 : 0) + (edition ? .07 : 0);
  return .7 + (official.test(fold(v.title)) ? .19 : 0) + (Math.abs(delta) <= 6 ? .1 : 0);
}

/** The same video may recur with richer channel/title metadata. Merge by ID,
 * not by song title: live and studio recordings often share their name. */
export function mergeVideos(track: Track, lists: YouTubeVideoHit[][], typed = false): MvCandidate[] {
  const seen = new Map<string,MvCandidate>();
  const max = Math.max(0,...lists.map(l => l.length));
  for (let i=0; i<max; i++) for (const list of lists) {
    const hit = list[i];
    if (!hit || !/^[a-zA-Z0-9_-]{11}$/.test(hit.videoId)) continue;
    const score = scoreVideo(track,hit);
    if (score > (seen.get(hit.videoId)?.score ?? -1)) seen.set(hit.videoId, {hit,score});
  }
  return [...seen.values()].sort((a,b) => typed
    ? Number(suitable(b))-Number(suitable(a))
    : b.score-a.score || (b.hit.views || 0)-(a.hit.views || 0)).slice(0,30);
}

/** Keep the common path at one request. A miss needs both the MV spelling
 * and the plain title, exactly like Choose MV. Never throw away a usable
 * result when a different mirror fails. */
export async function discoverVideos(track: Track, query: string | undefined,
    search: (q:string, limit:number)=>Promise<YouTubeVideoHit[]>, automatic=false) {
  const typed = query?.trim();
  const lookup = (q:string) => search(q,15).catch(() => [] as YouTubeVideoHit[]);
  if (typed) return mergeVideos(track, [await lookup(typed)], true);
  const [first,...others] = videoQueries(track);
  if (!first) return [];
  if (!automatic) return mergeVideos(track,await Promise.all([first,...others].map(lookup)));
  const primary = await lookup(first);
  const top = mergeVideos(track,[primary]);
  if (top.length && suitable(top[0])) return top;
  return mergeVideos(track, [primary,...await Promise.all(others.map(lookup))]);
}

export function matchTitle(reason: MatchIssue | undefined, vi:boolean) {
  switch (reason) {
    case 'declined': return vi ? 'Bạn đã tắt MV cho bài này' : 'You turned off this video';
    case 'private': return vi ? 'Chọn MV cho tệp này' : 'Choose a video for this file';
    case 'choice': return vi ? 'Có video để chọn' : 'Videos available to choose from';
    case 'unsupported': return vi ? 'Nguồn này không hỗ trợ MV' : 'Video unavailable for this source';
    case 'missing-local': return vi?'Bản MV đã chọn không còn trên máy':'The selected downloaded video is missing';
    default: return vi ? 'Chưa xác định được MV' : 'No confirmed match yet';
  }
}
