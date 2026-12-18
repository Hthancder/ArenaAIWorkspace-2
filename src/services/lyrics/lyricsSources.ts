// Lyrics sources, with matching that refuses the wrong song.
//
//   YouLyPlus   word-timed (Apple Music / Musixmatch style), via lyricsService
//   LRCLib      open LRC database — exact lookup first, then a scored search
//   NetEase     NetEase Cloud Music: huge synced catalogue (V-Pop, C/K/J-Pop, US-UK)
//   Kugou       Kugou lyrics: synced, strong for Asian releases
//   Zing MP3    Vietnamese catalogue, often word-timed (iPhone app only — no CORS on the web)
//   Lyrics.ovh  plain lyrics (last resort)
//
// Every candidate is scored against the song (title words, artist words, duration); anything
// below the bar is dropped instead of being shown as "the lyrics". Users can still pick any
// candidate by hand in the lyrics search sheet.

import { withSearchDeadline } from '../discovery/searchBroker';
import { Platform } from 'react-native';
import { LyricsData, Track } from '../../types/music';
import { coreTitle } from '../trackMatcher';
import { decodeText } from '../local/tagReader';
import {
  cleanLyricsArtist,
  cleanLyricsTitle,
  lyricsFromText,
  tryYouLyPlusLyrics,
} from './lyricsService';
import { searchZingSongs, zingLyricsById } from '../providers/zingProvider';

export type LyricsSourceId = 'youlyplus' | 'zing' | 'lrclib' | 'netease' | 'kugou' | 'lyricsovh';

export const LYRICS_SOURCES: {
  id: LyricsSourceId;
  name: string;
  vi: string;
  en: string;
}[] = [
  {
    id: 'youlyplus',
    name: 'YouLyPlus',
    vi: 'Theo từng chữ (Apple / Musixmatch)',
    en: 'Word-timed (Apple / Musixmatch)',
  },
  {
    id: 'zing',
    name: 'Zing MP3',
    vi: 'Zing MP3 · nhạc Việt, nhiều bài theo từng chữ',
    en: 'Zing MP3 · Vietnamese, often word-timed',
  },
  {
    id: 'lrclib',
    name: 'LRCLib',
    vi: 'Kho LRC mở, đồng bộ theo dòng',
    en: 'Open LRC library, line-synced',
  },
  {
    id: 'netease',
    name: 'NetEase',
    vi: 'NetEase Cloud Music · V-Pop, C/K-Pop, US-UK',
    en: 'NetEase Cloud Music · Asian & Western pop',
  },
  {
    id: 'kugou',
    name: 'Kugou',
    vi: 'Kugou · mạnh với nhạc châu Á',
    en: 'Kugou · strong for Asian releases',
  },
  {
    id: 'lyricsovh',
    name: 'Lyrics.ovh',
    vi: 'Lời không đồng bộ (dự phòng)',
    en: 'Plain lyrics (fallback)',
  },
];

export const DEFAULT_LYRICS_SOURCES: Record<LyricsSourceId, boolean> = {
  youlyplus: true,
  zing: true,
  lrclib: true,
  netease: true,
  kugou: true,
  lyricsovh: true,
};

export function hasLyricsSource(sources:Partial<Record<LyricsSourceId,boolean>>={}) {
  return LYRICS_SOURCES.some(({id})=>sources[id]!==false&&(id!=='zing'||Platform.OS!=='web'));
}

export interface LyricsQuery {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  /** the song is a Zing MP3 track: its own lyrics are asked for directly */
  zingId?: string;
}

export interface LyricsCandidate {
  key: string;
  source: LyricsSourceId;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  synced: boolean;
  /** 0..1 — how sure we are it is this song */
  score: number;
  /** a few lines to recognise it by */
  preview?: string;
  /** not a search hit: the source is simply asked for this song when opened (no match score) */
  probe?: boolean;
  load: (signal?: AbortSignal, unavailable?: () => void) => Promise<LyricsData | null>;
}

