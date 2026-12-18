// Settings › Player › Minimal player: how it opens, the idle fade, and which buttons stay.
// The player's ◐ switches looks in one tap; this page only shapes what "minimal" keeps.

import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';
import {
  HolySicPreferences,
  MINIMAL_DEFAULTS,
  MinimalItem,
  minimalHas,
} from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { settingChoices } from './SettingChoices';

type Opt<T> = readonly (readonly [T, string])[];
type Pill = {
  id: MinimalItem;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  vi: string;
  en: string;
};

const GROUPS: { vi: string; en: string; items: Pill[] }[] = [
  {
    vi: 'Thanh trên',
    en: 'Top bar',
    items: [
      { id: 'mv', icon: 'videocam-outline', vi: 'Nút MV', en: 'Video button' },
      { id: 'quality', icon: 'sparkles-outline', vi: 'Nhãn chất lượng', en: 'Quality badge' },
    ],
  },
  {
    vi: 'Quanh nút phát',
    en: 'Around play',
    items: [
      { id: 'shuffleRepeat', icon: 'shuffle', vi: 'Trộn & lặp', en: 'Shuffle & repeat' },
      { id: 'volume', icon: 'volume-medium-outline', vi: 'Âm lượng', en: 'Volume' },
      { id: 'status', icon: 'ellipse-outline', vi: 'Dòng trạng thái', en: 'Status line' },
    ],
  },
  {
    vi: 'Hàng icon dưới cùng',
    en: 'Icon row at the bottom',
    items: [
      { id: 'lyrics', icon: 'chatbubble-ellipses-outline', vi: 'Lời', en: 'Lyrics' },
      { id: 'queue', icon: 'list', vi: 'Hàng chờ', en: 'Queue' },
      { id: 'output', icon: 'radio-outline', vi: 'Thiết bị phát', en: 'Output' },
      { id: 'sleep', icon: 'moon-outline', vi: 'Hẹn giờ', en: 'Sleep timer' },
      { id: 'audioLab', icon: 'options-outline', vi: 'Audio Lab', en: 'Audio Lab' },
      { id: 'pip', icon: 'albums-outline', vi: 'PiP', en: 'PiP' },
    ],
  },
  {
    vi: 'Trang lời',
    en: 'Lyrics page',
    items: [
      {
        id: 'lyricsTools',
        icon: 'construct-outline',
        vi: 'Luôn hiện công cụ lời',
        en: 'Always show lyrics tools',
      },
    ],
  },
];

