// Settings › Look: theme packs (one tap sets the accent, light / dark, OLED black, the background
// behind the tabs and both fonts together) and the tab bar's order. Pure — no React Native — so
// the tests can run it.

import type { AppFontStyle, HolySicPreferences, MainTab } from '../../constants/preferences';

/** the settings a theme pack sets (everything else stays as you left it) */
export type PackKeys =
  | 'accentColor'
  | 'themeMode'
  | 'pureBlack'
  | 'appBackdrop'
  | 'appBgColor'
  | 'appBgColor2'
  | 'headingFont'
  | 'fontStyle';
export type PackPatch = Pick<HolySicPreferences, PackKeys>;

export interface ThemePack {
  id: string;
  vi: string;
  en: string;
  /** one line under the name */
  noteVi: string;
  noteEn: string;
  /** the card's preview: background top → bottom, then the accent */
  bg: [string, string];
  accent: string;
  light?: boolean;
  patch: PackPatch;
}

const base = {
  themeMode: 'dark',
  pureBlack: false,
  appBgColor: '',
  appBgColor2: '',
  headingFont: 'serif',
  fontStyle: 'inter' as AppFontStyle,
} as const;

export const THEME_PACKS: ThemePack[] = [
  {
    id: 'halo',
    vi: 'Halo Noir',
    en: 'Halo Noir',
    noteVi: 'Mặc định · ánh hồng, chữ serif',
    noteEn: 'Default · rose glow, serif titles',
    bg: ['#3A1424', '#0A0708'],
    accent: '#E26D8E',
    patch: { ...base, accentColor: '#E26D8E', appBackdrop: 'ambient' },
  },
  {
    id: 'artwork',
    vi: 'Theo bìa',
    en: 'From the Cover',
    noteVi: 'Màu đổi theo bài đang phát',
    noteEn: 'Colours follow the song',
    bg: ['#2B2F6B', '#120A1C'],
    accent: '#F0ABFC',
    patch: { ...base, accentColor: 'dynamic', appBackdrop: 'artwork' },
  },
  {
    id: 'oled',
    vi: 'Đêm OLED',
    en: 'OLED Night',
    noteVi: 'Đen tuyệt đối, tiết kiệm pin',
    noteEn: 'Pure black, easy on battery',
    bg: ['#000000', '#000000'],
    accent: '#A78BFA',
    patch: {
      ...base,
      accentColor: '#A78BFA',
      pureBlack: true,
      appBackdrop: 'plain',
      headingFont: 'body',
    },
  },
  {
    id: 'forest',
    vi: 'Rừng đêm',
    en: 'Night Forest',
    noteVi: 'Xanh rêu dịu, chữ bo tròn',
    noteEn: 'Soft moss green, rounded type',
    bg: ['#0D2A1B', '#06110B'],
    accent: '#34D399',
    patch: {
      ...base,
      accentColor: '#34D399',
      appBackdrop: 'color',
      appBgColor: 'forest',
      fontStyle: 'rounded',
    },
  },
  {
    id: 'ocean',
    vi: 'Đại dương',
    en: 'Ocean',
    noteVi: 'Xanh biển sâu, gọn gàng',
    noteEn: 'Deep sea blue, clean',
    bg: ['#0B2440', '#050C16'],
    accent: '#38BDF8',
    patch: {
      ...base,
      accentColor: '#38BDF8',
      appBackdrop: 'color',
      appBgColor: 'ocean',
      headingFont: 'body',
    },
  },
  {
    id: 'cassette',
    vi: 'Cassette',
    en: 'Cassette',
    noteVi: 'Hổ phách cổ điển, chữ máy',
    noteEn: 'Vintage amber, typewriter type',
    bg: ['#2E2309', '#120D04'],
    accent: '#FBBF24',
    patch: {
      ...base,
      accentColor: '#FBBF24',
      appBackdrop: 'color',
      appBgColor: 'gold',
      headingFont: 'body',
      fontStyle: 'mono',
    },
  },
  {
    id: 'paper',
    vi: 'Giấy & mực',
    en: 'Paper & Ink',
    noteVi: 'Nền sáng, đọc ban ngày',
    noteEn: 'Light, for daytime',
    bg: ['#F6F2EA', '#ECE6DA'],
    accent: '#B8345A',
    light: true,
    patch: { ...base, themeMode: 'light', accentColor: '#B8345A', appBackdrop: 'plain' },
  },
];

const PACK_KEYS = Object.keys(THEME_PACKS[0].patch) as PackKeys[];

/** the pack whose every setting matches yours (null = your own mix) */
export function activePack(p: Partial<HolySicPreferences>): ThemePack | null {
  return (
    THEME_PACKS.find((pk) =>
      PACK_KEYS.every((k) => {
        const want = pk.patch[k];
        const have = p[k];
        // the second gradient colour only matters for a colour background
        if (k === 'appBgColor2') return !have === !want;
        if (k === 'appBgColor' && pk.patch.appBackdrop !== 'color') return true;
        if (k === 'headingFont') return (have || 'serif') === want;
        return have === want;
      })
    ) || null
  );
}

/** your current values of the settings a pack would change — what "Undo" puts back */
export function snapshotFor(p: HolySicPreferences): PackPatch {
  const out = {} as Record<PackKeys, unknown>;
  for (const k of PACK_KEYS) out[k] = p[k];
  return out as PackPatch;
}

// ── tab bar ──

/** the tabs you can move (HolySic / Settings always stays last, where the app's own things are) */
export const MOVABLE_TABS: Exclude<MainTab, 'settings'>[] = ['home', 'search', 'library'];

/** any saved order → the three movable tabs, each once, missing ones appended in default order */
export function normalizeTabOrder(raw: unknown): Exclude<MainTab, 'settings'>[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: Exclude<MainTab, 'settings'>[] = [];
  for (const id of list) {
    if ((MOVABLE_TABS as string[]).includes(id) && !out.includes(id)) out.push(id);
  }
  for (const id of MOVABLE_TABS) if (!out.includes(id)) out.push(id);
  return out;
}

/** move one tab left (-1) or right (+1) in the order */
export function moveTab(
  order: Exclude<MainTab, 'settings'>[],
  id: Exclude<MainTab, 'settings'>,
  dir: -1 | 1
): Exclude<MainTab, 'settings'>[] {
  const o = normalizeTabOrder(order);
  const i = o.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= o.length) return o;
  [o[i], o[j]] = [o[j], o[i]];
  return o;
}