const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

async function get(
  url: string,
  ms = 5000,
  headers: Record<string, string> = {}, signal?: AbortSignal
): Promise<Response> {
  if(signal?.aborted)throw Error('cancelled');
  const c = new AbortController();
  const abort=()=>c.abort(); signal?.addEventListener('abort',abort);
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { signal: c.signal, headers });
  } finally {
    clearTimeout(t);signal?.removeEventListener('abort',abort);
  }
}

// A failed body request does not establish that the lyrics are absent.
// This signal is local to one offline lookup. Playback keeps nullable probes.
function hasBody(res: Response, unavailable?: () => void): boolean {
  if (!res.ok && res.status !== 404) unavailable?.();
  return res.ok && res.status !== 204;
}

// ── matching ──

const UNKNOWN_ARTIST = /^(không rõ nghệ sĩ|unknown( artist)?|various artists|<unknown>)$/i;

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** strip what file names / uploads add around a title: "01 - ", "(Official MV)", "[Lyrics]" */
export function lyricsTitle(raw: string): string {
  return cleanLyricsTitle(raw.replace(/^\s*\d{1,3}\s*[-._)]\s*/, '')).trim() || raw.trim();
}

/** 0..1, or 0 when it is clearly another song */
export function scoreLyricsMatch(
  q: LyricsQuery,
  c: { title: string; artist: string; durationSec?: number }
): number {
  const qt = words(coreTitle(lyricsTitle(q.title)));
  const ct = new Set(words(coreTitle(lyricsTitle(c.title))));
  if (!qt.length || !ct.size) return 0;
  const tHit = qt.filter((w) => ct.has(w)).length / qt.length;
  const tBack = [...ct].filter((w) => qt.includes(w)).length / ct.size;
  const title = Math.min(tHit, Math.max(tBack, 0.5));
  if (title < 0.6) return 0;

  const knownArtist = !!q.artist.trim() && !UNKNOWN_ARTIST.test(q.artist.trim());
  let artist = 0.5;
  if (knownArtist) {
    const ca = new Set(words(c.artist));
    const parts = q.artist.split(/\s*(?:,|&|feat\.?|ft\.?|x|with|và)\s*/i).filter(Boolean);
    artist = 0;
    for (const p of parts.length ? parts : [q.artist]) {
      const pw = words(p);
      if (pw.length) artist = Math.max(artist, pw.filter((w) => ca.has(w)).length / pw.length);
    }
    if (artist < 0.5) return 0;
  }

  let dur = 0.6;
  if (q.durationSec && c.durationSec && q.durationSec > 30 && c.durationSec > 30) {
    const d = Math.abs(q.durationSec - c.durationSec);
    // unknown artist: only a near-identical length vouches for it
    if (!knownArtist && d > 4) return 0;
    if (d > 20) return 0;
    dur = d <= 2 ? 1 : 1 - (d - 2) / 18;
  }
  const version =
    /\b(remix|live|acoustic|instrumental|karaoke|sped up|slowed|piano|cover|lofi|lo-fi)\b/i;
  const penalty = version.test(q.title) !== version.test(c.title) ? 0.4 : 0;
  return Math.max(0, Math.min(1, 0.5 * title + 0.3 * artist + 0.2 * dur - penalty));
}

const AUTO_MIN = 0.62;

const tag = (d: LyricsData | null, provider: string): LyricsData | null =>
  d && d.lines.length ? { ...d, provider: provider as LyricsData['provider'] } : null;

const previewOf = (text?: string) =>
  (text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(\[[^\]]*\])+/, '').trim())
    .filter((l) => l && !/^(作词|作曲|编曲|制作人|词|曲)\s*[:：]/.test(l))
    .slice(0, 3)
    .join(' / ');

