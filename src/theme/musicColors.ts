import type { ArtworkPalette } from '../constants/theme';
import { luminance, mix } from './colorMath';

export const bases = ['#27212F','#36222A','#192D37','#192F2B','#242428'] as const;
export type MusicSettings = {
  musicColorMode: 'legacy' | 'blend' | 'art' | 'theme' | 'custom';
  musicInfluence: number;
  musicBase: string;
};
export const musicDefaults: MusicSettings = {
  musicColorMode: 'blend', musicInfluence: 35, musicBase: bases[0],
};

export function readMusicSettings(raw: unknown): MusicSettings {
  const data = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Partial<MusicSettings>;
  const mode = data.musicColorMode;
  return {
    musicColorMode: mode && ['blend','art','theme','custom','legacy'].includes(mode)
      ? mode : mode === undefined && Object.keys(data).length ? 'legacy' : 'blend',
    musicBase: bases.find(b => b === data.musicBase) ?? bases[0],
    musicInfluence: typeof data.musicInfluence === 'number' && Number.isFinite(data.musicInfluence)
      ? Math.max(0, Math.min(100, Math.round(data.musicInfluence))) : 35,
  };
}

export function influence(s: MusicSettings) {
  switch (s.musicColorMode) {
    case 'theme': return 0;
    case 'custom': return s.musicInfluence / 100;
    case 'blend': return 0.35;
    default: return 1;
  }
}

export function readable(p: ArtworkPalette, light = false): ArtworkPalette {
  let accent = p.accent;
  for (let n=0; n<16 && (light ? luminance(accent) > .15 : luminance(accent) < .32); n++)
    accent = mix(accent,light ? '#000000' : '#FFFFFF',.12);
  return {...p, accent, onAccent: light ? '#FFFFFF' : '#09090B',
    onContainer: luminance(p.container) > .18 ? '#000000' : '#FFFFFF'};
}

export function musicPalette(s: MusicSettings, base: ArtworkPalette, cover?: ArtworkPalette | null): ArtworkPalette {
  const art = cover ?? base;
  const t = cover ? influence(s) : 0;
  const bg = s.musicColorMode === 'blend' ? t * 15/35 : t;
  const custom = s.musicColorMode === 'custom';
  const tone = (a:string,b:string) => mix(custom ? s.musicBase : a,b,bg);
  const accent = mix(base.accent,art.accent,t);
  return readable({
    seed: mix(base.accent,art.seed,t), accent, onAccent:base.onAccent,
    surface: tone(base.surface,art.surface), container: mix(base.container,art.container,t),
    onContainer:base.onContainer, glow:accent+'44',
    gradient: base.gradient.map((v,i)=> i===2 ? v : tone(v,art.gradient[i])) as ArtworkPalette['gradient'],
    appleMesh: base.appleMesh.map((v,i)=> i===3 ? v : tone(v,art.appleMesh[i])) as ArtworkPalette['appleMesh'],
  });
}
