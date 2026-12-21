// Settings › Performance: every feature that costs noticeable frame time, CPU or battery, how
// much, when it costs it, and how to make it lighter.
//
// The cost points are HolySic's own estimates from profiling the effects (what each one draws,
// per frame, on which thread) — a relative scale, 0 = free, ~6 = a full-screen effect redrawn
// every frame. They add up to the load score. The live numbers on the page (fps, CPU, memory,
// thermal state) are measured; these are what tell you which switch moves them.

import type { HolySicPreferences, LyricsEffect } from '../../constants/preferences';
import type { DeviceTier } from './device';

export type PerfRes = 'gpu' | 'cpu' | 'battery' | 'data' | 'sensor' | 'ram';
export type PerfWhen = 'always' | 'tabs' | 'player' | 'lyrics' | 'video' | 'background';
export type PerfGroup = 'backdrop' | 'visualizer' | 'motion' | 'video' | 'lyrics' | 'system';

export interface PerfOption {
  value: unknown;
  vi: string;
  en: string;
  cost: number;
}

export interface PerfFeature {
  id: string;
  key: keyof HolySicPreferences;
  group: PerfGroup;
  icon: string;
  vi: string;
  en: string;
  descVi: string;
  descEn: string;
  res: PerfRes[];
  when: PerfWhen;
  kind: 'switch' | 'segment' | 'chips';
  options: PerfOption[];
  /** the value when the saved settings don't have one */
  fallback: unknown;
  /** does it apply at all right now (a sub-effect of something that is off costs nothing) */
  applies?: (p: HolySicPreferences) => boolean;
  /** why it doesn't apply */
  idleVi?: string;
  idleEn?: string;
}

export const GROUPS: { id: PerfGroup; vi: string; en: string; icon: string }[] = [
  { id: 'backdrop', vi: 'Nền & ánh sáng', en: 'Background & light', icon: 'color-palette' },
  { id: 'visualizer', vi: 'Phổ nhạc', en: 'Visualizers', icon: 'pulse' },
  { id: 'motion', vi: 'Chiều sâu 3D (con quay)', en: '3D depth (gyroscope)', icon: 'cube' },
  { id: 'video', vi: 'Video âm nhạc', en: 'Music video', icon: 'film' },
  { id: 'lyrics', vi: 'Lời bài hát', en: 'Lyrics', icon: 'chatbubble-ellipses' },
  { id: 'system', vi: 'Hệ thống & nền', en: 'System & background', icon: 'phone-portrait' },
];

const on = (cost: number): PerfOption[] => [
  { value: false, vi: 'Tắt', en: 'Off', cost: 0 },
  { value: true, vi: 'Bật', en: 'On', cost },
];

const motionOn = (p: HolySicPreferences) => (p.motionFx ?? 'medium') !== 'off';
const posterBars = (p: HolySicPreferences) => p.playerStyle === 'POSTER' && p.posterSpectrum !== false;

/** how heavy each lyrics effect is (per sung line / word, while the lyrics are on screen) */
export const LYRICS_EFFECT_COST: Record<LyricsEffect, number> = {
  silk: 2,
  echo: 2,
  tonal: 2,
  glass: 3,
  ink: 3,
  minimal: 0,
  typewriter: 1,
  glow: 1,
  depth: 1,
  focus: 2,
  rain: 2,
  marker: 1,
  bubble: 1,
  wave: 2,
  bloom: 2,
  lift: 2,
  ball: 2,
  pen: 2,
  glitch: 3,
  spectrum: 3,
  scramble: 3,
};

