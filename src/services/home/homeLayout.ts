// Home, the way you arrange it: which blocks show, in what order, which are folded, which four
// shortcuts are pinned under the greeting, and how the top of the page looks (aura, motion, the
// personal line, mood tabs). Pure (no React Native), so the storage tests can check the
// normalising and the migrations (the old on/off list, and the block ids of builds before 52).

import { isFolderDoor, type FolderDoor } from './folderPins';
import { coverStyle, type CoverStyle } from './homeFeature';
export type HomeBlockId =
  | 'resume'
  | 'picks'
  | 'library'
  | 'quick'
  | 'mixes'
  | 'memories'
  | 'charts'
  | 'albums'
  | 'radio'
  | 'explore';

export type SourceDoor = FolderDoor | `album:${string}` | `playlist:${string}` | `artist:${string}`;
export type DoorId =
  | SourceDoor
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
  /** shortcuts pinned under the greeting (up to 4; none = no row). All 12 live in the ⋯ sheet */
  doors: DoorId[];
  sourceLabels?: Record<string,{name:string;art?:string}>;
  /** Absent on older devices. Fall back to the saved-session shelf setting. */
  showSessions?:boolean;
  /** On-device Quick picks only. Never enabled by a layout preset. */
  habits?: boolean;
  coverSize?: 'low'|'medium'|'high';
  /** the aura behind the top of the page: your music's colours, your accent, or calm (none) */
  coverStyle?: CoverStyle;
  hero: HomeHero;
  /** slow drift of the aura, blocks easing in as you scroll (Reduce Motion always wins) */
  motion: boolean;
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
    vi: 'Bìa chính',
    en: 'Featured cover',
    descVi: 'Nghe lại hoặc xem album nổi bật',
    descEn: 'Replay a song or browse an album',
    icon: 'play-circle',
  },
  {
    id: 'picks',
    vi: 'Dành riêng cho bạn',
    en: 'Top picks for you',
    descVi: 'Thẻ lớn: mix hằng ngày, nghệ sĩ, Mix It…',
    descEn: 'Big cards: daily mix, artist, Mix It…',
    icon: 'sparkles',
  },
  {
    id: 'library',
    vi: 'Thư viện của bạn',
    en: 'Your library',
    descVi: 'Gần đây · nghe nhiều · mới thêm · lâu chưa nghe',
    descEn: 'Recent · most played · new · forgotten',
    icon: 'library',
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
    id: 'mixes',
    vi: 'Mix của bạn',
    en: 'Your mixes',
    descVi: 'Yêu thích · khám phá · thư giãn · đêm khuya',
    descEn: 'Favourites · discovery · chill · late night',
    icon: 'color-palette',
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
    id: 'radio',
    vi: 'Radio trực tiếp',
    en: 'Live radio',
    descVi: 'Đài bạn lưu ở đầu, giữ lâu để lưu',
    descEn: 'Your saved stations first',
    icon: 'radio',
  },
  {
    id: 'explore',
    vi: 'Khám phá thêm',
    en: 'Explore',
    descVi: 'Thể loại · indie · nhạc trên máy',
    descEn: 'Genres · indie · on this iPhone',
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
    'picks',
    'library',
    'quick',
    'mixes',
    'memories',
    'charts',
    'albums',
    'radio',
    'explore',
  ],
  hidden: [],
  folded: [],
  doors: ['liked', 'downloads', 'mixit', 'radio'],
  hero: 'aura',
  motion: true,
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
    descVi: 'Tiếp tục nghe, thẻ cho bạn, chọn nhanh',
    descEn: 'Resume, top picks and quick picks',
    icon: 'leaf',
    layout: {
      order: [
        'resume',
        'picks',
        'quick',
        'library',
        'mixes',
        'memories',
        'charts',
        'albums',
        'radio',
        'explore',
      ],
      hidden: ['library', 'mixes', 'memories', 'charts', 'albums', 'radio', 'explore'],
      folded: [],
      hero: 'calm',
      motion: false,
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
        'library',
        'memories',
        'picks',
        'mixes',
        'quick',
        'albums',
        'charts',
        'radio',
        'explore',
      ],
      hidden: ['charts', 'radio', 'explore'],
      folded: [],
      doors: ['liked', 'downloads', 'local', 'playlists'],
    },
  },
  {
    id: 'explore',
    vi: 'Khám phá',
    en: 'Explorer',
    descVi: 'Bảng xếp hạng, radio, thể loại lên trước',
    descEn: 'Charts, radio and genres first',
    icon: 'compass',
    layout: {
      order: [
        'resume',
        'charts',
        'explore',
        'radio',
        'picks',
        'albums',
        'quick',
        'mixes',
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
export function isSourceDoor(id:unknown):id is SourceDoor {
  return isFolderDoor(id) || typeof id==='string' && /^(?:(?:album|artist):[1-9]\d{0,19}|playlist:[^\x00-\x1f]{1,200})$/.test(id);
}
const isDoor = (x: unknown): x is DoorId => DOOR_IDS.includes(x as DoorId) || isSourceDoor(x);

export function pinnedLabels(doors:DoorId[], raw:unknown) {
  const out:NonNullable<HomeLayout['sourceLabels']>={};
  for(const key of doors) {
    if(!isSourceDoor(key) || isFolderDoor(key) || key.startsWith('playlist:'))continue;
    const item=(raw as HomeLayout['sourceLabels'])?.[key];
    if(typeof item?.name!=='string')continue;
    out[key]={name:item.name.slice(0,160)};
    if(typeof item.art==='string' && /^https:\/\/[^/]+\.mzstatic\.com\//i.test(item.art) && item.art.length<1500)
      out[key].art=item.art;
  }
  return Object.keys(out).length?{sourceLabels:out}:{};
}
const uniq = <T>(a: T[]) => [...new Set(a)];

/** block ids of builds before 52 → today's ("discover" became radio + explore; the shortcut
 *  row is no longer a block — it is the pinned row under the greeting) */
const RENAMED: Record<string, HomeBlockId[]> = {
  curated: ['picks'],
  discover: ['radio', 'explore'],
  memory: ['memories'],
};
const upgradeIds = (list: unknown[]): unknown[] =>
  list.flatMap((x) => (typeof x === 'string' && RENAMED[x] ? RENAMED[x] : [x]));

/** Any saved value (or none) → a complete, valid layout. Blocks added by a newer build appear
 *  in their default place; unknown ids from an older / newer build are dropped. */
export function normalizeHome(raw: unknown): HomeLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<keyof HomeLayout, unknown>
  >;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const oldOrder = arr(r.order);
  let order = uniq(upgradeIds(oldOrder).filter(isBlock));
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
  const hiddenRaw = arr(r.hidden);
  // a hidden shortcut row (old builds) = nothing pinned
  const rowHidden = oldOrder.includes('doors') && hiddenRaw.includes('doors');
  const doors = rowHidden ? [] : uniq(doorsRaw.filter(isDoor)).slice(0, 4);
  return {
    order,
    hidden: uniq(upgradeIds(hiddenRaw).filter(isBlock)),
    folded: uniq(upgradeIds(arr(r.folded)).filter(isBlock)),
    doors: doorsRaw.length || Array.isArray(r.doors) ? doors : DEFAULT_HOME.doors,
    ...pinnedLabels(doors,r.sourceLabels),
    ...(r.habits===true ? {habits:true} : {}),
    ...(typeof r.showSessions==='boolean'?{showSessions:r.showSessions}:{}),
    ...(r.coverSize==='low' || r.coverSize==='medium' || r.coverSize==='high' ? {coverSize:r.coverSize} : {}),
    ...(r.coverStyle !== undefined ? { coverStyle: coverStyle(r.coverStyle) } : {}),
    hero:
      r.hero === 'accent' || r.hero === 'calm' || r.hero === 'aura' ? r.hero : DEFAULT_HOME.hero,
    motion: typeof r.motion === 'boolean' ? r.motion : DEFAULT_HOME.motion,
    insight: typeof r.insight === 'boolean' ? r.insight : DEFAULT_HOME.insight,
    moods: typeof r.moods === 'boolean' ? r.moods : DEFAULT_HOME.moods,
  };
}

/** The old Settings list of Home switches → the new layout (run once, when there is no layout) */
export function homeFromLegacy(hidden: string[] | undefined): HomeLayout {
  const h = new Set(hidden || []);
  const all = (...ids: string[]) => ids.every((x) => h.has(x));
  const out: HomeBlockId[] = [];
  if (h.has('quickPicks')) out.push('quick');
  if (h.has('recent')) out.push('resume');
  if (all('recent', 'smartNew', 'smartTop', 'smartForgotten')) out.push('library');
  if (h.has('albums')) out.push('albums');
  if (all('charts', 'global')) out.push('charts');
  if (h.has('radio')) out.push('radio');
  if (all('audius', 'genres')) out.push('explore');
  return { ...DEFAULT_HOME, hidden: out, doors: h.has('quickActions') ? [] : DEFAULT_HOME.doors };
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

/** pin / unpin a shortcut. When full, require an explicit, still present replacement target. */
export function pinDoor(cur: HomeLayout, id: DoorId, target?: DoorId): { layout: HomeLayout; replaced?: DoorId } {
  if (cur.doors.includes(id))
    return { layout: { ...cur, doors: cur.doors.filter((d) => d !== id) } };
  if (cur.doors.length >= 4) {
    if (!target || !cur.doors.includes(target)) return { layout: cur };
    const replaced = target;
    return { layout: { ...cur, doors: cur.doors.map(d => d === target ? id : d) }, replaced };
  }
  return { layout: { ...cur, doors: [...cur.doors, id] } };
}

export const toggleIn = <T>(list: T[], id: T, on: boolean): T[] =>
  on ? uniq([...list, id]) : list.filter((x) => x !== id);
