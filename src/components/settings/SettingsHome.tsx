import {useAiOnline} from '../../services/net/aiAvailability';
// Settings › the front page: a short, grouped list of doors (iOS Settings style). Each row opens
// its own page; the everyday, personal things come first, the technical ones sit lower down.

import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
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

const PAGES: Record<SettingsPageId, { vi: string; en: string; icon: IconName; tint: string }> = {
  ai: { vi: 'AI & Quyền riêng tư', en: 'AI & Privacy', icon: 'sparkles', tint: '#D6A84F' },
  player: { vi: 'Trình phát', en: 'Player', icon: 'disc', tint: '#F472B6' },
  look: { vi: 'Giao diện & màu sắc', en: 'Look & Colours', icon: 'color-palette', tint: '#A78BFA' },
  tabs: {
    vi: 'Thanh tab & khởi động',
    en: 'Tab Bar & Launch',
    icon: 'albums',
    tint: '#F97316',
  },
  backdrop: { vi: 'Nền & hiệu ứng', en: 'Background & Effects', icon: 'sparkles', tint: '#60A5FA' },
  motion: { vi: 'Chiều sâu & chuyển động', en: 'Depth & Motion', icon: 'cube', tint: '#2DD4BF' },
  lyrics: { vi: 'Lời bài hát', en: 'Lyrics', icon: 'chatbubble-ellipses', tint: '#38BDF8' },
  video: { vi: 'Video âm nhạc', en: 'Music Video', icon: 'film', tint: '#FB7185' },
  icon: { vi: 'Biểu tượng ứng dụng', en: 'App Icon', icon: 'apps', tint: '#FBBF24' },
  playback: {
    vi: 'Phát nhạc & chất lượng',
    en: 'Playback & Quality',
    icon: 'musical-notes',
    tint: '#34D399',
  },
  controls: {
    vi: 'Điều khiển & tiện ích',
    en: 'Controls & Extras',
    icon: 'hand-left',
    tint: '#F59E0B',
  },
  sources: {
    vi: 'Nguồn nhạc & Modules',
    en: 'Sources & Modules',
    icon: 'git-network',
    tint: '#22D3EE',
  },
  scrobble: { vi: 'Scrobble', en: 'Scrobbling', icon: 'radio', tint: '#EF4444' },
  library: {
    vi: 'Sao lưu & danh sách chặn',
    en: 'Backup & Blocked',
    icon: 'archive',
    tint: '#94A3B8',
  },
  performance: {
    vi: 'Hiệu năng & pin',
    en: 'Performance & Battery',
    icon: 'speedometer',
    tint: '#10B981',
  },
  storage: { vi: 'Dung lượng', en: 'Storage', icon: 'pie-chart', tint: '#8E8E93' },
  language: { vi: 'Ngôn ngữ', en: 'Language', icon: 'language', tint: '#818CF8' },
  credits: { vi: 'Giới thiệu & ghi công', en: 'About & Credits', icon: 'heart', tint: '#F43F5E' },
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
    'tự lắng',
    'tập trung',
    'focus',
    'kiểu trình phát',
    'player style',
    'flagship',
    'turntable',
    'đĩa than',
    'ipod',
    'poster',
    'bedside',
    'đồng hồ',
    'clock',
    'nền trình phát',
    'player background',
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
    'hiệu ứng mở app',
    'mở ứng dụng',
    'launch animation',
    'intro',
    'màn hình chờ',
    'splash',
    'lời chào',
    'greeting',
    'tên của bạn',
    'your name',
    'hiệu ứng chuyển động',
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
    'bìa nổi',
    'cover depth',
    'bìa toàn màn hình',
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
    'hiệu ứng lời',
    'cỡ chữ',
    'size',
    'nguồn lời',
    'offline lyrics',
    'giữ màn hình',
    'keep awake',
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
    '720p',
    'chất lượng video',
    'ambient video',
    'tự phát',
    'autoplay',
    'lưu mv',
    'lời dưới mv',
    'lời mv',
    'phụ đề',
    'subtitles',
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
    'nối theo nhịp',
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
    .trim();

export function searchSettings(q: string, vi: boolean): { id: SettingsPageId; hit?: string }[] {
  const n = fold(q);
  if (!n) return [];
  const out: { id: SettingsPageId; hit?: string; score: number }[] = [];
  (Object.keys(PAGES) as SettingsPageId[]).forEach((id) => {
    const title = fold(vi ? PAGES[id].vi : PAGES[id].en);
    const other = fold(vi ? PAGES[id].en : PAGES[id].vi);
    if (title.startsWith(n)) out.push({ id, score: 0 });
    else if (title.includes(n) || other.includes(n)) out.push({ id, score: 1 });
    else {
      const k = KEYWORDS[id].find((w) => fold(w).includes(n));
      if (k) out.push({ id, hit: k, score: fold(k).startsWith(n) ? 2 : 3 });
    }
  });
  return out.sort((a, b) => a.score - b.score).map(({ id, hit }) => ({ id, hit }));
}

/** Search results: same rows as the front page, with what matched underneath. */
export const SettingsSearchResults: React.FC<{
  query: string;
  vi: boolean;
  open: (id: SettingsPageId) => void;
}> = ({ query, vi, open }) => {
  const online=useAiOnline();
  const results = searchSettings(query, vi).filter(row=>online||row.id!=='ai');
  const {setActiveTab}=useHolySic();
  const term=fold(query);
  const journal=term.length>1&&['nhat ky am nhac','music journal'].some(s=>s.includes(term));
  if (!results.length&&!journal)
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
    <View style={[styles.group, { marginTop: 14 }]}>
      {journal&&<Tap testID="settings-journal" accessibilityRole="button" feedback="opacity"
        onPress={()=>{LibraryNav.open('journal');setActiveTab('library');}} style={styles.row}>
        <View style={[styles.iconBox,{backgroundColor:'#0E7490'}]}><Ionicons name="calendar" size={16} color="#FFFFFF"/></View>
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
            feedback="opacity"
            onPress={() => open(r.id)}
            style={styles.row}
            accessibilityRole="button"
            accessibilityLabel={vi ? m.vi : m.en}
          >
            <View style={[styles.iconBox, { backgroundColor: m.tint }]}>
              <Ionicons name={m.icon} size={16} color="#FFFFFF" />
            </View>
            <View style={[styles.rowBody, i > 0 && styles.rowDivider, { paddingVertical: 8 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.rowTitle, { flex: 0 }]} numberOfLines={1}>
                  {vi ? m.vi : m.en}
                </Text>
                {r.hit ? (
                  <Text style={styles.hitText} numberOfLines={1}>
                    {r.hit}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={UI.fg(0.32)} />
            </View>
          </Tap>
        );
      })}
    </View>
  );
};

