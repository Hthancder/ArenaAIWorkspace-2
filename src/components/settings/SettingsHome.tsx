import {useAiOnline} from '../../services/net/aiAvailability';
// Settings › the front page: a short, grouped list of doors (iOS Settings style). Each row opens
// its own page; the everyday, personal things come first, the technical ones sit lower down.

import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { PLAYER_STYLE_META } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { effectOf, LYRICS_EFFECTS } from '../player/LyricsView';
import { Tap } from '../ui/Tap';
import { storageDetail } from './StorageSettings';
import { scoreOf } from '../../services/perf/catalog';
import { activePack } from '../../services/ui/appearance';
import { LibraryNav } from '../../services/ui/libraryNav';

export type SettingsPageId =
  | 'ai'
  | 'player'
  | 'look'
  | 'tabs'
  | 'backdrop'
  | 'motion'
  | 'lyrics'
  | 'video'
  | 'icon'
  | 'playback'
  | 'controls'
  | 'sources'
  | 'scrobble'
  | 'library'
  | 'performance'
  | 'storage'
  | 'language'
  | 'credits';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const PAGES: Record<SettingsPageId, { vi: string; en: string; icon: IconName }> = {
  ai: { vi: 'AI & Quyền riêng tư', en: 'AI & Privacy', icon: 'sparkles' },
  player: { vi: 'Trình phát', en: 'Player', icon: 'disc' },
  look: { vi: 'Giao diện & màu sắc', en: 'Look & Colours', icon: 'color-palette' },
  tabs: {
    vi: 'Thanh tab & khởi động',
    en: 'Tab Bar & Launch',
    icon: 'albums',
  },
  backdrop: { vi: 'Nền & hiệu ứng', en: 'Background & Effects', icon: 'sparkles' },
  motion: { vi: 'Chiều sâu & chuyển động', en: 'Depth & Motion', icon: 'cube' },
  lyrics: { vi: 'Lời bài hát', en: 'Lyrics', icon: 'chatbubble-ellipses' },
  video: { vi: 'Video âm nhạc', en: 'Music Video', icon: 'film' },
  icon: { vi: 'Biểu tượng ứng dụng', en: 'App Icon', icon: 'apps' },
  playback: {
    vi: 'Phát nhạc & chất lượng',
    en: 'Playback & Quality',
    icon: 'musical-notes',
  },
  controls: {
    vi: 'Điều khiển & tiện ích',
    en: 'Controls & Extras',
    icon: 'hand-left',
  },
  sources: {
    vi: 'Nguồn nhạc & Modules',
    en: 'Sources & Modules',
    icon: 'git-network',
  },
  scrobble: { vi: 'Scrobble', en: 'Scrobbling', icon: 'radio' },
  library: {
    vi: 'Sao lưu & danh sách chặn',
    en: 'Backup & Blocked',
    icon: 'archive',
  },
  performance: {
    vi: 'Hiệu năng & pin',
    en: 'Performance & Battery',
    icon: 'speedometer',
  },
  storage: { vi: 'Dung lượng', en: 'Storage', icon: 'pie-chart' },
  language: { vi: 'Ngôn ngữ', en: 'Language', icon: 'language' },
  credits: { vi: 'Giới thiệu & ghi công', en: 'About & Credits', icon: 'heart' },
};

export const pageTitle = (id: SettingsPageId, vi: boolean) => (vi ? PAGES[id].vi : PAGES[id].en);

