// A local, deterministic projection. No history mutations, network, file access or saved scores.
import type { ListeningEvent, ResolvedStream, Track } from '../../types/music';
import { deviceArtwork, privateDeviceTrack } from '../audio/devicePlayback';
import { primaryArtist } from './tasteSignals';

export type PlaybackKind = 'full' | 'preview' | 'unknown';
export function playbackKind(t: Track, s: ResolvedStream): PlaybackKind {
  if (s.isPreview === true) return 'preview';
  if (s.failed || !s.url || t.isLive || t.synthPreset || s.source === 'synth' ||
      t.source === 'synth' || t.source === 'radio' || s.source === 'radio') return 'unknown';
  // Offline sources are resolved from an exact local file or a completed, non-preview download.
  // Providers omitting their preview flag are *not* assumed to be full length.
  if (s.isPreview === false || (s.isOffline && s.source === 'offline')) return 'full';
  return 'unknown';
}

export type HabitFile = {
  track: Track; addedAt: number; local: boolean; art?: string;
  // Receipt issued by the local picker, never inferred from matching dates.
  batch?: string; ordinal?: number;
};
export type HabitInput = {
  now: number; online: boolean; original: readonly Track[]; history: readonly ListeningEvent[];
  files: readonly HabitFile[]; liked: readonly Track[]; blocked: (t: Track) => boolean;
  enabled: (t: Track) => boolean; current?: Track | null; featured?: Track;
};
export type PickReason = 'original' | 'hour' | 'device' | 'empty' | 'new';
export type HabitResult = {
  tracks: Track[]; reason: PickReason; part: number; days: number; fresh: Track[]; batch?: string;
};
export const recordingKey = (t: Track) => t.source + ':' + t.id;
export const quickPart = (time: number) => Math.floor(new Date(time).getHours() / 6);
const isMusic = (t:Track) => !!t?.source && !!t.id && !t.isLive && t.source !== 'synth' &&
  t.source !== 'radio' && !t.synthPreset && !t.exactAppleRecording;