/** NetEase / Kugou credit lines ("作词 : …") at the top of the LRC */
function dropCredits(lrc: string): string {
  return lrc
    .split(/\r?\n/)
    .filter(
      (l) =>
        !/^\s*\[[\d:.]+\]\s*(作词|作曲|编曲|制作人|词|曲|Lyricist|Composer|Arranger)\s*[:：]/i.test(
          l
        )
    )
    .join('\n');
}

function fromLrc(text: string, durationSec: number, provider: string): LyricsData | null {
  const d = lyricsFromText(dropCredits(text), durationSec);
  return tag(d, provider);
}

// ── LRCLib ──

function lrclibData(item: any, durationSec: number): LyricsData | null {
  if (typeof item?.syncedLyrics === 'string' && item.syncedLyrics.trim())
    return fromLrc(item.syncedLyrics, durationSec, 'LRCLib');
  if (typeof item?.plainLyrics === 'string' && item.plainLyrics.trim()) {
    const d = lyricsFromText(item.plainLyrics, durationSec);
    return d ? { ...d, provider: 'LRCLib', synced: false } : null;
  }
  return null;
}

function lrclibCandidate(item: any, q: LyricsQuery): LyricsCandidate | null {
  if (item?.instrumental) return null;
  const synced = typeof item?.syncedLyrics === 'string' && !!item.syncedLyrics.trim();
  if (!synced && !(typeof item?.plainLyrics === 'string' && item.plainLyrics.trim())) return null;
  const c = {
    title: String(item.trackName || item.name || ''),
    artist: String(item.artistName || ''),
    durationSec: Number(item.duration) || undefined,
  };
  return {
    key: `lrclib-${item.id}`,
    source: 'lrclib',
    ...c,
    album: item.albumName || undefined,
    synced,
    score: scoreLyricsMatch(q, c),
    preview: previewOf(item.plainLyrics || item.syncedLyrics),
    load: async () => lrclibData(item, q.durationSec || c.durationSec || 200),
  };
}

async function lrclibSearch(q: LyricsQuery, free?: string, signal?: AbortSignal): Promise<LyricsCandidate[]> {
  const title = lyricsTitle(q.title);
  const artist = cleanLyricsArtist(q.artist);
  const queries: URLSearchParams[] = free
    ? [new URLSearchParams({ q: free })]
    : [
        new URLSearchParams({
          track_name: title,
          ...(artist && !UNKNOWN_ARTIST.test(artist) ? { artist_name: artist } : {}),
        }),
        new URLSearchParams({ q: `${UNKNOWN_ARTIST.test(artist) ? '' : artist} ${title}`.trim() }),
      ];
  let answered=false;
  const out: LyricsCandidate[] = [];
  const seen = new Set<string>();
  for (const p of queries) {
    if(signal?.aborted)throw Error('cancelled');
    try {
      const res = await get(`https://lrclib.net/api/search?${p.toString()}`, 5000, {}, signal);
      if (!res.ok) continue;
      const list: any[] = await res.json();
      if(!Array.isArray(list))continue;
      answered=true;
      for (const item of Array.isArray(list) ? list.slice(0, 20) : []) {
        const c = lrclibCandidate(item, q);
        if (c && !seen.has(c.key)) {
          seen.add(c.key);
          out.push(c);
        }
      }
      if (!free && out.some((c) => c.score >= AUTO_MIN && c.synced)) break;
    } catch {
      // next query
    }
  }
  if(signal && !answered)throw Error('unavailable');
  return out;
}

