import type { HolySicPreferences, LyricsEffect } from '../../constants/preferences';
import type { LyricLine } from '../../types/music';

export const transitions = [
  ['cascade', 'Thác nước', 'Cascade'],
  ['spring', 'Đàn hồi', 'Spring'],
  ['horizon', 'Đường chân trời', 'Horizon'],
  ['cinema', 'Điện ảnh', 'Cinema'],
  ['cross', 'Giao thoa', 'Crossflow'],
  ['none', 'Tắt', 'Off'],
] as const;
export type LineTransition = typeof transitions[number][0];

/** Settle before the next vocal cue. A fast run of syllables has no room for a
 * full animation; the text remains readable and the audio clock wins. */
export function phraseMotionDuration(start:number|undefined, next:number|undefined, rate:number) {
  if(start===undefined||next===undefined||next<=start)return 460;
  const room=(next-start)*1000/Math.max(.5,rate);
  return room<120?0:Math.round(Math.min(500,room*.66));
}

/** Follow the lyric clock's small lead. If a busy render arrives late,
 * enter partly settled rather than replaying a full effect out of time. */
export function phraseTiming(start:number, seconds:number, rate:number, duration:number) {
  const late=(seconds-start)*1000/Math.max(.5,rate);
  if(late < -260 || late>Math.min(495,duration*.93))return null;
  return {delay:Math.max(0,Math.min(90,-late-70)),phase:Math.max(0,Math.min(.38,late/(duration*2)))};
}

export const families = [
  ['app', 'Theo ứng dụng', 'App font'],
  ['system', 'Hệ thống', 'System'],
  ['serif', 'Có chân', 'Serif'],
  ['mono', 'Đơn cách', 'Monospace'],
] as const;
export type LyricFamily = typeof families[number][0] | `file-${string}`;
export interface LyricType { family: LyricFamily; size: number }
export const newEffects = ['silk', 'echo', 'ink', 'tonal', 'glass'] as const;
export type WordMotion = typeof newEffects[number];
export function isWordMotion(effect: LyricsEffect): effect is WordMotion {
  return newEffects.some(id => id === effect);
}

export function validFamily(value: unknown): value is LyricFamily {
  return families.some(([id]) => id === value) ||
    (typeof value === 'string' && /^file-[a-z0-9]{8,40}\.(ttf|otf)$/.test(value));
}
export function lyricType(prefs: HolySicPreferences, id?: string): LyricType {
  const base = {family: validFamily(prefs.lyricFamily) ? prefs.lyricFamily : 'app' as const,
    size: (Number.isFinite(prefs.lyricPoints) && prefs.lyricPoints > 0 ? prefs.lyricPoints : 0) || ({S:21, M:25, L:30}[prefs.lyricsSize] || 25)};
  const local = id ? prefs.songLyricTypes?.['song:' + id] : undefined;
  const size = local?.size ?? base.size;
  return {
    family: validFamily(local?.family) ? local.family : base.family,
    size: Math.max(16, Math.min(42, Math.round(Number.isFinite(size) ? size : base.size))),
  };
}

// Tone marks survive both precomposed and decomposed Vietnamese vowels.
export function toneOf(text: string) {
  const marks = text.normalize('NFD').match(/[\u0301\u0300\u0309\u0303\u0323]/);
  switch (marks?.[0]) {
    case '\u0301': return 'acute';
    case '\u0300': return 'grave';
    case '\u0309': return 'hook';
    case '\u0303': return 'tilde';
    case '\u0323': return 'dot';
    default: return 'level';
  }
}

export function vocalLayout(lines: readonly LyricLine[]) {
  const agents = new Map<string, 'left' | 'right'>();
  const ends = new Array<number>(lines.length);
  let nextStart = Infinity;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (lines[i + 1]?.startSec > line.startSec) nextStart = lines[i + 1].startSec;
    const lastWord = line.words?.[line.words.length - 1];
    const end = line.endSec && line.endSec > line.startSec ? line.endSec :
      Number.isFinite(nextStart) ? nextStart : line.startSec + 5;
    ends[i] = Math.max(end, lastWord?.endSec || 0);
  }
  const duet = lines.some(l => !l.isBackground && !!l.agent);
  const sides = lines.map(line => {
    if (line.isBackground) return 'center';
    if (!duet) return undefined;
    const voice = line.agent?.trim().toLowerCase() || 'v1';
    if (/^(both|all|duet|chorus|v1[+,/]v2)$/.test(voice)) return 'center';
    if (!agents.has(voice)) {
      const role = voice.match(/^(?:v|voice|singer|agent)?[ _-]?([12])$/)?.[1];
      const left = role ? role === '1' : agents.size === 0 ||
        (agents.size === 1 ? ![...agents.values()].includes('left') : agents.size % 2 === 0);
      agents.set(voice, left ? 'left' : 'right');
    }
    return agents.get(voice);
  });
  // Precompute the still-singing lines per change. Always prefer a lead over backing vocals.
  let active: number[] = [];
  const overlaps = lines.map((line, i) => {
    const earlier = active.filter(j => ends[j] > line.startSec);
    active = [...earlier, i];
    if (active.length > 4) {
      const latest = active.filter(j => !lines[j].isBackground).slice(-2);
      active = [...new Set([...latest, ...active.slice(-2)])];
    }
    return earlier;
  });
  // Simultaneous voices advance the animation by a single musical cue.
  let cue = 0;
  const cueStarts:number[] = [];
  const cueLead:number[] = [];
  const cues = lines.map((line, i) => {
    if (i && line.startSec !== lines[i - 1].startSec) cue++;
    if(cueLead[cue]===undefined){
      cueLead[cue]=i;
      cueStarts[cue]=line.startSec;
    } else if(lines[cueLead[cue]].isBackground&&!line.isBackground){
      cueLead[cue]=i;
    }
    return cue;
  });
  return {ends, sides, overlaps, cues, cueStarts, cueLead};
}

// On a two-line screen reserve the upper slot for the lead, even if the
// most recent timestamp belongs to a backing voice.
export function voicePair(lines: readonly LyricLine[], index: number, previous: number[], current = true) {
  const active = current ? [...previous, index] : previous;
  const lead = active.find(i => lines[i] && !lines[i].isBackground) ?? active[0] ?? -1;
  const partner = active.find(i => i !== lead && !lines[i]?.isBackground)
    ?? active.find(i => i !== lead);
  return {lead, partner};
}

export function remapLyricTypes(
  styles: HolySicPreferences['songLyricTypes'],
  moves: Record<string, {id: string}>
) {
  const changes = Object.entries(moves).filter(([id, track]) =>
    track.id !== id && styles['song:' + id]);
  if (!changes.length) return styles;
  const next = {...styles};
  for (const [id] of changes) delete next['song:' + id];
  for (const [id, track] of changes) next['song:' + track.id] = styles['song:' + id];
  return next;
}

/** All voices at the latest timestamp, including a short reply above a sustained lead. */
export function singingVoices(layout: ReturnType<typeof vocalLayout>, index: number, time: number) {
  const previous = layout.overlaps[index];
  if (!previous?.length) return [index];
  return [...previous, index].filter(i => layout.ends[i] > time);
}