export const FEATURES: PerfFeature[] = [
  // ── background & light ──
  {
    id: 'appBackdrop',
    key: 'appBackdrop',
    group: 'backdrop',
    icon: 'image',
    vi: 'Nền sau các tab',
    en: 'Background behind the tabs',
    descVi: 'Phổ nhạc và ảnh động vẽ lại mỗi khung hình; màu trơn gần như miễn phí',
    descEn: 'The visualizer and moving pictures redraw every frame; a plain colour is almost free',
    res: ['gpu', 'battery'],
    when: 'tabs',
    kind: 'chips',
    fallback: 'plain',
    options: [
      { value: 'plain', vi: 'Mặc định', en: 'Default', cost: 0 },
      { value: 'color', vi: 'Màu', en: 'Colour', cost: 0 },
      { value: 'artwork', vi: 'Bài hát', en: 'Song', cost: 2 },
      { value: 'ambient', vi: 'Ambient', en: 'Ambient', cost: 3 },
      { value: 'media', vi: 'Ảnh/Video', en: 'Photo/Video', cost: 3 },
      { value: 'visualizer', vi: 'Phổ nhạc', en: 'Visualizer', cost: 5 },
    ],
    applies: (p) => !p.pureBlack,
    idleVi: 'Đang dùng nền đen tuyệt đối',
    idleEn: 'Pure black is on',
  },
  {
    id: 'appBgReactive',
    key: 'appBgReactive',
    group: 'backdrop',
    icon: 'musical-note',
    vi: 'Nền nhún theo nhạc',
    en: 'Background moves with the music',
    descVi: 'Đọc âm thanh (FFT) liên tục để nền sáng theo tiếng bass',
    descEn: 'Reads the audio (FFT) continuously so the background lights up with the bass',
    res: ['cpu', 'battery'],
    when: 'tabs',
    kind: 'switch',
    fallback: true,
    options: on(2),
    applies: (p) =>
      !p.pureBlack && ['artwork', 'ambient', 'visualizer'].includes(p.appBackdrop || 'plain'),
    idleVi: 'Chỉ dùng cho nền Bài hát / Ambient / Phổ nhạc',
    idleEn: 'Only for the Song / Ambient / Visualizer backgrounds',
  },
  {
    id: 'enableBlur',
    key: 'enableBlur',
    group: 'backdrop',
    icon: 'water',
    vi: 'Kính mờ (blur)',
    en: 'Frosted glass (blur)',
    descVi:
      'Thanh tab, trình phát mini và các bảng làm mờ thứ phía sau — tốn GPU khi nền chuyển động',
    descEn: 'The tab bar, mini player and sheets blur what is behind — costs GPU when it moves',
    res: ['gpu'],
    when: 'always',
    kind: 'switch',
    fallback: true,
    options: on(2),
    applies: (p) => !p.pureBlack,
    idleVi: 'Đang dùng nền đen tuyệt đối',
    idleEn: 'Pure black is on',
  },
  {
    id: 'ambientLight',
    key: 'ambientLight',
    group: 'backdrop',
    icon: 'sunny',
    vi: 'Ánh sáng quanh ảnh bìa',
    en: 'Light around the cover',
    descVi: 'Vầng sáng lớn lấy màu từ ảnh bìa trong trình phát',
    descEn: 'A large glow in the cover’s colours in the player',
    res: ['gpu'],
    when: 'player',
    kind: 'segment',
    fallback: 'medium',
    options: [
      { value: 'off', vi: 'Tắt', en: 'Off', cost: 0 },
      { value: 'low', vi: 'Nhẹ', en: 'Low', cost: 1 },
      { value: 'medium', vi: 'Vừa', en: 'Medium', cost: 1.5 },
      { value: 'high', vi: 'Mạnh', en: 'High', cost: 2 },
    ],
  },
  {
    id: 'ambientBreathing',
    key: 'ambientBreathing',
    group: 'backdrop',
    icon: 'heart',
    vi: 'Ánh sáng thở theo bass',
    en: 'Light breathes with the bass',
    descVi: 'Vầng sáng đập theo nhịp — cần đọc âm thanh liên tục',
    descEn: 'The glow pulses with the beat — reads the audio continuously',
    res: ['cpu', 'gpu', 'battery'],
    when: 'player',
    kind: 'switch',
    fallback: true,
    options: on(2),
    applies: (p) => (p.ambientLight ?? 'medium') !== 'off',
    idleVi: 'Ánh sáng quanh ảnh bìa đang tắt',
    idleEn: 'The light around the cover is off',
  },
  {
    id: 'ambientSpill',
    key: 'ambientSpill',
    group: 'backdrop',
    icon: 'color-filter',
    vi: 'Ánh sáng tràn ra ngoài',
    en: 'Light spills outside',
    descVi: 'Màu bìa toả sau trình phát mini và đầu trang chủ',
    descEn: 'The cover’s colour behind the mini player and the top of Home',
    res: ['gpu'],
    when: 'tabs',
    kind: 'switch',
    fallback: true,
    options: on(1),
    applies: (p) => (p.ambientLight ?? 'medium') !== 'off',
    idleVi: 'Ánh sáng quanh ảnh bìa đang tắt',
    idleEn: 'The light around the cover is off',
  },
  // ── visualizers ──
  {
    id: 'dockVisualizer',
    key: 'dockVisualizer',
    group: 'visualizer',
    icon: 'stats-chart',
    vi: 'Phổ nhạc trong thanh tab',
    en: 'Visualizer in the tab bar',
    descVi: 'Luôn trên màn hình ở mọi tab: đọc âm thanh và vẽ lại liên tục',
    descEn: 'On screen in every tab: reads the audio and redraws all the time',
    res: ['cpu', 'gpu', 'battery'],
    when: 'tabs',
    kind: 'segment',
    fallback: 'off',
    options: [
      { value: 'off', vi: 'Tắt', en: 'Off', cost: 0 },
      { value: 'glow', vi: 'Ánh sáng', en: 'Glow', cost: 2.5 },
      { value: 'bars', vi: 'Cột', en: 'Bars', cost: 3.5 },
    ],
  },
  {
    id: 'visualizerFps',
    key: 'visualizerFps',
    group: 'visualizer',
    icon: 'speedometer',
    vi: 'Khung hình phổ Poster (iOS)',
    en: 'Poster meter rate (iOS)',
    descVi:
      'Tốc độ gửi mẫu phổ Poster trên iOS. Không thay đổi tốc độ âm thanh hoặc tốc độ vẽ trên web.',
    descEn:
      'How often iOS sends audio spectrum samples to Poster. Does not change playback or web rendering.',
    res: ['cpu', 'battery'],
    when: 'player',
    kind: 'segment',
    fallback: 60,
    options: [
      { value: 30, vi: '30', en: '30', cost: 0 },
      { value: 60, vi: '60', en: '60', cost: 2 },
    ],
    applies: posterBars,
    idleVi: 'Chỉ dùng ở kiểu trình phát Poster',
    idleEn: 'Only in the Poster player style',
  },
  // ── motion ──
  {
    id: 'motionFx',
    key: 'motionFx',
    group: 'motion',
    icon: 'phone-portrait',
    vi: 'Hiệu ứng nghiêng (con quay)',
    en: 'Tilt effects (gyroscope)',
    descVi:
      'Cảm biến chuyển động chạy khi hiệu ứng nghiêng đang hiện; Tắt là không bao giờ bật cảm biến',
    descEn: 'The motion sensor runs while a tilt effect is on screen; Off never starts it',
    res: ['sensor', 'battery'],
    when: 'always',
    kind: 'segment',
    fallback: 'medium',
    options: [
      { value: 'off', vi: 'Tắt', en: 'Off', cost: 0 },
      { value: 'low', vi: 'Nhẹ', en: 'Low', cost: 1.5 },
      { value: 'medium', vi: 'Vừa', en: 'Medium', cost: 1.5 },
      { value: 'high', vi: 'Mạnh', en: 'High', cost: 2 },
    ],
  },
  {
    id: 'motionRate',
    key: 'motionRate',
    group: 'motion',
    icon: 'radio',
    vi: 'Tần số cảm biến',
    en: 'Sensor rate',
    descVi: '30 Hz: nửa số lần đọc cảm biến, chuyển động vẫn được làm mượt — khó nhận ra khác biệt',
    descEn: '30 Hz: half the sensor reads, motion is still smoothed — hard to tell apart',
    res: ['sensor', 'cpu', 'battery'],
    when: 'always',
    kind: 'segment',
    fallback: 'smooth',
    options: [
      { value: 'eco', vi: '30 Hz', en: '30 Hz', cost: 0 },
      { value: 'smooth', vi: '60 Hz', en: '60 Hz', cost: 1 },
    ],
    applies: motionOn,
    idleVi: 'Hiệu ứng nghiêng đang tắt',
    idleEn: 'Tilt effects are off',
  },
  {
    id: 'motionCover',
    key: 'motionCover',
    group: 'motion',
    icon: 'albums',
    vi: 'Ảnh bìa xoay 3D',
    en: '3D cover',
    descVi: 'Ảnh bìa nghiêng theo máy',
    descEn: 'The cover turns with the phone',
    res: ['gpu'],
    when: 'player',
    kind: 'switch',
    fallback: true,
    options: on(1.5),
    applies: motionOn,
    idleVi: 'Hiệu ứng nghiêng đang tắt',
    idleEn: 'Tilt effects are off',
  },
  {
    id: 'motionCoverEdge',
    key: 'motionCoverEdge',
    group: 'motion',
    icon: 'diamond',
    vi: 'Viền kính dày cho ảnh bìa',
    en: 'Glass edge on the cover',
    descVi: 'Lớp viền pha lê vẽ thêm khi ảnh bìa xoay',
    descEn: 'An extra crystal rim drawn as the cover turns',
    res: ['gpu'],
    when: 'player',
    kind: 'switch',
    fallback: true,
    options: on(1),
    applies: (p) => motionOn(p) && p.motionCover !== false,
    idleVi: 'Ảnh bìa 3D đang tắt',
    idleEn: 'The 3D cover is off',
  },
  {
    id: 'motionDust',
    key: 'motionDust',
    group: 'motion',
    icon: 'sparkles',
    vi: 'Bụi lấp lánh trong trình phát',
    en: 'Floating dust in the player',
    descVi: 'Ba lớp hạt bay liên tục, loé theo bass',
    descEn: 'Three layers of specks drifting all the time, glinting with the bass',
    res: ['gpu', 'battery'],
    when: 'player',
    kind: 'switch',
    fallback: true,
    options: on(2.5),
    applies: motionOn,
    idleVi: 'Hiệu ứng nghiêng đang tắt',
    idleEn: 'Tilt effects are off',
  },
  {
    id: 'motionTabs',
    key: 'motionTabs',
    group: 'motion',
    icon: 'layers',
    vi: 'Cảnh chiều sâu sau các tab',
    en: 'Depth scenes behind the tabs',
    descVi: 'Các lớp hình trôi theo góc máy ở tab đang mở',
    descEn: 'Layers drifting with the tilt behind the open tab',
    res: ['gpu', 'battery'],
    when: 'tabs',
    kind: 'switch',
    fallback: true,
    options: on(2),
    applies: motionOn,
    idleVi: 'Hiệu ứng nghiêng đang tắt',
    idleEn: 'Tilt effects are off',
  },
  {
    id: 'motionBackdrop',
    key: 'motionBackdrop',
    group: 'motion',
    icon: 'move',
    vi: 'Nền trôi theo góc nghiêng',
    en: 'Background drifts with the tilt',
    descVi: 'Nền trình phát và ảnh/video nền dịch chuyển',
    descEn: 'The player background and your photo / video move',
    res: ['gpu'],
    when: 'always',
    kind: 'switch',
    fallback: true,
    options: on(1),
    applies: motionOn,
    idleVi: 'Hiệu ứng nghiêng đang tắt',
    idleEn: 'Tilt effects are off',
  },
  {
    id: 'motionLyrics',
    key: 'motionLyrics',
    group: 'motion',
    icon: 'text',
    vi: 'Lời nổi khối',
    en: 'Floating lyrics',
    descVi: 'Câu đang hát nổi lên trước các câu khác',
    descEn: 'The sung line floats in front of the others',
    res: ['gpu'],
    when: 'lyrics',
    kind: 'switch',
    fallback: true,
    options: on(1),
    applies: motionOn,
    idleVi: 'Hiệu ứng nghiêng đang tắt',
    idleEn: 'Tilt effects are off',
  },
  {
    id: 'motionVinyl',
    key: 'motionVinyl',
    group: 'motion',
    icon: 'disc',
    vi: 'Đĩa than nghiêng & bắt sáng',
    en: 'Vinyl tilt & light',
    descVi: 'Chỉ ở kiểu Đầu đĩa than',
    descEn: 'Turntable style only',
    res: ['gpu'],
    when: 'player',
    kind: 'switch',
    fallback: true,
    options: on(1),
    applies: (p) => motionOn(p) && p.playerStyle === 'TURNTABLE',
    idleVi: 'Chỉ dùng ở kiểu Đầu đĩa than',
    idleEn: 'Only in the Turntable style',
  },
  // ── video ──
  {
    id: 'musicVideo',
    key: 'musicVideo',
    group: 'video',
    icon: 'videocam',
    vi: 'MV trong trình phát',
    en: 'Music video in the player',
    descVi: 'Giải mã video và tải dữ liệu lớn nhất trong app',
    descEn: 'Decodes video — the biggest data and decode cost in the app',
    res: ['gpu', 'battery', 'data', 'ram'],
    when: 'video',
    kind: 'switch',
    fallback: false,
    options: on(4),
  },
  {
    id: 'videoQuality',
    key: 'videoQuality',
    group: 'video',
    icon: 'tv',
    vi: 'Chất lượng MV',
    en: 'Video quality',
    descVi: '1080p tải gấp ~2 lần 720p; màn hình điện thoại khó thấy khác',
    descEn: '1080p is ~2× the data of 720p; hard to see on a phone',
    res: ['data', 'battery', 'ram'],
    when: 'video',
    kind: 'segment',
    fallback: 1080,
    options: [
      { value: 360, vi: '360p', en: '360p', cost: 0 },
      { value: 480, vi: '480p', en: '480p', cost: 0.5 },
      { value: 720, vi: '720p', en: '720p', cost: 1 },
      { value: 1080, vi: '1080p', en: '1080p', cost: 2 },
    ],
    applies: (p) => !!p.musicVideo,
    idleVi: 'MV đang tắt',
    idleEn: 'Music video is off',
  },
  {
    id: 'videoAmbient',
    key: 'videoAmbient',
    group: 'video',
    icon: 'contrast',
    vi: 'Nền sáng theo cảnh MV',
    en: 'Video lights the background',
    descVi: 'Một bản MV làm mờ toàn màn hình — lớp blur nặng nhất',
    descEn: 'A full-screen blurred copy of the video — the heaviest blur',
    res: ['gpu', 'battery'],
    when: 'video',
    kind: 'switch',
    fallback: true,
    options: on(3),
    applies: (p) => !!p.musicVideo,
    idleVi: 'MV đang tắt',
    idleEn: 'Music video is off',
  },
  {
    id: 'videoAmbientApp',
    key: 'videoAmbientApp',
    group: 'video',
    icon: 'albums-outline',
    vi: 'Giữ cảnh MV sau app',
    en: 'Keep the scene behind the app',
    descVi: 'Cảnh cuối của MV đứng yên sau các tab',
    descEn: 'The last scene stays (still) behind the tabs',
    res: ['gpu', 'ram'],
    when: 'tabs',
    kind: 'switch',
    fallback: true,
    options: on(1),
    applies: (p) => !!p.musicVideo && p.videoAmbient !== false,
    idleVi: 'Nền sáng theo MV đang tắt',
    idleEn: 'The video light is off',
  },
  {
    id: 'videoAutoPlay',
    key: 'videoAutoPlay',
    group: 'video',
    icon: 'play-circle',
    vi: 'Tự phát MV',
    en: 'Auto-play videos',
    descVi: 'Tắt: chỉ tải MV khi bạn bấm nút — tiết kiệm dữ liệu và pin',
    descEn: 'Off: a video loads only when you tap the button — saves data and battery',
    res: ['data', 'battery'],
    when: 'video',
    kind: 'switch',
    fallback: true,
    options: on(1.5),
    applies: (p) => !!p.musicVideo,
    idleVi: 'MV đang tắt',
    idleEn: 'Music video is off',
  },
  // ── lyrics ──
  {
    id: 'lyricsEffect',
    key: 'lyricsEffect',
    group: 'lyrics',
    icon: 'sparkles-outline',
    vi: 'Hiệu ứng lời',
    en: 'Lyrics effect',
    descVi: 'Chỉ tốn khi đang xem lời; Tối giản nhẹ nhất',
    descEn: 'Costs only while the lyrics are on screen; Minimal is the lightest',
    res: ['cpu', 'gpu'],
    when: 'lyrics',
    kind: 'chips',
    fallback: 'lift',
    // filled from LYRICS_EFFECTS in the page (names live there)
    options: [],
  },
  {
    id: 'showMiniLyricsTicker',
    key: 'showMiniLyricsTicker',
    group: 'lyrics',
    icon: 'reorder-two',
    vi: 'Lời chạy trên trình phát mini',
    en: 'Lyric ticker in the mini player',
    descVi: 'Đổi chữ mỗi câu hát — rất nhẹ',
    descEn: 'Changes text once per line — very light',
    res: ['cpu'],
    when: 'tabs',
    kind: 'switch',
    fallback: true,
    options: on(0.5),
  },
  {
    id: 'keepAwakeLyrics',
    key: 'keepAwakeLyrics',
    group: 'lyrics',
    icon: 'sunny-outline',
    vi: 'Giữ màn hình sáng khi xem lời',
    en: 'Keep the screen on for lyrics',
    descVi: 'Màn hình là thứ tốn pin nhất của điện thoại',
    descEn: 'The screen is the biggest battery user on a phone',
    res: ['battery'],
    when: 'lyrics',
    kind: 'switch',
    fallback: false,
    options: on(3),
  },
  {
    id: 'lockMode',
    key: 'lockMode',
    group: 'lyrics',
    icon: 'lock-closed',
    vi: 'Lời trên màn hình khoá',
    en: 'Lyrics on the Lock Screen',
    descVi: 'Cập nhật thẻ đang phát mỗi câu hát, kể cả khi khoá máy — rất nhẹ',
    descEn: 'Updates the Now Playing card each line, also when locked — very light',
    res: ['battery'],
    when: 'background',
    kind: 'segment',
    fallback: 'karaoke',
    options: [
      { value: 'off', vi: 'Tắt', en: 'Off', cost: 0 },
      { value: 'sub', vi: 'Phụ', en: 'Small', cost: 0.5 },
      { value: 'title', vi: 'Chính', en: 'Big', cost: 0.5 },
      { value: 'karaoke', vi: 'Karaoke', en: 'Karaoke', cost: 0.5 },
    ],
  },
  // ── system ──
  {
    id: 'pipAuto',
    key: 'pipAuto',
    group: 'system',
    icon: 'albums',
    vi: 'Tự mở PiP khi rời app',
    en: 'Open PiP when leaving the app',
    descVi: 'Cửa sổ nổi vẽ lời liên tục khi bạn ở app khác',
    descEn: 'The floating window keeps drawing lyrics while you are in other apps',
    res: ['gpu', 'battery'],
    when: 'background',
    kind: 'switch',
    fallback: false,
    options: on(2),
  },
  {
    id: 'shakeSkip',
    key: 'shakeSkip',
    group: 'system',
    icon: 'hand-left',
    vi: 'Lắc để chuyển bài',
    en: 'Shake to skip',
    descVi: 'Gia tốc kế chạy khi app mở',
    descEn: 'The accelerometer runs while the app is open',
    res: ['sensor'],
    when: 'always',
    kind: 'switch',
    fallback: false,
    options: on(0.5),
  },
  {
    id: 'haptics',
    key: 'haptics',
    group: 'system',
    icon: 'pulse-outline',
    vi: 'Rung phản hồi',
    en: 'Haptics',
    descVi: 'Rất nhẹ — chỉ khi chạm',
    descEn: 'Very light — only on touches',
    res: ['battery'],
    when: 'always',
    kind: 'segment',
    fallback: 'full',
    options: [
      { value: 'off', vi: 'Tắt', en: 'Off', cost: 0 },
      { value: 'subtle', vi: 'Nhẹ', en: 'Subtle', cost: 0.2 },
      { value: 'full', vi: 'Đủ', en: 'Full', cost: 0.3 },
    ],
  },
];