/** exact lookup (title + artist + album + duration ±2 s) — the most reliable LRCLib call */
async function lrclibExact(q: LyricsQuery, download?: DownloadLookup, unavailable?: () => void): Promise<LyricsData | null> {
  const artist = cleanLyricsArtist(q.artist);
  if (!artist || UNKNOWN_ARTIST.test(artist) || !q.durationSec) return null;
  try {
    const p = new URLSearchParams({
      track_name: lyricsTitle(q.title),
      artist_name: artist,
      duration: String(Math.round(q.durationSec)),
      ...(q.album ? { album_name: q.album } : {}),
    });
    const res = await get(`https://lrclib.net/api/get?${p.toString()}`, 4500, {}, download?.signal);
    if (!hasBody(res, unavailable)) return null;
    const item = await res.json();
    if (item?.instrumental) return null;
    if (download) {
      const row = lrclibCandidate(item,q);
      if (!row || !download.matches(row)) return null;
    }
    return lrclibData(item, q.durationSec);
  } catch {
    unavailable?.();
    return null;
  }
}

// ── NetEase Cloud Music ──

async function neteaseSearch(q: LyricsQuery, free?: string, signal?: AbortSignal): Promise<LyricsCandidate[]> {
  const s =
    free ||
    `${UNKNOWN_ARTIST.test(q.artist) ? '' : cleanLyricsArtist(q.artist)} ${lyricsTitle(q.title)}`.trim();
  try {
    const res = await get(
      `https://music.163.com/api/search/get/web?csrf_token=&s=${encodeURIComponent(s)}&type=1&offset=0&total=true&limit=12`,
      5000,
      { Referer: 'https://music.163.com/', 'User-Agent': UA }, signal
    );
    if (!res.ok) throw Error('unavailable');
    const data = await res.json();
    if(signal && !Array.isArray(data?.result?.songs) && data?.result?.songCount !== 0)throw Error('unavailable');
    const songs: any[] = data?.result?.songs || [];
    return songs.map((song) => {
      const c = {
        title: String(song?.name || ''),
        artist: ((song?.artists || song?.ar || []) as any[])
          .map((a) => a?.name)
          .filter(Boolean)
          .join(', '),
        durationSec: (Number(song?.duration || song?.dt) || 0) / 1000 || undefined,
      };
      return {
        key: `netease-${song.id}`,
        source: 'netease' as const,
        ...c,
        album: song?.album?.name || song?.al?.name || undefined,
        synced: true, // unknown until loaded; most entries are
        score: scoreLyricsMatch(q, c),
        load: (s?: AbortSignal, unavailable?: () => void) =>
          neteaseLyrics(song.id, q.durationSec || c.durationSec || 200, s, unavailable),
      };
    });
  } catch (error) {
    if(signal)throw error;
    return [];
  }
}

async function neteaseLyrics(
  id: number | string, durationSec: number, signal?: AbortSignal, unavailable?: () => void
): Promise<LyricsData | null> {
  try {
    const res = await get(`https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1`, 5000, {
      Referer: 'https://music.163.com/',
      'User-Agent': UA,
    }, unavailable ? signal : undefined);
    if (!hasBody(res, unavailable)) return null;
    const data = await res.json();
    if (data?.nolyric || data?.uncollected) return null;
    if (unavailable && typeof data?.lrc?.lyric !== 'string') { unavailable(); return null; }
    const lrc = String(data?.lrc?.lyric || '');
    if (!lrc.trim()) return null;
    return fromLrc(lrc, durationSec, 'NetEase');
  } catch {
    unavailable?.();
    return null;
  }
}