export function listeningThreshold(track:Track){
  const duration=track.durationSec;
  return !track.durationEstimated && Number.isFinite(duration) && duration>0 ? Math.min(30,duration/2) : 30;
}
type Score = {match: Set<number>; days: Set<number>; recent: number; track: Track};
export function rankQuick(input: HabitInput): HabitResult {
  const {now, original, history, liked, online, blocked, enabled, current, featured} = input;
  const part = quickPart(now);
  const first = new Date(now);
  first.setHours(0,0,0,0);
  first.setDate(first.getDate()-27);
  const exclude = new Set([current && recordingKey(current), featured && recordingKey(featured)]);
  const allowed = (t: Track) => isMusic(t) && !exclude.has(recordingKey(t)) && enabled(t) && !blocked(t);
  const available = new Map<string,HabitFile>();
  for (const f of input.files) {
    if (allowed(f.track)) available.set(recordingKey(f.track),f);
  }
  const candidate = (t: Track) => allowed(t) && (available.has(recordingKey(t)) ||
      (online && !privateDeviceTrack(t) && t.savedAlbumAt === undefined));
  const order = new Map<string,number>();
  const base: Track[] = [];
  for (const t of original) {
    if (!candidate(t) || order.has(recordingKey(t))) continue;
    order.set(recordingKey(t), base.length);
    base.push(t);
  }
  const coverage = new Set<number>();
  const scores = new Map<string,Score>();
  const events = new Set<string>();
  for (const e of history) {
    const {track,playedAt,listenedSec} = e;
    if (e.playbackKind !== 'full' || !e.id || events.has(e.id) || !candidate(track) ||
        !Number.isFinite(playedAt) || playedAt < first.getTime() || playedAt > now ||
        !Number.isFinite(listenedSec)) continue;
    if (listenedSec < listeningThreshold(track)) continue;
    events.add(e.id);
    const key = recordingKey(track);
    const day = new Date(playedAt).setHours(0,0,0,0);
    const score = scores.get(key) ?? {match: new Set<number>(), days: new Set<number>(), recent: -1, track};
    score.days.add(day);
    if (quickPart(playedAt) === part) {
      coverage.add(day);
      score.match.add(day);
    }
    if (playedAt > score.recent) {
      score.recent = playedAt;
      score.track = track;
    }
    scores.set(key, score);
  }
  const useTime = coverage.size >= 3;
  const index = (t: Track) => order.get(recordingKey(t)) ?? Number.MAX_SAFE_INTEGER;
  const familiar = useTime ? [...scores.values()].filter(s => s.match.size)
    .sort((a,b) => b.match.size - a.match.size || b.days.size - a.days.size ||
      b.recent - a.recent || index(a.track) - index(b.track) ||
      (recordingKey(a.track) < recordingKey(b.track) ? -1 : 1))
    .map(s => s.track) : [];
  const files = [...available.values()];
  const byDate = (a: HabitFile,b: HabitFile) => (b.addedAt || 0) - (a.addedAt || 0) ||
    (b.ordinal ?? 0) - (a.ordinal ?? 0) ||
    (recordingKey(a.track) < recordingKey(b.track) ? -1 : 1);
  // A picker receipt needs no listening history. Keep the existing evidence
  // threshold for date-only suggestions and for the time-of-day explanation.
  const arrivals = files.filter(f => f.local && (useTime || !!f.batch) && Number.isFinite(f.addedAt) &&
    f.addedAt <= now && f.addedAt > now - 86_400_000).sort(byDate);
  const counts = new Map<string | undefined, number>();
  for (const f of arrivals) counts.set(f.batch, (counts.get(f.batch) ?? 0) + 1);
  // Separate real picker groups, even when imported within the same millisecond.
  // Legacy date-only entries can suggest recent additions but never a "batch".
  const group = arrivals.find(f => f.batch && (counts.get(f.batch) ?? 0) >= 3)
    ?? arrivals.find(f=>!f.batch && (counts.get(undefined) ?? 0)>=3);
  const fresh = group ? arrivals.filter(f=>f.batch===group.batch).map(f=>f.track) : [];
  const freshKeys = new Set(fresh.map(recordingKey));
  const extras = useTime ? [...liked.filter(candidate), ...files.map(f=>f.track)]
    : (!online || !base.length ? files.sort(byDate).map(f=>f.track) : []);
  const chosen = new Set<string>(), artists = new Map<string,number>();
  const tracks: Track[] = [];
  const artist = (t:Track) => primaryArtist(t).normalize('NFC').toLowerCase();
  const take = (t:Track) => {
    const key = recordingKey(t);
    chosen.add(key);
    const name = artist(t);
    if (name) artists.set(name, (artists.get(name) ?? 0) + 1);
    const file = available.get(key);
    const source = file?.track ?? t;
    tracks.push(online ? source : {...source, artworkUrl:deviceArtwork(source, file?.art)});
  };
  const varied = (t:Track) => (artists.get(artist(t)) ?? 0)<2;
  const includesArrival = () => tracks.some(t=>freshKeys.has(recordingKey(t)));
  // One reserved slot. A short original list can run out before slot four.
  for (let i=0; i<16; i++) {
    const groups = i%3===2 ? [base,familiar,extras] : [familiar,base,extras];
    if (i===3 && fresh.length && !includesArrival()) groups.unshift(fresh);
    let pick: Track | undefined;
    for (const vary of [true,false]) {
      for (const list of groups) {
        pick = list.find(t => !chosen.has(recordingKey(t)) &&
          (!(useTime || group) || !vary || i>=6 || varied(t)));
        if (pick) break;
      }
      if (pick) break;
    }
    if (!pick && group?.batch && !includesArrival()) pick=fresh.find(varied) ?? fresh[0];
    if (!pick) break;
    take(pick);
  }
  const reason = !online ? tracks.length ? 'device' : 'empty'
    : useTime ? 'hour' : group?.batch && includesArrival() ? 'new' : base.length || !tracks.length ? 'original' : 'new';
  return {tracks, reason, days: coverage.size, part, fresh, batch: group?.batch};
}