export const featureById = (id: string) => FEATURES.find((f) => f.id === id);

export function valueOf(f: PerfFeature, p: HolySicPreferences): unknown {
  const v = p[f.key];
  return v === undefined || v === null ? f.fallback : v;
}

export function optionsOf(f: PerfFeature): PerfOption[] {
  if (f.id === 'lyricsEffect') {
    return (Object.keys(LYRICS_EFFECT_COST) as LyricsEffect[]).map((id) => ({
      value: id,
      vi: id,
      en: id,
      cost: LYRICS_EFFECT_COST[id],
    }));
  }
  return f.options;
}

export function currentOption(f: PerfFeature, p: HolySicPreferences): PerfOption | undefined {
  const v = valueOf(f, p);
  const opts = optionsOf(f);
  // an old / unknown value counts as the default
  return opts.find((o) => o.value === v) ?? opts.find((o) => o.value === f.fallback);
}

export const appliesNow = (f: PerfFeature, p: HolySicPreferences) => !f.applies || f.applies(p);

/** this feature's cost right now (0 when off or not applicable) */
export function costOf(f: PerfFeature, p: HolySicPreferences): number {
  if (!appliesNow(f, p)) return 0;
  return currentOption(f, p)?.cost ?? 0;
}

export function maxCostOf(f: PerfFeature): number {
  return Math.max(0, ...optionsOf(f).map((o) => o.cost));
}