// ── Kugou ──

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64Bytes(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      ((B64.indexOf(clean[i + 2] || 'A') & 63) << 6) |
      (B64.indexOf(clean[i + 3] || 'A') & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length && clean[i + 2]) out[o++] = (n >> 8) & 255;
    if (o < out.length && clean[i + 3]) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

async function kugouSearch(q: LyricsQuery, free?: string, signal?: AbortSignal): Promise<LyricsCandidate[]> {
  const keyword =
    free ||
    `${UNKNOWN_ARTIST.test(q.artist) ? '' : cleanLyricsArtist(q.artist)} - ${lyricsTitle(q.title)}`.replace(
      /^ - /,
      ''
    );
  try {
    const p = new URLSearchParams({
      ver: '1',
      man: 'yes',
      client: 'pc',
      keyword,
      ...(q.durationSec && !free ? { duration: String(Math.round(q.durationSec * 1000)) } : {}),
      hash: '',
    });
    const res = await get(`http://lyrics.kugou.com/search?${p.toString()}`, 5000, {
      'User-Agent': UA,
    }, signal);
    if (!res.ok) throw Error('unavailable');
    const data = await res.json();
    if(signal && !Array.isArray(data?.candidates))throw Error('unavailable');
    const list: any[] = data?.candidates || [];
    return list.slice(0, 10).map((it) => {
      const c = {
        title: String(it?.song || ''),
        artist: String(it?.singer || ''),
        durationSec: (Number(it?.duration) || 0) / 1000 || undefined,
      };
      return {
        key: `kugou-${it.id}`,
        source: 'kugou' as const,
        ...c,
        synced: true,
        // Kugou's own search already filters by length: trust it a little more
        score: Math.min(1, scoreLyricsMatch(q, c) + (Number(it?.score) >= 60 ? 0.04 : 0)),
        load: (s?: AbortSignal, unavailable?: () => void) =>
          kugouLyrics(it.id, it.accesskey, q.durationSec || c.durationSec || 200, s, unavailable),
      };
    });
  } catch (error) {
    if(signal)throw error;
    return [];
  }
}

async function kugouLyrics(
  id: string,
  accesskey: string,
  durationSec: number,
  signal?: AbortSignal,
  unavailable?: () => void
): Promise<LyricsData | null> {
  try {
    const p = new URLSearchParams({
      ver: '1',
      client: 'pc',
      id: String(id),
      accesskey: String(accesskey),
      fmt: 'lrc',
      charset: 'utf8',
    });
    const res = await get(`http://lyrics.kugou.com/download?${p.toString()}`, 5000, {
      'User-Agent': UA,
    }, unavailable ? signal : undefined);
    if (!hasBody(res, unavailable)) return null;
    const data = await res.json();
    if (unavailable && typeof data?.content !== 'string') { unavailable(); return null; }
    if (!data?.content) return null;
    const text = decodeText(base64Bytes(String(data.content)));
    return fromLrc(text, durationSec, 'Kugou');
  } catch {
    unavailable?.();
    return null;
  }
}

// ── Lyrics.ovh (plain) ──

async function lyricsOvh(q: LyricsQuery, signal?: AbortSignal, unavailable?: () => void): Promise<LyricsData | null> {
  const artist = cleanLyricsArtist(q.artist);
  if (!artist || UNKNOWN_ARTIST.test(artist)) return null;
  try {
    const res = await get(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(lyricsTitle(q.title))}`,
      5000, {}, signal
    );
    if (!hasBody(res, unavailable)) return null;
    const data = await res.json();
    if (unavailable && typeof data?.lyrics !== 'string') { unavailable(); return null; }
    const text = String(data?.lyrics || '')
      .replace(/^Paroles de la chanson.*$/im, '')
      .trim();
    if (!text) return null;
    const d = lyricsFromText(text, q.durationSec || 200);
    return d ? { ...d, provider: 'Lyrics.ovh' as LyricsData['provider'], synced: false } : null;
  } catch {
    unavailable?.();
    return null;
  }
}

// ── Zing MP3 ──

async function zingLyrics(id: string, durationSec: number): Promise<LyricsData | null> {
  const r = await zingLyricsById(id).catch(() => null);
  if (!r) return null;
  if (r.lines.length)
    return {
      trackId: '',
      provider: 'Zing MP3',
      synced: true,
      wordSynced: r.wordSynced,
      lines: r.lines,
    };
  return r.lrc ? fromLrc(r.lrc, durationSec, 'Zing MP3') : null;
}

async function zingSearch(q: LyricsQuery, free?: string, signal?: AbortSignal): Promise<LyricsCandidate[]> {
  const s =
    free ||
    `${lyricsTitle(q.title)} ${UNKNOWN_ARTIST.test(q.artist) ? '' : cleanLyricsArtist(q.artist)}`.trim();
  const songs = signal ? await searchZingSongs(s,8,signal) : await searchZingSongs(s, 8).catch(() => []);
  return songs.map((song) => {
    const c = { title: song.title, artist: song.artist, durationSec: song.durationSec };
    return {
      key: `zing-${song.id}`,
      source: 'zing' as const,
      ...c,
      album: song.album,
      synced: true, // unknown until loaded; Zing's lyrics are timed
      score: scoreLyricsMatch(q, c),
      load: () => zingLyrics(song.id, q.durationSec || c.durationSec || 200),
    };
  });
}

// ── public ──

export const queryOf = (t: Track): LyricsQuery => ({
  title: t.title,
  artist: t.artists?.length ? t.artists.join(', ') : t.artist,
  album: t.album,
  durationSec: t.durationSec,
  zingId: t.source === 'zing' && t.id.startsWith('zing-') ? t.id.slice(5) : undefined,
});

/** Supplemental saves require a labelled recording match where playback can
 * tolerate a guess. A stale queue owner may not start the next provider lane. */
interface DownloadLookup {
  owner: () => boolean;
  signal?: AbortSignal;
  namedEdition: boolean;
  matches: (row: LyricsCandidate) => boolean;
}

/**
 * Automatic lyrics for a song, best first: word-timed → synced → plain. Only matches that clear
 * the bar are used; null when nothing trustworthy was found.
 */
export async function fetchOnlineLyrics(
  q: LyricsQuery,
  enabled: Partial<Record<LyricsSourceId, boolean>> = DEFAULT_LYRICS_SOURCES,
  download?: DownloadLookup
): Promise<LyricsData | null> {
  let interrupted = false;
  const unavailable = download ? () => { interrupted = true; } : undefined;
  const miss = () => { unavailable?.(); return null; };
  const active = () => !download || (!download.signal?.aborted && download.owner());
  const on = (id: LyricsSourceId) => active() && enabled[id] !== false;
  const dur = q.durationSec || 200;
  const artist = cleanLyricsArtist(q.artist);
  const title = lyricsTitle(q.title);

  // a Zing MP3 song: its own lyrics (word-timed for many V-Pop songs) are the exact match
  if (on('zing') && q.zingId) {
    const own = await zingLyrics(q.zingId, dur).catch(() => null);
    if (own?.synced) return own;
  }

  // Round 1: a cleaned title would discard an explicit (Live), etc.
  const probe = !download?.namedEdition;
  const [ylp, exact] = await Promise.all([
    probe && on('youlyplus') && artist && !UNKNOWN_ARTIST.test(artist)
      ? (download
          ? withSearchDeadline(s => tryYouLyPlusLyrics(title, artist, dur, q.album, s, unavailable),download.signal,7600)
          : tryYouLyPlusLyrics(title, artist, dur, q.album)).catch(miss)
      : Promise.resolve(null),
    probe && on('lrclib') ? lrclibExact(q,download,unavailable) : Promise.resolve(null),
  ]);
  if (!active()) return null;
  if (ylp && ylp.lines.length) return ylp;
  if (exact?.synced) return exact;

  // Round 2: use picker diagnostics for explicit saves so a provider outage
  // cannot masquerade as an empty result. Keep the Player's existing lookup.
  const report = download ? await searchLyricsReport(q,
    probe ? undefined : (q.title + ' ' + q.artist).trim(),enabled,download.signal) : undefined;
  const candidates = report?.candidates ?? (await Promise.all([
    on('lrclib') ? lrclibSearch(q) : Promise.resolve([] as LyricsCandidate[]),
    on('netease') ? neteaseSearch(q) : Promise.resolve([] as LyricsCandidate[]),
    on('kugou') ? kugouSearch(q) : Promise.resolve([] as LyricsCandidate[]),
    on('zing') ? zingSearch(q) : Promise.resolve([] as LyricsCandidate[]),
  ])).flat();
  const ranked = candidates
    .filter(c => download ? !c.probe && download.matches(c) : c.score >= AUTO_MIN)
    .sort((a, b) => Number(b.synced) - Number(a.synced) || b.score - a.score);
  let plain: LyricsData | null = exact && !exact.synced ? exact : null;
  for (const c of ranked.slice(0, 4)) {
    if (!active()) return null;
    const d = await c.load(download?.signal, unavailable).catch(miss);
    if (!d) continue;
    if (d.synced) return d;
    plain = plain || d;
  }
  if (plain) return plain;
  const fallback = probe && on('lyricsovh') ? await lyricsOvh(q,download?.signal,unavailable) : null;
  // One healthy source is enough to save. An incomplete search with no
  // usable result, however, is retryable rather than a definitive miss.
  if (!fallback && (interrupted || report?.status === 'unavailable' || report?.status === 'partial'))
    throw Error('lyrics_unavailable');
  return fallback;
}

/**
 * Everything the sources have for a search (for "choose other lyrics"), best match first. `free`
 * searches the given text instead of the song's title / artist.
 */
export async function searchLyricsReport(
  q: LyricsQuery,
  free?: string,
  enabled: Partial<Record<LyricsSourceId, boolean>> = DEFAULT_LYRICS_SOURCES,
  signal = new AbortController().signal
) {
  const on = (id: LyricsSourceId) => enabled[id] !== false;
  const lanes = [
    ['lrclib', lrclibSearch], ['netease', neteaseSearch], ['kugou', kugouSearch], ['zing', zingSearch]
  ] as const;
  const lists=await Promise.allSettled(lanes.filter(([id])=>on(id)&&(id!=='zing'||Platform.OS!=='web')).map(([,run])=>withSearchDeadline(s=>run(q,free,s),signal,7500)));
  if(signal.aborted)throw Error('cancelled');
  const failed=lists.filter(x=>x.status==='rejected').length;
  const extra: LyricsCandidate[] = [];
  if (!free && on('youlyplus')) {
    extra.push({
      key: 'youlyplus',
      source: 'youlyplus',
      probe: true,
      title: q.title,
      artist: q.artist,
      durationSec: q.durationSec,
      synced: true,
      score: 0.7,
      load: (signal) =>
        tryYouLyPlusLyrics(
          lyricsTitle(q.title),
          cleanLyricsArtist(q.artist),
          q.durationSec || 200,
          q.album,signal
        ),
    });
  }
  if (!free && on('lyricsovh')) {
    extra.push({
      key: 'lyricsovh',
      source: 'lyricsovh',
      probe: true,
      title: q.title,
      artist: q.artist,
      synced: false,
      score: 0.5,
      load: () => lyricsOvh(q),
    });
  }
  const seen = new Set<string>();
  const candidates = [...lists.flatMap(x=>x.status==='fulfilled'?x.value:[]), ...extra]
    .filter((c) => {
      const k = `${c.source}|${c.title.toLowerCase()}|${c.artist.toLowerCase()}|${Math.round((c.durationSec || 0) / 3)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort(
      (a, b) =>
        // real search hits first (best match on top), then the sources that are only asked
        Number(!!a.probe) - Number(!!b.probe) ||
        (free ? 0 : b.score - a.score) ||
        Number(b.synced) - Number(a.synced)
    );
  const status:'ready'|'partial'|'unavailable'|'disabled'= failed ? (failed===lists.length?'unavailable':'partial') : (!lists.length&&!extra.length?'disabled':'ready');
  return {candidates,status};
}

export async function searchLyricsCandidates(q:LyricsQuery,free?:string,enabled?:Partial<Record<LyricsSourceId,boolean>>) {
  return (await searchLyricsReport(q,free,enabled)).candidates;
}