// What lives on each page, so the search finds a setting by what it does, not only by page name.
const KEYWORDS: Record<SettingsPageId, string[]> = {
  // Every term from AI-SETTINGS-SPEC §6, in both languages: a person who searches "ghi nhớ" or
  // "xoá dữ liệu" must land on the page that can actually do it, not on "no settings match".
  ai: [
    'ai', 'ai dj', 'artificial intelligence', 'trí tuệ nhân tạo',
    'privacy', 'quyền riêng tư',
    'provider', 'nhà cung cấp', 'model', 'mô hình', 'api key', 'endpoint', 'prompt',
    'memory', 'ghi nhớ', 'ghi chú', 'notes', 'điều dj nhớ',
    'consent', 'đồng ý', 'data sharing', 'dữ liệu gửi đi', 'chia sẻ dữ liệu',
    'conversation', 'cuộc trò chuyện', 'chat', 'trò chuyện',
    'clear', 'delete', 'xoá', 'xoá dữ liệu', 'delete ai data',
    'disconnect', 'ngắt kết nối', 'kiểm tra kết nối', 'connection',
    // The words the cards now use. Searching for a setting by what it is called on screen has to
    // work, or the rename quietly broke search: "context window" and "temperature" are what the
    // old card said, "nhớ lâu" and "cách diễn đạt" are what the new ones say.
    'context window', 'cửa sổ ngữ cảnh', 'trí nhớ', 'nhớ lâu', 'longer memory',
    'thông số nâng cao', 'advanced parameters', 'top_p', 'top p', 'seed', 'suy luận', 'reasoning', 'verbosity', 'penalty', 'temperature', 'độ ngẫu hứng', 'cách diễn đạt', 'timeout', 'thời hạn chờ',
  ],
  player: [
    'standby',
    'sạc',
    'charging',
    'nằm ngang',
    'đồng hồ',
    'tối giản',
    'minimal',
    'gọn',
    'tự lắng', 'làm mờ nút', 'dim controls',
    'tập trung',
    'focus',
    'kiểu trình phát',
    'player style', 'tùy chỉnh và mẫu', 'customize & presets', 'bố cục trình phát',
    'khi kéo thanh tua', 'scrub preview', 'khi mở trình phát', 'when the player opens', 'fade the buttons',
    'phổ nhạc trên thanh tua', 'seek spectrum', 'visualizer thanh tua', 'spectrum', 'lối tắt lời', 'lyrics shortcut',
    'bố cục hàng nút', 'toolbar layout', 'chỉ biểu tượng', 'icons only',
    'giữ lại khi tối giản', 'luôn hiện công cụ lời', 'always show lyrics tools',
    'flagship',
    'turntable',
    'đĩa than',
    'ipod',
    'poster',
    'bedside',
    'đồng hồ',
    'clock',
  ],
  tabs: [
    'thanh tab',
    'tab bar',
    'thứ tự tab',
    'tab order',
    'sắp xếp tab',
    'mở ứng dụng ở',
    'tab khởi động',
    'start tab',
    'open on',
    'nhãn tab',
    'tên tab',
    'tab labels',
  ],
  look: [
    'không gian', 'spaces', 'quy tắc', 'rules',
    'phong cách', 'signature', 'my styles', 'bộ giao diện',
    'theme pack',
    'gói giao diện',
    'phông tiêu đề',
    'tiêu đề lớn',
    'heading font',
    'title font',
    'serif',
    'new york',
    'giao diện',
    'sáng',
    'tối',
    'light',
    'dark',
    'màu nhấn',
    'accent',
    'font',
    'phông chữ',
    'oled',
    'đen tuyệt đối',
    'pure black',
    'theme',
    'chủ đề',
    'giao diện gọn',
    'gọn',
    'clean',
    'ẩn nhãn',
    'hide labels',
    'tiếng từ mv',
    'đã tải',
    'nhãn chất lượng',
    'trang chủ',
    'sửa trang chủ',
    'edit home',
    'lối tắt',
    'shortcuts',
    'ghim',
    'pin to home',
    'các mục',
    'home sections',
    'hào quang',
    'aura',
  ],
  motion: [
    'hiệu ứng chuyển động', 'tắt hiệu ứng chuyển động', 'giảm chuyển động', 'reduce motion',
    'motion effects',
    'con quay',
    'gyroscope',
    'nghiêng',
    'tilt',
    'parallax',
    '3d',
    'đĩa than',
    'vinyl',
    'hạt bụi',
    'cảnh nền',
    'chiều sâu',
    'độ dày',
    'pha lê',
    'crystal',
    'kính',
    'lời nổi khối',
    'tab scenes',
    'về giữa',
    're-centre',
    'dust',
  ],
  backdrop: [
    'nền',
    'sóng âm',
    'ánh bìa',
    'màu bài',
    'màu riêng',
    'sound bars',
    'cover glow',
    'song colour',
    'background',
    'ảnh nền',
    'wallpaper',
    'hình nền',
    'video nền',
    'gif',
    'ảnh riêng',
    'photo',
    'ambient',
    'visualizer',
    'màu nền',
    'thanh tab',
    'tab bar',
    'mờ',
    'blur',
  ],
  lyrics: [
    'màn hình khoá',
    'màn hình khóa',
    'lock screen',
    'lời',
    'lyrics',
    'karaoke',
    'hiệu ứng lời', 'hiệu ứng và kiểu chữ', 'kiểu chữ lời', 'chuyển dòng lời', 'chuyển cảnh lời',
    'lyric transitions', 'effects and typography', 'song lyrics', 'lyrics font',
    'cỡ chữ',
    'size',
    'nguồn lời',
    'offline lyrics', 'lời ngoại tuyến', 'lời offline', 'dọn lời tự lưu', 'clear cached lyrics',
    'pip',
    'picture in picture',
    'cửa sổ nổi',
    'thanh lời',
    'bìa vuông',
    'lời dọc',
    'giải mã',
    'bóng nảy',
    'karaoke',
    'viết tay',
    'tin nhắn',
    'chat',
    'decode',
    'sing-along',
    'handwriting',
  ],
  video: [
    'mv',
    'music video',
    'video',
    '360p', '480p', '720p', '1080p', 'chất lượng tối đa', 'max quality',
    'ánh sáng khi ẩn MV', 'ánh sáng từ video', 'lệch hình', 'khớp MV với nhạc', 'video timing',
    'chất lượng video',
    'ambient video',
    'tự phát',
    'autoplay',
    'lời dưới mv',
    'lời mv',
    'phụ đề dưới MV', 'subtitles below MV',
    'toàn màn hình',
    'full screen',
  ],
  icon: ['biểu tượng', 'icon', 'app icon', 'skin'],
  playback: [
    'chỉ báo tải',
    'tiến trình tải',
    'download indicator',
    'download progress',
    'đảo nổi',
    'island',
    'midi',
    'piano',
    'dương cầm',
    'nhạc cụ',
    'instrument',
    'soundfont',
    'generaluser',
    'chất lượng',
    'quality',
    'lossless',
    'flac',
    'bit-perfect',
    'crossfade',
    'jukebox',
    'nối theo nhịp', 'nối bài', 'nối nhạc', 'chuyển bài mượt',
    'beat blend',
    'gapless',
    'chuyển bài',
    'âm lượng',
    'normalize',
    'preview',
    '30 giây',
    'bộ nhớ đệm',
    'cache',
    'tải xuống',
    'download',
    'tải kèm lời',
    'tải kèm mv',
    'hỏi khi tải',
  ],
  controls: [
    'thuận tay', 'tay trái', 'tay phải', 'tầm với', 'dãy công cụ', 'cử chỉ',
    'handedness', 'left hand', 'right hand', 'lower reach', 'toolbar', 'gestures',
    'âm báo', 'tai nghe', 'headphones', 'chime',
    'banner',
    'banner đổi bài',
    'thông báo',
    'notification',
    'đổi bài',
    'song banner',
    'lắc',
    'shake',
    'rung',
    'haptic',
    'vuốt',
    'swipe',
    'hẹn giờ',
    'sleep timer',
    'nhãn tab',
    'tab labels',
    'ngoại tuyến',
    'offline',
    'mở trình phát',
    'xoay',
    'xoay ngang',
    'màn hình ngang',
    'rotate',
    'landscape',
    'giữ màn hình', 'keep awake', 'mở trình phát khi chọn bài', 'chuyển bài bằng cách vuốt',
    'phím tắt',
    'shortcuts',
  ],
  sources: [
    'nguồn',
    'source',
    'module',
    'monochrome',
    'jiosaavn',
    'innertube',
    'youtube',
    'itunes',
    'netease',
    'kugou',
    'soundcloud',
    'bandcamp',
    'zing',
    'zing mp3',
    'nhạc việt',
    'invidious',
    'deezer',
    'spotify',
    'drm',
    'thứ tự nguồn',
  ],
  scrobble: ['scrobble', 'last.fm', 'lastfm', 'listenbrainz'],
  library: [
    'xóa lịch sử nghe', 'lịch sử', 'xóa nhật ký', 'nhật ký', 'clear listening history', 'journal',
    'sao lưu tự động',
    'auto backup',
    'cập nhật',
    'update',
    'phiên bản',
    'version',
    'sao lưu',
    'backup',
    'khôi phục',
    'restore',
    'chặn',
    'block',
    'xuất',
    'export',
    'nhập',
    'import',
    'xoá dữ liệu',
  ],
  performance: [
    'hiệu năng',
    'performance',
    'pin',
    'battery',
    'tiết kiệm pin',
    'battery saver',
    'fps',
    'khung hình',
    'frame rate',
    'giật',
    'lag',
    'mượt',
    'smooth',
    'nóng',
    'hot',
    'nhiệt',
    'thermal',
    'cấu hình',
    'thông số',
    'specs',
    'cpu',
    'ram',
    'bộ nhớ',
    'tối ưu',
    'optimise',
    'optimize',
    'chế độ nguồn điện thấp',
    'low power',
    'đo',
    'benchmark',
    'tần số cảm biến',
    'sensor rate',
    'đồng hồ hiệu năng',
    'meter',
    'hud',
  ],
  storage: [
    'dung lượng',
    'storage',
    'bộ nhớ',
    'bộ nhớ đệm',
    'cache',
    'dọn dẹp',
    'xoá',
    'clean',
    'giải phóng',
    'free space',
    'tệp tạm',
    'temp',
    'bài đã tải',
    'downloads',
    'nhạc cụ',
    'instruments',
    'tải dở',
    'mv đã lưu',
    'saved videos',
  ],
  language: ['ngôn ngữ', 'language', 'tiếng việt', 'english'],
  credits: [
    'giới thiệu',
    'about',
    'ghi công',
    'credits',
    'giấy phép',
    'license',
    'gpl',
    'phiên bản',
    'version',
  ],
};