export const MinimalSettings: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi=prefs.language==='vi';
  const [controlsOpen,showControls]=React.useState(false);
  const set = (patch: Partial<HolySicPreferences>) => {
    haptic('selection');
    updatePrefs(patch);
  };
  const show = prefs.minimalShow || {};
  const visibleControls=GROUPS.flatMap(group=>group.items).filter(item=>minimalHas(show,item.id)).length;
  const custom = (Object.keys(MINIMAL_DEFAULTS) as MinimalItem[]).some(
    (k) => minimalHas(show, k) !== MINIMAL_DEFAULTS[k]
  );

  const segments = settingChoices(palette);

  return (
    <>
      <Text style={[styles.groupTitle, { fontFamily }]}>{vi?'Thanh tua & lối tắt':'Seek bar & shortcuts'}</Text>
      <View style={styles.card} testID="settings-player-rail">
        <Text style={styles.subLabel}>{vi?'Phổ nhạc trên thanh tua':'Spectrum on the seek bar'}</Text>
        {segments(prefs.playerSeekSpectrum||'off',[
          ['off',vi?'Tắt':'Off'],['soft',vi?'Dịu':'Soft'],['bars',vi?'Rõ':'Vivid'],
        ] as Opt<HolySicPreferences['playerSeekSpectrum']>,playerSeekSpectrum=>set({playerSeekSpectrum}),
        vi?'Phổ nhạc trên thanh tua':'Spectrum on the seek bar')}
        <Text style={styles.rowDesc}>{vi?'Chỉ chạy khi đang nghe và đọc được âm thanh. Không đổi cách tua.':
          'Moves only during playback when audio samples are available. Seeking works as before.'}</Text>
        <View style={[styles.switchRow,{marginTop:9,minHeight:44}]}>
          <View style={{flex:1,paddingRight:8}}>
            <Text style={styles.rowTitle}>{vi?'Phổ nhạc kiểu Poster':'Poster sound meter'}</Text>
            <Text style={styles.rowDesc}>{vi?'Tắt để dành chỗ cho bìa. Phổ trên thanh tua vẫn chỉnh riêng.':
              'Turn off for more sleeve space. The seek-bar spectrum is separate.'}</Text>
          </View>
          <Switch value={prefs.posterSpectrum!==false} accessibilityLabel={vi?'Phổ nhạc kiểu Poster':'Poster sound meter'}
            onValueChange={posterSpectrum=>set({posterSpectrum})}
            trackColor={{false:UI.surface('#2A2A36'),true:palette.accent}}/>
        </View>
        {prefs.posterSpectrum!==false&&Platform.OS==='ios'&&<>
          <Text style={[styles.subLabel,{marginTop:9}]}>{vi?'Tốc độ phổ nhạc Poster':'Poster meter rate'}</Text>
          {segments<30|60>(prefs.visualizerFps||60,[
            [30,vi?'Tiết kiệm · 30':'Battery · 30'],[60,vi?'Mượt · 60':'Smooth · 60'],
          ],visualizerFps=>set({visualizerFps}),vi?'Tốc độ phổ nhạc Poster':'Poster meter rate')}
        </>}
        <Text style={[styles.subLabel,{marginTop:12}]}>{vi?'Bố cục hàng nút':'Toolbar layout'}</Text>
        {segments(prefs.playerToolbar||'auto',[
          ['auto',vi?'Tự co gọn':'Adaptive'],['icons',vi?'Chỉ biểu tượng':'Icons only'],
        ] as Opt<HolySicPreferences['playerToolbar']>,playerToolbar=>set({playerToolbar}),
        vi?'Bố cục hàng nút':'Toolbar layout')}
        <View style={[styles.switchRow,{marginTop:9,minHeight:44}]}>
          <View style={{flex:1,paddingRight:8}}>
            <Text style={styles.rowTitle}>{vi?'Lối tắt Lời nhạc':'Lyrics shortcut'}</Text>
            <Text style={styles.rowDesc}>{vi?'Tắt để chuyển Lời nhạc vào ⋯. Không đổi MiniPlayer.':
              'Turn off to move Lyrics into ⋯. The MiniPlayer is unchanged.'}</Text>
          </View>
          <Switch value={prefs.playerLyricsShortcut!==false}
            accessibilityLabel={vi?'Hiện Lời nhạc trên thanh Player':'Show Lyrics on the player toolbar'}
            onValueChange={playerLyricsShortcut=>set({playerLyricsShortcut})}
            trackColor={{false:UI.surface('#2A2A36'),true:palette.accent}}/>
        </View>
      </View>
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Giao diện tối giản' : 'Minimal player'}
      </Text>
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={[styles.icon, { backgroundColor: palette.accent + '26' }]}>
            <Ionicons name="contrast" size={17} color={palette.accent} />
          </View>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>
              {vi ? 'Dùng giao diện tối giản' : 'Use the minimal player'}
            </Text>
            <Text style={styles.rowDesc}>
              {vi
                ? 'Giữ bìa, tên bài, thanh tua và nút phát, chuyển bài. Chạm ◐ để đổi nhanh, giữ để chọn kiểu.'
                : 'Just the cover, title, seek bar, play and skip. In the player: tap ◐ to switch, hold it for styles.'}
            </Text>
          </View>
          <Switch
            value={!!prefs.playerMinimal}
            accessibilityState={{ checked: !!prefs.playerMinimal }} aria-checked={!!prefs.playerMinimal}
            onValueChange={(v) => set({ playerMinimal: v })}
            trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
            accessibilityLabel={vi ? 'Giao diện tối giản' : 'Minimal player'}
          />
        </View>

        <Text style={[styles.subLabel, { marginTop: 12 }]}>
          {vi ? 'Khi mở trình phát' : 'When the player opens'}
        </Text>
        {segments(
          prefs.minimalOpen || 'last',
          [
            ['last', vi ? 'Như lần trước' : 'As left'],
            ['full', vi ? 'Đầy đủ' : 'Full'],
            ['minimal', vi ? 'Tối giản' : 'Minimal'],
          ] as Opt<HolySicPreferences['minimalOpen']>,
          (v) => set({ minimalOpen: v }),
          vi ? 'Khi mở trình phát' : 'When the player opens'
        )}

        <Text style={[styles.subLabel, { marginTop: 14 }]}>
          {vi ? 'Làm mờ nút sau' : 'Dim controls after'}
        </Text>
        {segments(
          prefs.minimalDimSec ?? 5,
          [
            [0, vi ? 'Tắt' : 'Off'],
            [3, '3 s'],
            [5, '5 s'],
            [8, '8 s'],
            [10, '10 s'],
          ] as Opt<number>,
          (v) => set({ minimalDimSec: v }),
          vi ? 'Làm mờ nút sau' : 'Dim controls after'
        )}
        <Text style={styles.rowDesc}>
          {vi
            ? 'Thanh trên và hàng nút dưới mờ dần khi phát. Chạm để hiện lại. Không ẩn khi tạm dừng hoặc dùng VoiceOver.'
            : 'While playing and untouched, the top bar and icon row fade back so the cover and lyrics stand out. Any touch brings them back. Never while paused or with VoiceOver.'}
        </Text>
        <Tap testID="minimal-keep-disclosure" accessibilityRole="button"
          accessibilityLabel={vi?'Giữ lại khi tối giản':'Keep in the minimal player'}
          accessibilityHint={vi?`${visibleControls} mục đang giữ`:`${visibleControls} items kept`}
          accessibilityState={{expanded:controlsOpen}} aria-expanded={controlsOpen}
          aria-controls={controlsOpen?'minimal-kept-controls':undefined}
          onPress={()=>showControls(open=>!open)} feedback="opacity" style={styles.keepHeader}>
          <View style={styles.keepCopy}>
            <Text style={styles.rowTitle}>{vi?'Giữ lại khi tối giản':'Keep in the minimal player'}</Text>
            <Text style={styles.keepCount}>{vi?`${visibleControls} mục đang giữ`:`${visibleControls} items kept`}</Text>
          </View>
          <Ionicons name={controlsOpen?'chevron-up':'chevron-down'} color={UI.text2} size={17}/>
        </Tap>
        {controlsOpen&&<View nativeID="minimal-kept-controls" style={styles.keepBody}>
        {GROUPS.map((g, gi) => (
          <View key={g.en} style={gi > 0 && { marginTop: 14 }}>
            <Text style={styles.subLabel}>{vi ? g.vi : g.en}</Text>
            <View style={styles.pills}>
              {g.items.map((it) => {
                const on = minimalHas(show, it.id);
                return (
                  <Tap
                    key={it.id}
                    onPress={() => set({ minimalShow: { ...show, [it.id]: !on } })}
                    style={[
                      styles.pill,
                      on && { backgroundColor: palette.accent + '2E', borderColor: palette.accent },
                    ]}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: on }} aria-checked={on}
                    accessibilityLabel={vi ? it.vi : it.en}
                  >
                    <Ionicons name={it.icon} size={14} color={on ? palette.accent : UI.fg(0.7)} />
                    <Text style={[styles.pillText, on && { color: palette.accent }]}>
                      {vi ? it.vi : it.en}
                    </Text>
                  </Tap>
                );
              })}
            </View>
          </View>
        ))}
        <Text style={styles.rowDesc}>
          {vi
            ? 'Phần ẩn đi vẫn ở trong nút ⋯ của trình phát; Trộn và Lặp có ở đầu Hàng chờ. Thứ gì đang bật (hẹn giờ, lặp 1 bài, Audio Lab…) hiện ở dòng trạng thái.'
            : "What's hidden stays in the player's ⋯; shuffle and repeat are at the top of the queue. Anything that is on (sleep timer, repeat one, Audio Lab…) shows in the status line."}
        </Text>
        {custom && (
          <Tap
            onPress={() => set({ minimalShow: {} })}
            style={styles.resetBtn}
            accessibilityRole="button"
          >
            <Ionicons name="refresh" size={14} color={palette.accent} />
            <Text style={[styles.pillText, { color: palette.accent }]}>
              {vi ? 'Về mặc định' : 'Reset to default'}
            </Text>
          </Tap>
        )}
        </View>}
      </View>
    </>
  );
};

const styles = themedSheet(() => ({
  groupTitle: {
    color: UI.fg(0.6),
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 20,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowTitle: { color: UI.text, fontSize: 14.5, fontWeight: '700' },
  rowDesc: { color: UI.text2, fontSize: 12, lineHeight: 17, marginTop: 8 },
  subLabel: { color: UI.fg(0.88), fontSize: 13, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.08),
  },
  keepHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,minHeight:48,
    borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:UI.fg(.15),marginTop:11,paddingTop:4},
  keepCopy:{flex:1,minWidth:0},
  keepCount:{fontSize:12.5,color:UI.text2,marginTop:3},
  keepBody:{paddingTop:7},
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11, minHeight: 44, maxWidth: '100%',
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.04),
  },
  pillText: { flexShrink: 1, color: UI.fg(0.85), fontSize: 12.5, fontWeight: '700' },
  resetBtn: {
    minHeight: 44, maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: UI.fg(0.06),
  },
}));
