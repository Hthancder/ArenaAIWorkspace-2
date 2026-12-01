// Home, the way you arrange it: which blocks show, in what order, which are folded, which four
// shortcuts sit up front, and how the top of the page looks. Pure (no React Native), so the
// storage tests can check the normalising and the migration from the old on/off list.

export type HomeBlockId =
  | 'resume'
  | 'doors'
  | 'curated'
  | 'quick'
  | 'memories'
  | 'library'
  | 'charts'
  | 'albums'
  | 'discover';

export type DoorId =
  | 'liked'
  | 'downloads'
  | 'mixit'
  | 'radio'
  | 'local'
  | 'charts'
  | 'recap'
  | 'lab'
  | 'history'
  | 'playlists'
  | 'list'
  | 'search';

export type HomeHero = 'aura' | 'accent' | 'calm';

export interface HomeLayout {
  order: HomeBlockId[];
  hidden: HomeBlockId[];
  folded: HomeBlockId[];
  /** the shortcuts in the front row (up to 4); the rest wait behind "Thêm" */
  doors: DoorId[];
  /** top of the page: the cover's colours, your accent, or calm (no glow) */
  hero: HomeHero;
  /** a line about your own listening under the greeting */
  insight: boolean;
  /** mood chips under the greeting */
  moods: boolean;
}

export const HOME_BLOCKS: {
  id: HomeBlockId;
  vi: string;
  en: string;
  descVi: string;
  descEn: string;
  icon: string;
}[] = [
  {
    id: 'resume',
    vi: 'Tiếp tục nghe',
    en: 'Keep listening',
    descVi: 'Bài dở dang, chạm là phát tiếp',
    descEn: 'Pick up where you left off',
    icon: 'play-circle',
  },
  {
    id: 'doors',
    vi: 'Lối tắt',
    en: 'Shortcuts',
    descVi: 'Bốn nút bạn chọn + “Thêm”',
    descEn: 'Four buttons you pick + “More”',
    icon: 'apps',
  },
  {
    id: 'curated',
    vi: 'Tuyển chọn cho bạn',
    en: 'Made for you',
    descVi: 'Mix hằng ngày, Mix It, theo giờ',
    descEn: 'Daily mix, Mix It, for the hour',
    icon: 'sparkles',
  },
  {
    id: 'quick',
    vi: 'Chọn nhanh',
    en: 'Quick picks',
    descVi: 'Gợi ý theo gu nghe gần đây',
    descEn: 'From what you play lately',
    icon: 'flash',
  },
  {
    id: 'memories',
    vi: 'Kỷ niệm',
    en: 'Memories',
    descVi: 'Ngày này năm / tháng / tuần trước bạn nghe gì',
    descEn: 'What you played a year, month or week ago',
    icon: 'hourglass',
  },
  {
    id: 'library',
    vi: 'Thư viện của bạn',
    en: 'Your library',
    descVi: 'Gần đây · mới thêm · nghe nhiều',
    descEn: 'Recent · new · most played',
    icon: 'library',
  },
  {
    id: 'charts',
    vi: 'Bảng xếp hạng',
    en: 'Charts',
    descVi: 'Top hôm nay, trong nước & toàn cầu',
    descEn: 'Today’s top, local & global',
    icon: 'trophy',
  },
  {
    id: 'albums',
    vi: 'Album nổi bật',
    en: 'Featured albums',
    descVi: 'Album mới đáng nghe',
    descEn: 'New albums worth a listen',
    icon: 'disc',
  },
  {
    id: 'discover',
    vi: 'Khám phá',
    en: 'Discover',
    descVi: 'Radio · indie · dòng nhạc',
    descEn: 'Radio · indie · genres',
    icon: 'compass',
  },
];

