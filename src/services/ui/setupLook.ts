import {savedStyles} from './signature';
import type { HolySicPreferences as Prefs, PlayerStyle } from '../../constants/preferences';
import { THEME_PACKS, type PackKeys, type ThemePack } from './appearance';

export type Taste = {
  pack: ThemePack;
  vi: string;
  en: string;
  player?: PlayerStyle;
  color: Prefs['musicColorMode'];
};

function taste(id: string, vi: string, en: string, player: PlayerStyle): Taste {
  return { pack: THEME_PACKS.find(p => p.id === id)!, vi, en, player, color: id === 'artwork' ? 'art' : 'theme' };
}

export const tastes = [
  taste('halo', 'Thanh lịch', 'Elegant', 'GALLERY'),
  taste('oled', 'Tối giản', 'Minimal', 'TYPOGRAPHY'),
  taste('artwork', 'Điện ảnh', 'Cinematic', 'CINEMATIC'),
  taste('cassette', 'Cổ điển', 'Classic', 'TURNTABLE'),
  taste('ocean', 'Sống động', 'Vibrant', 'LIQUID'),
];

const keys: PackKeys[] = ['accentColor', 'themeMode', 'pureBlack', 'appBackdrop',
  'appBgColor', 'appBgColor2', 'headingFont', 'fontStyle'];
type Field = PackKeys | 'musicColorMode' | 'motionFx' | 'signatureVisual';
export function personalTastes(p:Prefs): Taste[]{
  return savedStyles(p).map(pack=>({pack,vi:pack.vi,en:pack.en,color:'theme'}));
}
type Changes = Partial<Pick<Prefs, Field>>;

export type SetupLook = {
  base: Prefs;
  selected?: Taste;
  manual: Changes;
  applyPlayer: boolean;
};

// Unlike activePack, require an exact colour policy and both gradient fields.
export function matchingTaste(p: Prefs, choices = tastes) {
  if(p.signatureVisual)return personalTastes(p).find(t=>(t.pack.patch as Changes).signatureVisual===p.signatureVisual &&
    t.color===p.musicColorMode && keys.every(k=>t.pack.patch[k]===p[k]));
  return choices.find(t => t.color === p.musicColorMode && keys.every(k => t.pack.patch[k] === p[k]));
}

export function beginLook(base: Prefs): SetupLook {
  return { base, selected: matchingTaste(base), manual: {}, applyPlayer: false };
}

export function chooseTaste(d: SetupLook, selected?: Taste): SetupLook {
  return { ...d, selected, applyPlayer: !!selected?.player && d.applyPlayer };
}

// One isolated hand-edited draft. A different pack never inherits the previous
// pack's colours. A deliberate motion choice is independent of a colour pack.
export function trialValues({ selected, manual, base }: SetupLook): Changes {
  if (!selected) return manual;
  const pack = Object.fromEntries(keys.map(k => [k, selected.pack.patch[k]]));
  const value=(selected.pack.patch as Changes).signatureVisual;
  return { ...pack, ...(value||base.signatureVisual?{signatureVisual:value??''}:{}), musicColorMode: selected.color, ...(manual.motionFx ? { motionFx: manual.motionFx } : {}) };
}

export function editTaste(d: SetupLook, edit: Partial<Pick<Prefs, 'motionFx' | 'accentColor' | 'themeMode'>>): SetupLook {
  const manual = { ...trialValues(d), ...edit };
  if (edit.accentColor) manual.musicColorMode = edit.accentColor === 'dynamic' ? 'art' : 'theme';
  return { ...chooseTaste(d), manual };
}

export type LookConflict = {
  key: Field | 'playerStyle';
  latest: Prefs;
  current: string | boolean;
  proposed: string | boolean;
};
export type LookSave = { draft: SetupLook; onConflict: (c: LookConflict) => void };
type Plan = { patch: Changes & Partial<Pick<Prefs, 'playerStyle' | 'playerLooks'>>; conflict?: LookConflict };

// Recompute on each checked save attempt. Only write fields changed from the
// opening snapshot. In particular, never copy a stale playerLooks map back.
export function planLook(d: SetupLook, latest: Prefs): Plan {
  const patch: Plan['patch'] = {};
  const values = trialValues(d);
  for (const key of Object.keys(values) as Field[]) {
    const proposed = values[key], current = latest[key];
    if (proposed === undefined || proposed === d.base[key] || proposed === current) continue;
    if (current !== d.base[key]) return { patch: {}, conflict: { key, latest, current, proposed } };
    Object.assign(patch, { [key]: proposed });
  }
  const style = d.applyPlayer && d.selected?.player;
  if (style) {
    const global = latest.playerLooks?.global, prior = d.base.playerLooks?.global?.style;
    const conflict = latest.playerStyle !== d.base.playerStyle && latest.playerStyle !== style
      ? latest.playerStyle : global?.style !== prior && global?.style !== style
        ? (global?.style ?? latest.playerStyle) : undefined;
    if (conflict) return { patch: {}, conflict: { key: 'playerStyle', latest, current: conflict, proposed: style } };
    if (latest.playerStyle !== style) patch.playerStyle = style;
    if (global?.style !== style && (latest.playerStyle !== style || global?.style !== undefined)) {
      patch.playerLooks = { ...latest.playerLooks, global: { ...global, style } };
    }
  }
  return { patch };
}

// Resolve only this conflict. A further change before Retry must be reviewed again.
export function resolveConflict(d: SetupLook, c: LookConflict, keepMine: boolean): SetupLook {
  const { key, latest } = c;
  if (key === 'playerStyle') {
    const base = { ...d.base, playerStyle: latest.playerStyle, playerLooks: latest.playerLooks };
    return { ...d, base, applyPlayer: keepMine };
  }
  const base = { ...d.base, [key]: latest[key] };
  return keepMine ? { ...d, base } : { ...chooseTaste(d), base, manual: { ...trialValues(d), [key]: latest[key] } };
}