export const SettingsHome: React.FC<{
  vi: boolean;
  fontFamily?: string;
  open: (id: SettingsPageId) => void;
}> = ({ vi, fontFamily, open }) => {
  const { prefs, perfSaver, updatePrefs, palette, haptic } = useHolySic();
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
      title: vi ? 'Trình phát' : 'Player',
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
                  plain: undefined,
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
        { id: 'playback' },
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
  const hiddenCount = groups.reduce((n, g) => n + g.rows.filter((r) => r.adv).length, 0);
  const setMode = (m: 'basic' | 'full') => {
    if (m === prefs.settingsMode) return;
    haptic('selection');
    updatePrefs({ settingsMode: m });
  };
  return (
    <View>
      <View style={styles.modeWrap}>
        <View style={styles.modeSeg} accessibilityRole="tablist">
          {(
            [
              { id: 'basic', vi: 'Gọn', en: 'Basic' },
              { id: 'full', vi: 'Đầy đủ', en: 'Everything' },
            ] as const
          ).map((o) => {
            const on = (prefs.settingsMode || 'basic') === o.id;
            return (
              <Tap
                key={o.id}
                onPress={() => setMode(o.id)}
                style={[styles.modeOpt, on && { backgroundColor: palette.accent }]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.modeText, { color: on ? palette.onAccent : UI.text }]}>
                  {vi ? o.vi : o.en}
                </Text>
              </Tap>
            );
          })}
        </View>
        <Text style={styles.modeHint}>
          {full
            ? vi
              ? 'Mọi trang cài đặt, kể cả nguồn nhạc, hiệu năng, dung lượng.'
              : 'Every page, including sources, performance and storage.'
            : vi
              ? `Những thứ dùng hằng ngày. ${hiddenCount} trang nâng cao đang ẩn — ô tìm kiếm vẫn thấy.`
              : `The everyday things. ${hiddenCount} advanced pages hidden — search still finds them.`}
        </Text>
      </View>
      {shown.map((g, gi) => (
        <View key={gi}>
          {g.title ? <Text style={styles.groupTitle}>{g.title}</Text> : null}
          <View style={[styles.group, !g.title && { marginTop: 18 }]}>
            {g.rows.map((r, i) => {
              const m = PAGES[r.id];
              return (
                <Tap
                  key={r.id}
                  feedback="opacity"
                  onPress={() => open(r.id)}
                  style={styles.row}
                  accessibilityRole="button"
                  accessibilityLabel={vi ? m.vi : m.en}
                >
                  <View style={[styles.iconBox, { backgroundColor: m.tint }]}>
                    <Ionicons name={m.icon} size={16} color="#FFFFFF" />
                  </View>
                  <View style={[styles.rowBody, i > 0 && styles.rowDivider]}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {vi ? m.vi : m.en}
                    </Text>
                    {r.detail ? (
                      <Text style={styles.rowDetail} numberOfLines={1}>
                        {r.detail}
                      </Text>
                    ) : null}
                    <Ionicons name="chevron-forward" size={16} color={UI.fg(0.32)} />
                  </View>
                </Tap>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
};

/** the bar on top of a settings page: ‹ Settings, and the page's name */
export const PageHeader: React.FC<{
  title: string;
  back: string;
  onBack: () => void;
  accent: string;
  fontFamily?: string;
}> = ({ title, back, onBack, accent, fontFamily }) => {
  // narrow phones: just the chevron (like UIKit when the title needs the room)
  const {width,fontScale}=useWindowDimensions();
  const narrow = width < 405 || fontScale>1.1 || title.length>22;
  return (
    <View style={styles.header}>
      <Tap
        onPress={onBack}
        feedback="opacity"
        hitSlop={10}
        style={styles.backBtn}
        accessibilityRole="button"
        accessibilityLabel={back}
      >
        <Ionicons name="chevron-back" size={22} color={accent} />
        {narrow ? null : (
          <Text style={[styles.backText, { color: accent }]} numberOfLines={1}>
            {back}
          </Text>
        )}
      </Tap>
      <Text
        style={[styles.headerTitle, { fontFamily }, narrow && { maxWidth: '76%' }]}
        numberOfLines={1}
      >
        {title}
      </Text>
    </View>
  );
};

const styles = themedSheet(() => ({
  modeWrap: { marginTop: 18 },
  modeSeg: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.07),
  },
  modeOpt: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  modeText: { fontSize: 14, fontWeight: '700' },
  modeHint: { color: UI.fg(0.5), fontSize: 12.5, lineHeight: 17, marginTop: 8, marginLeft: 4 },
  // Halo Noir: small gold capitals, like the kickers on Home
  groupTitle: {
    color: UI.gold,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.3,
    marginTop: 22,
    marginBottom: 8,
    marginLeft: 16,
  },
  group: {
    borderRadius: UI.radius??14,
    backgroundColor: UI.fg(0.06),
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
  },
  iconBox: {
    width: 29,
    height: 29,
    borderRadius: 7,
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
    paddingVertical: UI.spacing??undefined,
    marginLeft: 14,
    paddingRight: 14,
  },
  rowDivider: {
    borderTopWidth: 0.5,
    borderTopColor: UI.fg(0.1),
  },
  rowTitle: {
    flex: 1,
    minWidth: 0,
    color: UI.text,
    fontSize: 16,
    fontWeight: '500',
  },
  hitText: { color: UI.fg(0.5), fontSize: 13, marginTop: 2 },
  noResults: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  noResultsText: { color: UI.fg(0.55), fontSize: 15, textAlign: 'center' },
  rowDetail: {
    flexShrink: 1,
    maxWidth: '45%',
    color: UI.fg(0.5),
    fontSize: 15,
  },
  // a compact navigation bar: the page's own section headings stay the big titles below
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingTop: 2,
  },
  backBtn: {
    position: 'absolute',
    left: -6,
    zIndex: 1,
    flexDirection: 'row',
    alignItems: 'center',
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
    maxWidth: '52%',
  },
}));