export const DOORS: { id: DoorId; vi: string; en: string; icon: string; tint: string }[] = [
  { id: 'liked', vi: 'Đã thích', en: 'Liked', icon: 'heart', tint: '#FF4D79' },
  { id: 'downloads', vi: 'Tải xuống', en: 'Downloads', icon: 'arrow-down-circle', tint: '#34D399' },
  { id: 'mixit', vi: 'Mix It', en: 'Mix It', icon: 'sparkles', tint: '#E9C98B' },
  { id: 'radio', vi: 'Radio', en: 'Radio', icon: 'radio', tint: '#F87171' },
  { id: 'local', vi: 'Trên máy', en: 'On iPhone', icon: 'phone-portrait', tint: '#F472B6' },
  { id: 'charts', vi: 'Xếp hạng', en: 'Charts', icon: 'trophy', tint: '#A78BFA' },
  { id: 'recap', vi: 'Thẻ ID', en: 'ID card', icon: 'id-card', tint: '#34D399' },
  { id: 'lab', vi: 'Audio Lab', en: 'Audio Lab', icon: 'options', tint: '#60A5FA' },
  { id: 'history', vi: 'Lịch sử', en: 'History', icon: 'time', tint: '#93C5FD' },
  { id: 'playlists', vi: 'Playlist', en: 'Playlists', icon: 'albums', tint: '#C4B5FD' },
  { id: 'list', vi: 'Tìm danh sách', en: 'Find a list', icon: 'list', tint: '#FBBF24' },
  { id: 'search', vi: 'Tìm kiếm', en: 'Search', icon: 'search', tint: '#FCD34D' },
];

export const DEFAULT_HOME: HomeLayout = {
  order: [
    'resume',
    'doors',
    'curated',
    'quick',
    'memories',
    'library',
    'charts',
    'albums',
    'discover',
  ],
  hidden: [],
  folded: [],
  doors: ['liked', 'downloads', 'mixit', 'radio'],
  hero: 'aura',
  insight: true,
  moods: true,
};

/** ready-made arrangements (a starting point; everything stays editable) */
export const HOME_PRESETS: {
  id: string;
  vi: string;
  en: string;
  descVi: string;
  descEn: string;
  icon: string;
  layout: Partial<HomeLayout>;
}[] = [
  {
    id: 'full',
    vi: 'Đầy đủ',
    en: 'Everything',
    descVi: 'Mọi mục, như mặc định',
    descEn: 'All blocks, as shipped',
    icon: 'grid',
    layout: { order: DEFAULT_HOME.order, hidden: [], folded: [] },
  },
  {
    id: 'calm',
    vi: 'Tối giản',
    en: 'Minimal',
    descVi: 'Chỉ tiếp tục nghe, lối tắt, chọn nhanh',
    descEn: 'Just resume, shortcuts and quick picks',
    icon: 'leaf',
    layout: {
      order: [
        'resume',
        'doors',
        'quick',
        'curated',
        'memories',
        'library',
        'charts',
        'albums',
        'discover',
      ],
      hidden: ['curated', 'memories', 'library', 'charts', 'albums', 'discover'],
      folded: [],
      hero: 'calm',
      moods: false,
    },
  },
  {
    id: 'mine',
    vi: 'Nhạc của tôi',
    en: 'My music',
    descVi: 'Thư viện lên đầu, ít khám phá',
    descEn: 'Your library first, less discovery',
    icon: 'heart',
    layout: {
      order: [
        'resume',
        'memories',
        'library',
        'doors',
        'quick',
        'curated',
        'albums',
        'charts',
        'discover',
      ],
      hidden: ['charts', 'discover'],
      folded: [],
      doors: ['liked', 'downloads', 'local', 'playlists'],
    },
  },
  {
    id: 'explore',
    vi: 'Khám phá',
    en: 'Explorer',
    descVi: 'Bảng xếp hạng, radio, indie lên trước',
    descEn: 'Charts, radio and indie first',
    icon: 'compass',
    layout: {
      order: [
        'resume',
        'charts',
        'discover',
        'curated',
        'doors',
        'quick',
        'albums',
        'library',
        'memories',
      ],
      hidden: [],
      folded: [],
      doors: ['charts', 'radio', 'mixit', 'list'],
    },
  },
];