/** lower-case, no accents (đ → d): "Nen" finds "Nền" */
const fold = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[\s-]+/g, ' ')
    .trim();

// Deep links are part of the index, so an ambiguous prefix still opens the main page.
const PANEL_TERMS = [
  { page: 'lyrics', panel: 'lyricDisplay', vi: 'Hiển thị lời · Toàn màn hình và thanh thu nhỏ', en: 'Lyrics display · Full screen & MiniPlayer', words: [
    'hiển thị lời','phụ đề toàn màn hình','lời toàn màn hình','lời trên bìa','giữ màn hình sáng',
    'giữ màn hình sáng khi xem lời','không khóa màn hình khi xem lời',
    'lyrics display','full-screen lyrics','full-screen subtitles','lyrics on cover','lời trên miniplayer','lời trên mini player','chạy lời bài hát trên miniplayer','lời thanh thu nhỏ','mini player lyrics','miniplayer lyrics','live lyrics ticker','keep screen on','keep the screen on for lyrics',
  ] },
  { page: 'lyrics', panel: 'lyricSources', vi: 'Nguồn lời · Nguồn trực tuyến', en: 'Lyrics sources · Online providers', words: [
    'nguồn lời','nguồn lời trực tuyến','lyrics sources','lyric sources','YouLyPlus','Zing MP3','LRCLib','NetEase','Kugou','Lyrics.ovh',
  ] },
  { page: 'controls', panel: 'songCue', vi: 'Âm báo đổi bài · Rung và âm riêng', en: 'Song change · Sound & vibration', words: [
    'âm báo', 'âm báo đổi bài', 'rung khi đổi bài', 'âm riêng', 'tệp âm báo', 'thử âm báo',
    'song change sound', 'vibrate on change', 'custom cue', 'chime', 'preview cue',
  ] },
  { page: 'backdrop', panel: 'cover', vi: 'Hiệu ứng bìa toàn màn hình', en: 'Full-screen cover effects', words: [
    'bìa nổi', 'bìa toàn màn hình', 'nền toàn màn hình', 'phản chiếu', 'hiệu ứng bìa', 'tắt hiệu ứng bìa',
    'ánh sáng toàn màn hình', 'cover depth', 'full screen cover', 'reflection', 'cover effects', 'mirror',
  ] },
  { page: 'backdrop', panel: 'player', vi: 'Nền trình phát · Ánh sáng', en: 'Player background · Light', words: [
    'nền trình phát', 'nền player', 'màu nền player', 'màu nền trình phát', 'ánh sáng', 'ánh sáng quanh bìa',
    'ánh sáng nhịp theo nhạc', 'tắt ánh sáng', 'lan sáng', 'ánh sáng ambient', 'ambient', 'ambient light',
    'chuyển sắc', 'đan màu', 'tông tối', 'player background', 'player light', 'cover light', 'apple mesh',
    'cover gradient', 'dark tone', 'solid oled', 'breathe with the music',
  ] },
  { page: 'player', panel: 'ending', vi: 'Chuyển cảnh cuối bài · Toàn ứng dụng', en: 'Song endings · Everywhere', words: [
    'chuyển cảnh cuối bài', 'hiệu ứng cuối bài', 'song endings',
  ] },
  { page: 'player', panel: 'vocalTail', vi: 'Hết lời · Toàn ứng dụng', en: 'After vocals · Everywhere', words: [
    'hết lời', 'khép màn lời', 'sau câu hát cuối', 'giữ câu cuối', 'hồi tưởng',
    'after vocals', 'lyric curtain', 'hold the line', 'reprise',
  ] },
  { page: 'player', panel: 'coverEnd', vi: 'Hết bài · Toàn ứng dụng', en: 'End of track · Everywhere', words: [
    'hết bài', 'khép màn', 'khi bài kết thúc', 'mờ dần', 'gợn sóng', 'end of track', 'curtain', 'fade to dusk', 'ripple',
  ] },
  { page: 'motion', panel: 'launch', vi: 'Hiệu ứng mở app · Lời chào', en: 'Launch animation · Greeting', words: [
    'hiệu ứng mở app', 'xem thử hiệu ứng mở app', 'mở ứng dụng', 'launch animation', 'intro', 'màn hình chờ',
    'splash', 'lời chào', 'greeting', 'tên của bạn', 'tên để chào', 'your name',
  ] },
  { page: 'video', panel: 'fit', vi: 'Vừa khung MV · Dọc và ngang', en: 'Video framing · Portrait and landscape', words: [
    'vừa khung mv','lấp khung mv','mv toàn màn hình','khung dọc','khung ngang','không cắt mv','video framing',
    'fullscreen video fit','fit video','crop video','landscape fit','portrait fit',
  ] },
  { page: 'storage', panel: 'downloadStorage', vi: 'Bài đã tải · Dung lượng theo loại', en: 'Downloads · Storage by type', words: [
    'dung lượng nhạc tải','dung lượng lossless','dung lượng bài đã tải','dung lượng theo loại',
    'download storage','storage by type','lossless storage',
  ] },
  { page: 'lyrics', panel: 'pipWindow', vi: 'Cửa sổ nổi · Bố cục và lời', en: 'Floating window · Layout and lyrics', words: [
    'pip','cửa sổ nổi','picture in picture','bố cục pip','thẻ nhạc pip','floating window',
  ] },
  { page: 'lyrics', panel: 'pipLyrics', vi: 'Cửa sổ nổi · Hiệu ứng lời', en: 'Floating window · Lyric effects', words: [
    'hiệu ứng pip','hiệu ứng lời trong pip','hiệu ứng lời thẻ','kiểu lời cửa sổ nổi','pip lyrics effect','card lyrics effect',
  ] },
  { page: 'lyrics', panel: 'lyricStyle', vi: 'Kiểu lời nhạc · Hiệu ứng gốc', en: 'Lyrics style · Classic effects', words: [
    'gõ chữ','hiệu ứng gốc','mưa chữ','lấy nét','toả sáng','tỏa sáng','chiều sâu lời','kiểu lời nhạc','kiểu chữ lời',
    'typewriter','classic effects','lyric effects','rain words','lyrics focus','lyrics glow',
  ] },
  { page: 'video', panel: 'save', vi: 'Độ nét khi lưu MV', en: 'Saved video quality', words: [
    'lưu mv', 'độ nét khi lưu mv', 'bản lưu offline', 'offline copies', 'saved video quality', 'download quality',
  ] },
] as const;
export type SettingsPanel = typeof PANEL_TERMS[number]['panel'] | 'app';
type Match = { id: SettingsPageId; hit?: string; panel?: SettingsPanel };
type OpenSetting = (id: SettingsPageId, panel?: SettingsPanel) => void;