/** total of everything at its heaviest — the score's 100 */
const MAX_TOTAL = FEATURES.reduce((a, f) => a + maxCostOf(f), 0) * 0.8;

export interface PerfScore {
  /** 0..100 */
  score: number;
  /** per resource, 0..100 */
  res: Record<PerfRes, number>;
  level: 'light' | 'balanced' | 'heavy' | 'max';
}

export function scoreOf(p: HolySicPreferences): PerfScore {
  let total = 0;
  const res: Record<PerfRes, number> = { gpu: 0, cpu: 0, battery: 0, data: 0, sensor: 0, ram: 0 };
  const resMax: Record<PerfRes, number> = {
    gpu: 0,
    cpu: 0,
    battery: 0,
    data: 0,
    sensor: 0,
    ram: 0,
  };
  for (const f of FEATURES) {
    const c = costOf(f, p);
    total += c;
    for (const r of f.res) {
      res[r] += c;
      resMax[r] += maxCostOf(f);
    }
  }
  const score = Math.max(0, Math.min(100, Math.round((total / MAX_TOTAL) * 100)));
  (Object.keys(res) as PerfRes[]).forEach((k) => {
    res[k] = resMax[k] ? Math.min(100, Math.round((res[k] / (resMax[k] * 0.8)) * 100)) : 0;
  });
  return {
    score,
    res,
    level: score < 25 ? 'light' : score < 50 ? 'balanced' : score < 75 ? 'heavy' : 'max',
  };
}