const BLOCK_IDS = DEFAULT_HOME.order;
const DOOR_IDS = DOORS.map((d) => d.id);
const isBlock = (x: unknown): x is HomeBlockId => BLOCK_IDS.includes(x as HomeBlockId);
const isDoor = (x: unknown): x is DoorId => DOOR_IDS.includes(x as DoorId);
const uniq = <T>(a: T[]) => [...new Set(a)];

/** Any saved value (or none) → a complete, valid layout. Blocks added by a newer build appear
 *  in their default place; unknown ids from an older / newer build are dropped. */
export function normalizeHome(raw: unknown): HomeLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<keyof HomeLayout, unknown>
  >;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  let order = uniq(arr(r.order).filter(isBlock));
  // blocks this layout doesn't know yet: slot each after its default predecessor
  for (const id of BLOCK_IDS) {
    if (order.includes(id)) continue;
    const i = BLOCK_IDS.indexOf(id);
    const prev = BLOCK_IDS.slice(0, i)
      .reverse()
      .find((p) => order.includes(p));
    order = prev
      ? [...order.slice(0, order.indexOf(prev) + 1), id, ...order.slice(order.indexOf(prev) + 1)]
      : [id, ...order];
  }
  const doorsRaw = arr(r.doors);
  const doors = uniq(doorsRaw.filter(isDoor)).slice(0, 4);
  return {
    order,
    hidden: uniq(arr(r.hidden).filter(isBlock)),
    folded: uniq(arr(r.folded).filter(isBlock)),
    doors: doorsRaw.length || Array.isArray(r.doors) ? doors : DEFAULT_HOME.doors,
    hero:
      r.hero === 'accent' || r.hero === 'calm' || r.hero === 'aura' ? r.hero : DEFAULT_HOME.hero,
    insight: typeof r.insight === 'boolean' ? r.insight : DEFAULT_HOME.insight,
    moods: typeof r.moods === 'boolean' ? r.moods : DEFAULT_HOME.moods,
  };
}

/** The old Settings list of Home switches → the new layout (run once, when there is no layout) */
export function homeFromLegacy(hidden: string[] | undefined): HomeLayout {
  const h = new Set(hidden || []);
  const all = (...ids: string[]) => ids.every((x) => h.has(x));
  const out: HomeBlockId[] = [];
  if (h.has('quickActions')) out.push('doors');
  if (h.has('quickPicks')) out.push('quick');
  if (h.has('recent')) out.push('resume');
  if (all('recent', 'smartNew', 'smartTop', 'smartForgotten')) out.push('library');
  if (h.has('albums')) out.push('albums');
  if (all('charts', 'global')) out.push('charts');
  if (all('radio', 'audius', 'genres')) out.push('discover');
  return { ...DEFAULT_HOME, hidden: out };
}

export function applyPreset(cur: HomeLayout, presetId: string): HomeLayout {
  const p = HOME_PRESETS.find((x) => x.id === presetId);
  return p ? normalizeHome({ ...cur, ...p.layout }) : cur;
}

export function moveBlock(cur: HomeLayout, id: HomeBlockId, by: -1 | 1): HomeLayout {
  const i = cur.order.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= cur.order.length) return cur;
  const order = [...cur.order];
  [order[i], order[j]] = [order[j], order[i]];
  return { ...cur, order };
}

/** drag & drop: take the block at `from` and put it at `to` (the others close up) */
export function moveBlockTo(cur: HomeLayout, from: number, to: number): HomeLayout {
  const n = cur.order.length;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return cur;
  const order = [...cur.order];
  const [id] = order.splice(from, 1);
  order.splice(to, 0, id);
  return { ...cur, order };
}

export const toggleIn = <T>(list: T[], id: T, on: boolean): T[] =>
  on ? uniq([...list, id]) : list.filter((x) => x !== id);