export function searchSettings(q: string, vi: boolean): Match[] {
  const n = fold(q);
  if (!n) return [];
  const out: (Match & { score: number })[] = [];
  const matches = n.length < 3 ? [] : PANEL_TERMS.filter(p => p.words.some(w => fold(w).startsWith(n)));
  (Object.keys(PAGES) as SettingsPageId[]).forEach((id) => {
    const panels = matches.filter(p => p.page === id);
    const generic = panels.length && [PAGES[id].vi, PAGES[id].en, ...KEYWORDS[id]].some(w => fold(w).includes(n));
    const panel = panels.find(p => p.words.some(w => fold(w) === n))
      ?? (!generic && panels.length === 1 ? panels[0] : undefined);
    const title = fold(vi ? PAGES[id].vi : PAGES[id].en);
    const other = fold(vi ? PAGES[id].en : PAGES[id].vi);
    if (panel) {
      out.push({ id, panel: panel.panel, hit: vi ? panel.vi : panel.en, score: 0 });
    } else if (title.startsWith(n)) out.push({ id, score: 0 });
    else if (title.includes(n) || other.includes(n)) out.push({ id, score: 1 });
    else {
      const k = KEYWORDS[id].find((w) => fold(w).includes(n));
      if (k) out.push({ id, hit: k, score: fold(k).startsWith(n) ? 2 : 3 });
      else if (panels.length) out.push({ id, score: 3 });
    }
  });
  return out.sort((a, b) => a.score - b.score).map(({ id, hit, panel }) => ({ id, hit, panel }));
}