/** the next lighter option of an enabled feature (null = already the lightest) */
export function lighterOf(f: PerfFeature, p: HolySicPreferences): PerfOption | null {
  const cur = currentOption(f, p);
  if (!cur || cur.cost <= 0) return null;
  const opts = optionsOf(f).filter((o) => o.cost < cur.cost);
  if (!opts.length) return null;
  // the next step down, not straight to off (keeps the look when it can)
  return opts.sort((a, b) => b.cost - a.cost)[0];
}

// ── profiles ──

export type PerfProfileId = 'battery' | 'balanced' | 'max';

/** settings for a profile on this tier (only performance switches — never your looks) */
export function profilePatch(
  id: PerfProfileId,
  tier: DeviceTier,
  p: HolySicPreferences
): Partial<HolySicPreferences> {
  if (id === 'battery') {
    return {
      appBgReactive: false,
      ambientLight: 'low',
      ambientBreathing: false,
      ambientSpill: false,
      dockVisualizer: 'off',
      visualizerFps: 30,
      motionFx: 'off',
      motionRate: 'eco',
      motionDust: false,
      motionTabs: false,
      videoAmbient: false,
      videoAmbientApp: false,
      videoQuality: 480,
      videoAutoPlay: false,
      keepAwakeLyrics: false,
      pipAuto: false,
      ...(p.appBackdrop === 'visualizer' ? { appBackdrop: 'artwork' as const } : {}),
    };
  }
  if (id === 'max') {
    return {
      appBgReactive: true,
      ambientLight: 'high',
      ambientBreathing: true,
      ambientSpill: true,
      visualizerFps: 60,
      motionFx: 'high',
      motionRate: 'smooth',
      motionCover: true,
      motionCoverEdge: true,
      motionDust: true,
      motionTabs: true,
      motionTabLevel: 'high',
      motionLyrics: true,
      motionBackdrop: true,
      motionVinyl: true,
      videoQuality: 1080,
      videoAmbient: true,
      videoAmbientApp: true,
    };
  }
  // balanced: as much beauty as the device carries smoothly
  const base: Partial<HolySicPreferences> = {
    appBgReactive: true,
    ambientLight: 'medium',
    ambientSpill: true,
    motionCover: true,
    motionCoverEdge: true,
    motionLyrics: true,
    motionBackdrop: true,
    motionVinyl: true,
  };
  if (tier === 'low') {
    return {
      ...base,
      appBgReactive: false,
      ambientBreathing: false,
      visualizerFps: 30,
      motionFx: 'low',
      motionRate: 'eco',
      motionCoverEdge: false,
      motionDust: false,
      motionTabs: false,
      videoQuality: 480,
      videoAmbient: false,
      videoAmbientApp: false,
      ...(p.dockVisualizer === 'bars' ? { dockVisualizer: 'glow' as const } : {}),
      ...(p.appBackdrop === 'visualizer' ? { appBackdrop: 'artwork' as const } : {}),
    };
  }
  if (tier === 'mid') {
    return {
      ...base,
      ambientBreathing: true,
      visualizerFps: 30,
      motionFx: 'medium',
      motionRate: 'eco',
      motionDust: false,
      motionTabs: true,
      motionTabLevel: 'low',
      videoQuality: 720,
      videoAmbient: true,
      videoAmbientApp: true,
    };
  }
  return {
    ...base,
    ambientBreathing: true,
    visualizerFps: 60,
    motionFx: 'medium',
    motionRate: 'smooth',
    motionDust: true,
    motionTabs: true,
    motionTabLevel: 'medium',
    videoQuality: 1080,
    videoAmbient: true,
    videoAmbientApp: true,
  };
}