// Keep these actions together in Listening. The search index only contains
// feature names; nothing from the listener's library or listening history.
const tools = [
  { id: 'equalizer', icon: 'options', title: 'Audio Lab & EQ', words: ['AutoEQ', '8D', 'reverb', 'equalizer', 'bộ chỉnh âm', 'âm thanh'] },
  { id: 'recap', icon: 'id-card', title: 'HolySic Recap ID', words: ['thống kê', 'tổng kết', 'thẻ nghe nhạc', 'stats', 'listener card'] },
] as const;
function ToolRow({ item, vi }: { item: typeof tools[number]; vi: boolean }) {
  const { setIsAudioLabOpen, setIsRecapOpen } = useHolySic();
  const audio = item.id === 'equalizer';
  const detail = audio ? 'AutoEQ · 8D · Reverb' : vi ? 'Thống kê nghe nhạc' : 'Stats & listener card';
  return <Tap accessibilityRole="button" accessibilityLabel={item.title} accessibilityHint={detail}
    testID={'settings-tool-' + item.id} feedback="opacity" style={styles.row}
    onPress={() => audio ? setIsAudioLabOpen(true) : setIsRecapOpen(true)}>
    <View style={styles.iconBox}>
      <Ionicons name={item.icon} size={18} color={UI.icon}/>
    </View>
    <View style={[styles.rowBody, styles.rowDivider]}>
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle}>{item.title}</Text>
        <Text style={styles.rowDetail}>{detail}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={UI.text2}/>
    </View>
  </Tap>;
}

/** Search results: same rows as the front page, with what matched underneath. */
export const SettingsSearchResults: React.FC<{
  query: string;
  vi: boolean;
  open: OpenSetting;
}> = ({ query, vi, open }) => {
  const online=useAiOnline();
  const results = searchSettings(query, vi).filter(row=>online||row.id!=='ai');
  const {setActiveTab}=useHolySic();
  const term=fold(query);
  const journal=term.length>1&&['nhat ky am nhac','music journal'].some(s=>s.includes(term));
  const actions = tools.filter(item => term.length > 1 && [item.title, ...item.words].some(w => fold(w).includes(term)));
  if (!results.length && !journal && !actions.length)
    return (
      <View style={styles.noResults}>
        <Ionicons name="search" size={28} color={UI.fg(0.3)} />
        <Text style={styles.noResultsText}>
          {vi
            ? `Không có cài đặt nào khớp “${query.trim()}”`
            : `No settings match “${query.trim()}”`}
        </Text>
      </View>
    );
  return (
    <View style={styles.group} testID="settings-results">
      {journal&&<Tap testID="settings-journal" accessibilityRole="button" feedback="opacity"
        onPress={()=>{LibraryNav.open('journal');setActiveTab('library');}} style={styles.row}>
        <View style={styles.iconBox}><Ionicons name="calendar-outline" size={18} color={UI.icon}/></View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{vi?'Nhật ký âm nhạc':'Music journal'}</Text>
          <Ionicons name="chevron-forward" size={16} color={UI.text2}/>
        </View>
      </Tap>}
      {results.map((r, i) => {
        const m = PAGES[r.id];
        return (
          <Tap
            key={r.id}
            testID={'setting-row-' + r.id}
            accessibilityHint={r.hit}
            feedback="opacity"
            onPress={() => open(r.id, r.panel)}
            style={styles.row}
            accessibilityRole="button"
            accessibilityLabel={vi ? m.vi : m.en}
          >
            <View style={styles.iconBox}>
              <Ionicons name={m.icon} size={18} color={UI.icon} />
            </View>
            <View style={[styles.rowBody, (journal || i > 0) && styles.rowDivider, { paddingVertical: 8 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.rowTitle}>
                  {vi ? m.vi : m.en}
                </Text>
                {r.hit ? (
                  <Text style={styles.hitText}>
                    {r.hit}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={UI.fg(0.32)} />
            </View>
          </Tap>
        );
      })}
      {actions.map(item => <ToolRow key={item.id} item={item} vi={vi}/>)}
    </View>
  );
};

export const SettingsHome: React.FC<{
  vi: boolean;
  fontFamily?: string;
  open: OpenSetting;
}> = ({ vi, fontFamily, open }) => {
  const { prefs, perfSaver, updatePrefs, palette, haptic } = useHolySic();
  const { width:screenWidth,fontScale:scale } = useWindowDimensions();
  const perfScore = scoreOf(prefs);
  const perfDetail = perfSaver.active
    ? vi
      ? 'Đang tiết kiệm'
      : 'Saving'
    : `${
        {
          light: vi ? 'Nhẹ' : 'Light',
          balanced: vi ? 'Cân bằng' : 'Balanced',
          heavy: vi ? 'Nặng' : 'Heavy',
          max: vi ? 'Tối đa' : 'Max',
        }[perfScore.level]
      } · ${perfScore.score}`;
  const style = PLAYER_STYLE_META.find((m) => m.id === prefs.playerStyle);
  const effect = LYRICS_EFFECTS.find((e) => e.id === effectOf(prefs.lyricsEffect));
  const pack = activePack(prefs);
  const startLabel = {
    home: vi ? 'Trang chủ' : 'Home',
    search: vi ? 'Mở ở Tìm kiếm' : 'Opens on Search',
    library: vi ? 'Mở ở Thư viện' : 'Opens on Library',
  }[prefs.startTab || 'home'];
  const full = prefs.settingsMode === 'full';
  const groups: {
    title: string;
    rows: { id: SettingsPageId; detail?: string; adv?: boolean }[];
  }[] = [
    {
      // what plays: the player screen and what it shows
      title: vi ? 'Khi đang phát' : 'Now playing',
      rows: [
        {
          id: 'player',
          detail: style
            ? (vi ? style.titleVi : style.titleEn) +
              (prefs.playerMinimal ? (vi ? ' · Tối giản' : ' · Minimal') : '')
            : undefined,
        },
        { id: 'lyrics', detail: effect ? (vi ? effect.vi : effect.en) : undefined },
        {
          id: 'video',
          adv: true,
          detail: prefs.musicVideo ? (vi ? 'Bật' : 'On') : vi ? 'Tắt' : 'Off',
        },
      ],
    },
    {
      // how the app looks everywhere
      title: vi ? 'Giao diện' : 'Appearance',
      rows: [
        { id: 'look', detail: pack ? (vi ? pack.vi : pack.en) : undefined },
        {
          id: 'tabs',
          detail: prefs.startTab && prefs.startTab !== 'home' ? startLabel : undefined,
        },
        {
          id: 'backdrop',
          detail: prefs.pureBlack
            ? undefined
            : (
                {
                  plain: vi ? 'Ứng dụng · Trình phát · Bìa' : 'App · Player · Cover',
                  color: vi ? 'Màu riêng' : 'Colour',
                  artwork: vi ? 'Màu bài' : 'Song colour',
                  ambient: vi ? 'Ánh bìa' : 'Cover glow',
                  visualizer: vi ? 'Sóng âm' : 'Sound bars',
                  media: prefs.appBgMedia
                    ? prefs.appBgMedia.kind === 'video'
                      ? 'Video'
                      : prefs.appBgMedia.kind === 'gif'
                        ? 'GIF'
                        : vi
                          ? 'Ảnh'
                          : 'Photo'
                    : undefined,
                } as Record<string, string | undefined>
              )[prefs.appBackdrop || 'plain'],
        },
        {
          id: 'motion',
          adv: true,
          detail:
            prefs.motionFx === 'off'
              ? vi
                ? 'Tắt'
                : 'Off'
              : (
                  {
                    low: vi ? 'Nhẹ' : 'Subtle',
                    medium: vi ? 'Vừa' : 'Medium',
                    high: vi ? 'Mạnh' : 'Strong',
                  } as Record<string, string>
                )[prefs.motionFx || 'medium'],
        },
        { id: 'icon' },
      ],
    },
    {
      title: vi ? 'Nghe nhạc' : 'Listening',
      rows: [
        { id: 'playback', detail: prefs.jukeboxMode && prefs.jukeboxMode !== 'off' ? 'Jukebox' : undefined },
        {
          id: 'controls',
          // the extras that are on, at a glance
          detail:
            [prefs.songCue && prefs.songCue!=='off'?(vi?'Âm báo':'Chime'):'',prefs.songCueVibrate?(vi?'Rung':'Vibration'):'',prefs.trackBanner ? 'Banner' : '', prefs.shakeSkip ? (vi ? 'Lắc' : 'Shake') : '']
              .filter(Boolean)
              .join(' · ') || undefined,
        },
      ],
    },
    {

      title: vi ? 'Hệ thống' : 'System',
      rows: [
        { id: 'ai' },
        { id: 'performance', adv: true, detail: perfDetail },
        { id: 'sources', adv: true },
        { id: 'scrobble', adv: true },
        { id: 'library' },
        { id: 'storage', adv: true, detail: storageDetail(vi) },
        { id: 'language', detail: vi ? 'Tiếng Việt' : 'English' },
      ],
    },
    { title: '', rows: [{ id: 'credits' }] },
  ];
  // Basic: the everyday pages only (search still finds every setting)
  const online=useAiOnline();
  const shown = groups
    .map((g) => ({ ...g, rows: g.rows.filter(r=>(full||!r.adv)&&(online||r.id!=='ai')) }))
    .filter((g) => g.rows.length > 0);
  const columns=screenWidth>=800&&scale<=1.25;
  const setMode = (m: 'basic' | 'full') => {
    if (m === prefs.settingsMode) return;
    haptic('selection');
    updatePrefs({ settingsMode: m });
  };
  const renderGroup = (g:typeof shown[number],first=false) => (
    <View key={g.title||'credits'} style={!g.title&&styles.endGroup}>
      {g.title&&<View style={[styles.groupHead,first&&styles.firstHead]}>
        <Text accessibilityRole="header" style={styles.groupTitle}>{g.title}</Text>
        {first&&<Tap testID="settings-advanced-view" accessibilityRole="button" accessibilityState={{expanded:full}} aria-expanded={full}
          accessibilityLabel={vi?'Cài đặt nâng cao':'Advanced settings'}
          accessibilityHint={vi?'Tìm kiếm luôn thấy cả mục nâng cao':'Search always finds advanced pages'}
          feedback="opacity" onPress={()=>setMode(full?'basic':'full')} style={styles.modeToggle}>
          <Ionicons name={full?'checkmark-circle':'add-circle-outline'} size={18}
            color={full?palette.accent:UI.icon}/>
          <Text style={[styles.modeText,full&&{color:palette.accent}]}>
            {vi?'Nâng cao':'Advanced'}
          </Text>
        </Tap>}
      </View>}
      <View style={styles.group}>
        {g.rows.map((r,i)=>{
          const m=PAGES[r.id];
          return <Tap key={r.id} testID={'setting-row-'+r.id} accessibilityHint={r.detail}
            feedback="opacity" onPress={()=>open(r.id)} style={styles.row}
            accessibilityRole="button" accessibilityLabel={vi?m.vi:m.en}>
            <View style={styles.iconBox}>
              <Ionicons name={m.icon} size={18} color={UI.icon}/>
            </View>
            <View style={[styles.rowBody,i>0&&styles.rowDivider]}>
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{vi?m.vi:m.en}</Text>
                {r.detail&&<Text style={styles.rowDetail}>{r.detail}</Text>}
              </View>
              <Ionicons name="chevron-forward" size={16} color={UI.text2}/>
            </View>
          </Tap>;
        })}
        {g.rows.some(r=>r.id==='playback')&&tools.map(item=><ToolRow key={item.id} item={item} vi={vi}/>)}
      </View>
    </View>
  );
  return <View testID="settings-directory">
    <View style={columns&&styles.twoColumns}>
      <View style={columns&&styles.directoryColumn}>
        {shown.slice(0,2).map((g,i)=>renderGroup(g,i===0))}
      </View>
      <View style={columns&&styles.directoryColumn}>
        {shown.slice(2,-1).map(g=>renderGroup(g))}
      </View>
    </View>
    {renderGroup(shown[shown.length-1])}
  </View>;
};

/** the bar on top of a settings page: ‹ Settings, and the page's name */
export const PageHeader: React.FC<{
  title: string;
  back: string;
  onBack: () => void;
  accent: string;
  fontFamily?: string;
  trailing?: React.ReactNode;
  nested?: boolean;
}> = ({ title, back, onBack, accent, fontFamily, trailing, nested }) => {
  // narrow phones: just the chevron (like UIKit when the title needs the room)
  const {width,height,fontScale}=useWindowDimensions();
  const narrow = width < 405 || height < 500 || fontScale>1.1 || title.length>22 || back.length>10;
  // A contextual Back is part of the hierarchy, not the directory button.
  // Keep the destination readable without laying it over the offline slot.
  const compactRow=narrow || nested || !!trailing;
  return (
    <View style={[styles.header,compactRow&&styles.inlineHeader]}>
      <Tap
        onPress={onBack}
        feedback="opacity"
        testID="settings-back"
        style={[styles.backBtn,compactRow&&styles.inlineBack]}
        accessibilityRole="button"
        accessibilityLabel={back}
      >
        <Ionicons name="chevron-back" size={22} color={accent} />
        {compactRow ? null : (
          <Text style={[styles.backText, { color: accent }]} numberOfLines={1}>
            {back}
          </Text>
        )}
      </Tap>
      <View style={[styles.headerCopy,compactRow&&styles.inlineCopy]}>
        <Text style={[styles.headerTitle,{fontFamily},compactRow&&styles.inlineTitle]}
          accessibilityRole="header">{title}</Text>
        {nested&&<Text testID="settings-parent-name" style={styles.parentLabel} numberOfLines={1}>{back}</Text>}
      </View>
      {!!trailing&&<View pointerEvents="none" style={styles.headerTail}>{trailing}</View>}
    </View>
  );
};

const styles = themedSheet(() => ({
  twoColumns:{flexDirection:'row',alignItems:'flex-start',gap:24},
  directoryColumn:{flex:1,minWidth:0},
  groupHead:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:8,
    marginTop:16,paddingHorizontal:7,marginBottom:5,minHeight:20},
  firstHead:{marginTop:2,marginBottom:0,minHeight:44},
  groupTitle:{
    color:UI.text2,fontSize:12,fontWeight:'700',letterSpacing:.6,
    flexGrow:1,flexShrink:1,paddingVertical:2,
  },
  modeToggle:{minHeight:44,flexDirection:'row',alignItems:'center',
    gap:6,paddingHorizontal:4,flexShrink:1,paddingVertical:4},
  modeText:{color:UI.text,fontSize:13,fontWeight:'600',flexShrink:1},
  endGroup:{marginTop:18},
  group:{
    borderTopWidth:StyleSheet.hairlineWidth,borderBottomWidth:StyleSheet.hairlineWidth,
    borderColor:UI.fg(.16),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 7,
  },
  iconBox: {
    width: 24,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    paddingVertical: UI.spacing ?? 8,
    marginLeft: 9,
    paddingRight: 6,
  },
  rowDivider: {
    borderTopWidth: 0.5,
    borderTopColor: UI.fg(0.1),
  },
  rowCopy: {flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 3},
  rowTitle: {flexGrow: 1, flexShrink: 1, maxWidth: '100%', color: UI.text, fontSize: 16, fontWeight: '600'},
  hitText: { color: UI.text2, fontSize: 13, marginTop: 2 },
  noResults: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  noResultsText: { color: UI.fg(0.55), fontSize: 15, textAlign: 'center' },
  rowDetail: { flexShrink: 1, maxWidth: '100%', color: UI.text2, fontSize: 14 },
  // a compact navigation bar: the page's own section headings stay the big titles below
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingTop: 2,
  },
  headerCopy:{maxWidth:'57%',minWidth:0},
  inlineHeader:{justifyContent:'flex-start',gap:5},
  inlineBack:{position:'relative',left:0,paddingRight:0,justifyContent:'center',marginLeft:-7},
  inlineCopy:{flex:1,maxWidth:'100%',paddingVertical:3},
  headerTail:{flexShrink:0,alignItems:'center',justifyContent:'center'},
  inlineTitle:{textAlign:'left'},
  parentLabel:{color:UI.text2,fontSize:12,marginTop:2},
  backBtn: {
    position: 'absolute',
    left: -6,
    zIndex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingVertical: 6,
    paddingRight: 8,
  },
  backText: {
    fontSize: 17,
    fontWeight: '500',
  },
  headerTitle: {
    color: UI.text,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
}));