export interface PerfChange {
  key: keyof HolySicPreferences;
  vi: string;
  en: string;
  fromVi: string;
  fromEn: string;
  toVi: string;
  toEn: string;
  /** does the setting matter with the other settings as they are (after the change) */
  applies: boolean;
}

const EXTRA_LABELS: Partial<Record<keyof HolySicPreferences, [string, string]>> = {
  motionTabLevel: ['Độ đậm cảnh sau tab', 'Tab scene strength'],
};
const LEVEL_LABELS: Record<string, [string, string]> = {
  low: ['Nhẹ', 'Low'],
  medium: ['Vừa', 'Medium'],
  high: ['Mạnh', 'High'],
};

function labelOf(key: keyof HolySicPreferences, v: unknown): [string, string] {
  const f = FEATURES.find((x) => x.key === key);
  const o = f ? optionsOf(f).find((x) => x.value === v) : undefined;
  if (o && f?.id !== 'lyricsEffect') return [o.vi, o.en];
  if (typeof v === 'boolean') return v ? ['Bật', 'On'] : ['Tắt', 'Off'];
  if (typeof v === 'string' && LEVEL_LABELS[v]) return LEVEL_LABELS[v];
  return [String(v), String(v)];
}

/** what applying `patch` would change, in words */
export function changesOf(p: HolySicPreferences, patch: Partial<HolySicPreferences>): PerfChange[] {
  const out: PerfChange[] = [];
  (Object.keys(patch) as (keyof HolySicPreferences)[]).forEach((key) => {
    const f = FEATURES.find((x) => x.key === key);
    const cur = f ? valueOf(f, p) : p[key];
    const next = patch[key];
    if (cur === next) return;
    const name = f ? [f.vi, f.en] : EXTRA_LABELS[key] || [String(key), String(key)];
    const [fromVi, fromEn] = labelOf(key, cur);
    const [toVi, toEn] = labelOf(key, next);
    const after = { ...p, ...patch };
    out.push({
      key,
      vi: name[0],
      en: name[1],
      fromVi,
      fromEn,
      toVi,
      toEn,
      applies: f ? appliesNow(f, after) || appliesNow(f, p) : true,
    });
  });
  // what you will notice first
  return out.sort((a, b) => Number(b.applies) - Number(a.applies));
}

// ── automatic saver (Low Power Mode / hot / low battery) ──

export type SaverLevel = 'light' | 'strong';

/**
 * What the saver turns down while it is active. It never touches your saved settings — it is
 * laid over them, and everything comes back by itself when the reason is gone.
 *  • light: the effects that redraw all the time but are not the look itself
 *  • strong: also the tilt effects and anything that reads the audio for light
 */
export function saverPatch(level: SaverLevel): Partial<HolySicPreferences> {
  const light: Partial<HolySicPreferences> = {
    visualizerFps: 30,
    dockVisualizer: 'off',
    motionRate: 'eco',
    motionDust: false,
    motionTabs: false,
    ambientBreathing: false,
    videoAmbientApp: false,
  };
  if (level === 'light') return light;
  return {
    ...light,
    motionFx: 'off',
    appBgReactive: false,
    videoAmbient: false,
    motionLyrics: false,
  };
}
