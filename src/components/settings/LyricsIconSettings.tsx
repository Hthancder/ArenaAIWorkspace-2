// Settings › Lyrics (effect, size, alignment) and Settings › App icon (skins).

import { DISPLAY_SERIF } from '../../constants/theme';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { Image, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { APP_ICON_SKINS, nativeIconName, skinIdFromNative } from '../../constants/appIcons';
import { PipStyle } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { OfflineSheet } from '../download/OfflineSheet';
import { useOfflineTasks } from '../download/useOfflinePlan';
import { OfflineQueue, inFlight } from '../../services/download/offlinePlan';
import type { DownloadedTrackMeta } from '../../types/music';
import { LYRICS_SOURCES } from '../../services/lyrics/lyricsSources';
import {
  clearReviewedLyrics,
  reviewSavedLyrics,
  type SavedLyricsReview,
  storedLyricsCount,
  useStoredLyrics,
} from '../../services/lyrics/lyricsStore';
import { T as UI, themedSheet } from '../../theme/ui';
import { effectOf, LYRICS_EFFECTS, LyricsPicker } from '../player/LyricsView';
import { isWordMotion, lyricType, transitions } from '../../services/lyrics/lyricStyle';
import { Tap } from '../ui/Tap';
import { SheetModal } from '../ui/SheetModal';
import { Pip, usePipState } from '../../services/pip/pip';
import type { HolySicShortcutsNative } from '../../../modules/holysic-shortcuts';

function iconModule(): HolySicShortcutsNative | null {
  if (Platform.OS !== 'ios') return null;
  try {
    return require('../../../modules/holysic-shortcuts').HolySicShortcutsModule ?? null;
  } catch {
    return null;
  }
}

export const LyricsIconSettings: React.FC<{ fontFamily?: string; initiallyOpenStyle?:boolean; initiallyOpenDisplay?:boolean; initiallyOpenSources?:boolean; pipEntry?:'window'|'effects'; part?: 'lyrics' | 'icon' }> = ({
  fontFamily,
  part,initiallyOpenStyle,initiallyOpenDisplay,initiallyOpenSources,pipEntry,
}) => {
  const show = (k: string) => !part || part === k;
  const { prefs, updatePrefs, palette, haptic, showToast } = useHolySic();
  const vi = prefs.language === 'vi';
  const [styleOpen,setStyleOpen]=React.useState(!!initiallyOpenStyle);
  const effect = LYRICS_EFFECTS.find(item => item.id === effectOf(prefs.lyricsEffect))!;
  const transition = transitions.find(([id]) => id === prefs.lyricTransition) ?? transitions[0];

  // the real Home Screen icon wins (it can change outside the app, e.g. after a reinstall)
  useEffect(() => {
    const m = iconModule();
    m?.getAppIcon?.()
      .then((name) => {
        const id = skinIdFromNative(name);
        if (id !== prefs.appIcon) updatePrefs({ appIcon: id });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickIcon = async (id: string) => {
    haptic('selection');
    const m = iconModule();
    if (!m?.setAppIcon) {
      showToast(
        vi
          ? 'Đổi biểu tượng chỉ có trong bản cài trên iPhone'
          : 'Icon switching works in the installed iPhone app'
      );
      return;
    }
    const res = await m.setAppIcon(nativeIconName(id)).catch((e: any) => String(e?.message || e));
    if (res === 'ok') {
      updatePrefs({ appIcon: id });
    } else if (res === 'unsupported') {
      showToast(vi ? 'Máy này không hỗ trợ đổi biểu tượng' : 'This device can’t change icons');
    } else {
      showToast((vi ? 'Không đổi được biểu tượng: ' : 'Couldn’t change the icon: ') + res);
    }
  };

  return (
    <>
      {show('lyrics') && (
        <View style={{gap:8}}>
          {/* ───────── Lyrics ───────── */}
          {!part && <Text style={styles.sectionTitle}>{vi ? 'Lời bài hát' : 'Lyrics'}</Text>}
          {initiallyOpenDisplay&&<LyricDisplayCard initiallyOpen />}
          <Tap style={[styles.card, {flexDirection:'row',alignItems:'center',gap:10}]}
            testID="settings-lyrics-style" accessibilityRole="button" onPress={() => setStyleOpen(true)}>
            <Ionicons name="color-wand-outline" color={palette.accent} size={22}/>
            <View style={{flex:1}}>
              <Text style={styles.rowTitle}>{vi ? 'Hiệu ứng và kiểu chữ' : 'Effects and typography'}</Text>
              <Text style={styles.rowDesc}>{vi ? effect.vi : effect.en} · {transition[vi ? 1 : 2]} · {lyricType(prefs).size} pt</Text>
            </View>
            <Ionicons name="chevron-forward" color={UI.text2} size={17}/>
          </Tap>
          {styleOpen && <LyricsPicker settings initialClassic={initiallyOpenStyle} onClose={() => setStyleOpen(false)}/>}

          {!initiallyOpenDisplay&&<LyricDisplayCard />}
          <LyricsStorageCards fontFamily={fontFamily} expandSources={initiallyOpenSources} />
          <PipCard entry={pipEntry} />
        </View>
      )}
      {show('icon') && (
        <>
          {/* ───────── App icon ───────── */}
          {!part && <Text style={styles.sectionTitle}>{vi ? 'Biểu tượng ứng dụng' : 'App icon'}</Text>}
          <View style={styles.card}>
            <Text style={styles.rowDesc}>
              {vi
                ? 'Cùng một biểu tượng HolySic, khác chất liệu. iOS sẽ báo đã đổi biểu tượng.'
                : 'The same HolySic icon in different materials. iOS confirms the change.'}
            </Text>
            <View style={styles.iconGrid}>
              {APP_ICON_SKINS.map((s) => {
                const sel = (prefs.appIcon || 'default') === s.id;
                return (
                  <Tap
                    key={s.id}
                    onPress={() => pickIcon(s.id)}
                    style={styles.iconCell}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: sel }}
                    accessibilityLabel={vi ? s.vi : s.en}
                  >
                    <View
                      style={[
                        styles.iconRing,
                        { borderColor: sel ? palette.accent : 'transparent' },
                      ]}
                    >
                      <Image source={s.preview} style={styles.iconImg} />
                    </View>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={[
                        styles.iconLabel,
                        sel && { color: palette.accent, fontWeight: '800' },
                      ]}
                    >
                      {vi ? s.vi : s.en}
                    </Text>
                  </Tap>
                );
              })}
            </View>
          </View>
        </>
      )}
    </>
  );
};

/** A small drawing of each PiP layout, in the window's own shape, so the choice is visible */
const PipSample: React.FC<{ id: PipStyle; accent: string }> = ({ id, accent }) => {
  const line = { height: 4, borderRadius: 2, backgroundColor: '#FFF' };
  const bar = { width: '100%' as const, height: 2, backgroundColor: accent };
  let body: React.ReactNode;
  let aspect = 16 / 9;
  if (id === 'card')
    body = (
      <View style={[sampleStyles.window, { flexDirection: 'row', gap: 5, padding: 6 }]}>
        <View style={{ width: 26, height: 26, borderRadius: 5, backgroundColor: accent }} />
        <View style={{ flex: 1, gap: 3, justifyContent: 'center' }}>
          <View style={[line, { width: '80%' }]} />
          <View style={[line, { width: '55%', opacity: 0.5 }]} />
          <View style={[line, bar]} />
        </View>
      </View>
    );
  else if (id === 'minimal')
    body = (
      <View
        style={[sampleStyles.window, { alignItems: 'center', justifyContent: 'center', gap: 4 }]}
      >
        <View style={[line, { width: '75%', height: 6 }]} />
        <View style={[line, { width: '45%', opacity: 0.45 }]} />
      </View>
    );
  else if (id === 'square') {
    aspect = 1;
    body = (
      <View style={[sampleStyles.window, { backgroundColor: accent, justifyContent: 'flex-end' }]}>
        <View style={{ padding: 4, gap: 3, backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <View style={[line, { width: '85%', height: 5 }]} />
          <View style={[line, { width: '55%', height: 3, opacity: 0.55 }]} />
        </View>
        <View style={[line, bar, { borderRadius: 0 }]} />
      </View>
    );
  } else if (id === 'bar') {
    aspect = 3.6;
    body = (
      <View style={[sampleStyles.window, { justifyContent: 'center', alignItems: 'center' }]}>
        <View style={{ flexDirection: 'row' }}>
          <View style={[line, { width: 26, height: 6 }]} />
          <View style={[line, { width: 20, height: 6, opacity: 0.4 }]} />
        </View>
        <View style={[line, bar, { position: 'absolute', bottom: 0, borderRadius: 0 }]} />
      </View>
    );
  } else if (id === 'stack') {
    aspect = 0.75;
    body = (
      <View style={[sampleStyles.window, { padding: 4, gap: 3 }]}>
        <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: accent }} />
        <View style={[line, { width: '60%', height: 3, opacity: 0.3 }]} />
        <View style={[line, { width: '90%', height: 5 }]} />
        <View style={[line, { width: '70%', height: 3, opacity: 0.45 }]} />
        <View style={[line, { width: '50%', height: 3, opacity: 0.25 }]} />
      </View>
    );
  } else
    body = (
      <View style={[sampleStyles.window, { padding: 6, gap: 4 }]}>
        <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
          <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: accent }} />
          <View style={[line, { width: 24, height: 3, opacity: 0.7 }]} />
        </View>
        <View style={{ flexDirection: 'row', alignSelf: 'center' }}>
          <View style={[line, { width: 22, height: 6 }]} />
          <View style={[line, { width: 18, height: 6, opacity: 0.4 }]} />
        </View>
        <View style={[line, { width: '50%', alignSelf: 'center', opacity: 0.45 }]} />
        <View style={[line, bar]} />
      </View>
    );
  // every sample sits in the same 16:10 slot; the window inside takes its real shape
  return (
    <View style={sampleStyles.slot}>
      <View
        style={
          aspect >= 1.6
            ? { width: '100%', aspectRatio: aspect }
            : { height: '100%', aspectRatio: aspect }
        }
      >
        {body}
      </View>
    </View>
  );
};

const sampleStyles = StyleSheet.create({
  slot: {
    width: '100%',
    aspectRatio: 16 / 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  window: {
    flex: 1,
    borderRadius: 8,
    backgroundColor: '#15131F',
    overflow: 'hidden',
  },
});

const PIP_STYLES: { id: PipStyle; vi: string; en: string; dVi: string; dEn: string }[] = [
  {
    id: 'lyrics',
    vi: 'Lời nhạc',
    en: 'Lyrics',
    dVi: '16:9 · dòng đang hát lớn, dòng kế, bìa nhỏ và thanh tiến độ',
    dEn: '16:9 · big sung line, the next one, small cover and progress',
  },
  {
    id: 'card',
    vi: 'Thẻ bài',
    en: 'Song card',
    dVi: '16:9 · bìa lớn bên trái, tên bài và lời bên phải',
    dEn: '16:9 · big cover on the left, title and lyrics on the right',
  },
  {
    id: 'minimal',
    vi: 'Tối giản',
    en: 'Minimal',
    dVi: '16:9 · chỉ chữ trên nền màu nhấn',
    dEn: '16:9 · just text on the accent colour',
  },
  {
    id: 'square',
    vi: 'Bìa vuông',
    en: 'Square cover',
    dVi: 'Vuông 1:1 · ảnh bìa tràn khung, lời nằm dưới đáy',
    dEn: 'Square 1:1 · full-bleed cover, the line at the bottom',
  },
  {
    id: 'bar',
    vi: 'Thanh lời',
    en: 'Lyrics bar',
    dVi: 'Dải ngang gọn · chỉ một dòng lời, chiếm ít chỗ nhất',
    dEn: 'Slim strip · just the line, takes the least room',
  },
  {
    id: 'stack',
    vi: 'Lời dọc',
    en: 'Tall lyrics',
    dVi: 'Dọc 3:4 · dòng trước, dòng đang hát và hai dòng kế như màn Lời',
    dEn: 'Portrait 3:4 · previous, sung and two next lines, like the Lyrics screen',
  },
];

/** Picture in Picture: the sung line floating over other apps */
const PipCard: React.FC<{entry?:'window'|'effects'}> = ({entry}) => {
  const { prefs, updatePrefs, palette, haptic, showToast, currentTrack,activeTab } = useHolySic();
  const { supported, active } = usePipState();
  const vi = prefs.language === 'vi';
  const style = prefs.pipStyle || 'lyrics';
  const hasTrack = !!currentTrack;
  const videoAvailable = supported && Pip.supportsVideo();
  const movie = videoAvailable && prefs.pipVideo;
  const captions = prefs.pipLyrics !== false;
  const [open,setOpen]=React.useState(!!entry);
  const [effectsOpen, setEffectsOpen] = React.useState(entry==='effects');
  const [cardOpen, setCardOpen] = React.useState(false);
  const selectedCard = PIP_STYLES.find(o => o.id === style) || PIP_STYLES[0];
  const title = vi ? 'Cửa sổ nổi (PiP)' : 'Picture in Picture';
  useEffect(() => {
    if(open&&supported&&hasTrack&&activeTab==='settings')return Pip.prepare();
  },[open,supported,hasTrack,activeTab]);
  const ios = Platform.OS === 'ios';
  const sw = (value: boolean, onChange: (v: boolean) => void, label: string) => (
    <Switch
      value={value}
      onValueChange={(v) => {
        haptic('selection');
        onChange(v);
      }}
      trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
      accessibilityLabel={label}
    />
  );
  const tryNow = async () => {
    haptic('light');
    if (active) {
      await Pip.stop();
      return;
    }
    if (!currentTrack) {
      showToast(vi ? 'Phát một bài trước đã' : 'Play a song first');
      return;
    }
    const ok = await Pip.start();
    if (!ok) {
      const err = Pip.get().error;
      showToast(
        vi
          ? `Chưa mở được PiP${err ? ` · ${err}` : ''}`
          : `Couldn't start PiP${err ? ` · ${err}` : ''}`
      );
    }
  };
  const status=active?(vi?'Đang mở':'Open'):
    !supported?(vi?'Thiết bị này chưa hỗ trợ':'Unsupported on this device'):
    (movie?(vi?'Ưu tiên MV':'Prefer music video'):vi?selectedCard.vi:selectedCard.en)+
      (captions?(vi?' · Có lời':' · Lyrics on'):(vi?' · Ẩn lời':' · Lyrics off'));
  return (
    <View style={styles.card} testID="settings-pip-section">
      <Tap testID="settings-pip-open" onPress={()=>{haptic('selection');setOpen(v=>!v);}}
        feedback="opacity" accessibilityRole="button" accessibilityLabel={title} accessibilityHint={status}
        aria-expanded={open} accessibilityState={{expanded:open}} style={styles.pipDoor}>
        <Ionicons name="scan-outline" size={20} color={palette.accent} accessible={false}/>
        <View style={{flex:1,minWidth:0}}>
          <Text style={styles.rowTitle}>{title}</Text>
          <Text style={styles.rowDesc}>{status}</Text>
        </View>
        <Ionicons name={open?'chevron-up':'chevron-down'} size={17} color={UI.text2} accessible={false}/>
      </Tap>
      {open&&!supported&&<Text style={styles.rowDesc}>{vi?'Thiết bị hoặc trình duyệt này chưa hỗ trợ PiP.':
        'Picture in Picture isn’t available on this device or browser.'}</Text>}
      {open&&supported&&<View testID="settings-pip-controls" style={styles.pipBody}>
        <Text style={styles.rowDesc}>
          {videoAvailable
            ? (vi ? 'Mở từ trình phát; cửa sổ theo bài đang nghe.' : 'Open from the player; the window follows the current song.')
            : (vi ? 'Thẻ nhạc & lời' : 'Song card & lyrics')}
        </Text>
        {videoAvailable && (
          <View style={styles.switchRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.rowTitle}>{vi ? 'Ưu tiên MV' : 'Prefer music video'}</Text>
              <Text style={styles.rowDesc}>{vi
                ? 'Chỉ hiện MV bạn đang xem. Khi ẩn hoặc chưa mở MV, cửa sổ về thẻ nhạc.'
                : 'Shows only the video you’re watching. When it’s hidden or not open, the window shows the song card.'}</Text>
            </View>
            {sw(!!prefs.pipVideo, v => updatePrefs({ pipVideo: v }), vi ? 'Ưu tiên MV' : 'Prefer music video')}
          </View>
        )}
        <View style={[styles.switchRow, { borderBottomWidth: 0 }]}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>{vi ? 'Hiện lời trong PiP' : 'Lyrics in PiP'}</Text>
            {movie && <Text style={styles.rowDesc}>{vi ? 'Nút CC đổi vị trí hoặc ẩn lời trên MV.'
              : 'Use CC to reposition or hide lyrics on the video.'}</Text>}
          </View>
          {sw(captions, v => updatePrefs({ pipLyrics: v }), vi ? 'Hiện lời' : 'Lyrics')}
        </View>
        {movie && captions && (
          <View accessibilityRole="radiogroup" accessibilityLabel={vi ? 'Vị trí lời' : 'Lyrics position'}
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(['overlay','below'] as const).map(value => {
              const over = value === 'overlay';
              const title = over ? (vi ? 'Trên hình' : 'Overlay') : (vi ? 'Dưới MV' : 'Below video');
              const selected = (prefs.pipCaptionPosition || 'overlay') === value;
              const color = selected ? palette.onAccent : UI.text;
              return (
                <Tap key={value} accessibilityLabel={title} testID={'pip-caption-' + value}
                  accessibilityRole="radio" accessibilityState={{ selected, checked: selected }}
                  onPress={() => { haptic('selection'); updatePrefs({ pipCaptionPosition: value }); }}
                  style={{ flexGrow: 1, flexBasis: 106, gap: 6, paddingHorizontal: 8, borderRadius: 14,
                    minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
                    backgroundColor: selected ? palette.accent : UI.fg(0.07) }}>
                  <View style={{ width: 19, height: 14 }}>
                    <View style={{ width: 19, height: over ? 14 : 10, borderRadius: 3, borderWidth: 1.5, borderColor: color }} />
                    <View style={{ position: 'absolute', height: 2, bottom: over ? 3 : 0,
                      left: 4, right: 4, borderRadius: 1, backgroundColor: color }} />
                  </View>
                  <Text style={[styles.chipText, { color, flexShrink: 1 }]}>{title}</Text>
                </Tap>
              );
            })}
          </View>
        )}
        <Tap
          testID="pip-try"
          onPress={tryNow}
          disabled={!hasTrack && !active}
          accessibilityState={{ disabled: !hasTrack && !active }}
          style={[styles.bigBtn, { minHeight: 44, backgroundColor: !hasTrack || active ? UI.fg(0.08) : palette.accent }]}
          accessibilityRole="button"
        >
          <Ionicons
              name={active ? 'close-circle-outline' : 'albums-outline'}
              size={17}
              color={!hasTrack || active ? UI.text : palette.onAccent}
          />
          <Text style={[styles.bigBtnText, { color: !hasTrack || active ? UI.text : palette.onAccent }]}>
              {active
                ? vi
                  ? 'Đóng cửa sổ nổi'
                  : 'Close the floating window'
                : vi
                  ? 'Mở thử cửa sổ nổi'
                  : 'Try the floating window'}
          </Text>
        </Tap>
        {!hasTrack && (
          <Text style={styles.rowDesc}>
            {vi ? 'Chọn một bài để mở thử.' : 'Choose a song to try the window.'}
          </Text>
        )}
        <Tap testID="pip-card-settings" accessibilityRole="button" aria-expanded={cardOpen}
          accessibilityState={{ expanded: cardOpen }} onPress={() => setCardOpen(v => !v)}
          style={[styles.switchRow, { borderBottomWidth: 0, minHeight: 44, marginTop: 6 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{movie ? (vi ? 'Thẻ khi không có MV' : 'Card without video') :
              vi ? 'Kiểu cửa sổ' : 'Window style'}</Text>
            <Text style={styles.rowDesc}>{vi ? selectedCard.vi : selectedCard.en}</Text>
          </View>
          <Ionicons name={cardOpen ? 'chevron-up' : 'chevron-down'} size={17} color={UI.text2} accessible={false}/>
        </Tap>
        {cardOpen && <View testID="pip-card-styles" style={styles.effectGrid}
          accessibilityRole="radiogroup" accessibilityLabel={vi?'Kiểu cửa sổ':'Window style'}>
          {PIP_STYLES.map((o) => {
            const sel = style === o.id;
            return (
              <Tap
                key={o.id}
                onPress={() => {
                  haptic('selection');
                  updatePrefs({ pipStyle: o.id });
                }}
                style={[
                  styles.effectCard,
                  { flexGrow: 1, flexBasis: '29%', minWidth: 96, borderColor: sel ? palette.accent : UI.fg(0.1) },
                  sel && { borderWidth: 2 },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ checked: sel }} aria-checked={sel}
                accessibilityLabel={vi ? o.vi : o.en}
              >
                <PipSample id={o.id} accent={palette.accent} />
                <View style={styles.effectMeta}>
                  <Text style={[styles.effectName, sel && { color: palette.accent }]}>
                    {vi ? o.vi : o.en}
                  </Text>
                  {sel && <Ionicons name="checkmark-circle" size={15} color={palette.accent} />}
                </View>
              </Tap>
            );
          })}
        </View>}
        {cardOpen && (
          <Text style={[styles.rowDesc, { marginTop: 8 }]}>
            {vi ? selectedCard.dVi : selectedCard.dEn}
          </Text>
        )}

          <Tap testID="settings-pip-effects" accessibilityRole="button" aria-expanded={effectsOpen}
            accessibilityState={{ expanded: effectsOpen }}
            onPress={() => setEffectsOpen(v => !v)}
            style={[styles.switchRow, { borderBottomWidth: 0, gap: 8, minHeight: 44 }]}>
            <Text style={[styles.rowTitle, { flex: 1 }]}>
              {movie ? (vi ? 'Hiệu ứng lời trên thẻ' : 'Card lyrics effect') : (vi ? 'Hiệu ứng lời trong PiP' : 'PiP lyrics effect')}
            </Text>
            <Ionicons name={effectsOpen ? 'chevron-up' : 'chevron-down'} size={17} color={UI.text2}/>
          </Tap>
        {effectsOpen && <>
          {!captions&&<Text style={styles.rowDesc}>{vi?'Lời đang ẩn. Lựa chọn này áp dụng khi bật lại lời.':
            'Lyrics are hidden. This choice applies when you show them again.'}</Text>}
          {prefs.pipEffect!=='app'&&prefs.hiddenLyricEffects.includes(prefs.pipEffect)&&
            <Text style={styles.rowDesc}>{vi?'Kiểu đang dùng trong PiP vẫn giữ riêng dù đã ẩn ở màn Lời.':
              'PiP keeps its own selected effect even when it is hidden in Lyrics.'}</Text>}
          <View testID="settings-pip-effect-choices" style={styles.chipWrap} accessibilityRole="radiogroup"
            accessibilityLabel={vi?'Hiệu ứng lời trong cửa sổ nổi':'Floating window lyric effects'}>
            {[
              {
                id: 'app' as const,
                vi: isWordMotion(prefs.lyricsEffect) ? 'Nâng chữ (PiP)' : 'Như màn hình Lời',
                en: isWordMotion(prefs.lyricsEffect) ? 'Lift (PiP)' : 'Same as Lyrics screen',
              },
              ...LYRICS_EFFECTS.filter(e => !isWordMotion(e.id) && (e.id===prefs.pipEffect||!prefs.hiddenLyricEffects.includes(e.id))),
            ].map((o) => {
              const sel = (prefs.pipEffect || 'app') === o.id;
              return (
                <Tap
                  key={o.id}
                  onPress={() => {
                    haptic('selection');
                    updatePrefs({ pipEffect: o.id });
                  }}
                  style={[
                    styles.chip,
                    { borderColor: sel ? palette.accent : UI.fg(0.12) },
                    sel && { backgroundColor: palette.accent },
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: sel }} aria-checked={sel}
                  accessibilityLabel={(vi ? 'Hiệu ứng PiP: ' : 'PiP effect: ') + (vi ? o.vi : o.en)}
                >
                  <Text
                    style={[styles.chipText, { color: sel ? palette.onAccent : UI.fg(0.85) }]}
                    numberOfLines={1}
                  >
                    {vi ? o.vi : o.en}
                  </Text>
                </Tap>
              );
            })}
          </View>
        </>}
        {ios && (
          <View style={[styles.switchRow, { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.rowTitle}>
                {vi ? 'Tự mở khi rời ứng dụng' : 'Open on leaving the app'}
              </Text>
              <Text style={styles.rowDesc}>
                {vi
                  ? 'Vuốt về màn hình chính khi đang phát nhạc: cửa sổ lời tự bật lên.'
                  : 'Swipe home while music plays and the lyrics window pops up by itself.'}
              </Text>
            </View>
            {sw(!!prefs.pipAuto, (v) => updatePrefs({ pipAuto: v }), vi ? 'Tự mở' : 'Auto open')}
          </View>
        )}

      </View>}
    </View>
  );
};

/** One shared home for display options that still apply without an MV.
 * "Lyrics under the video" is a different layout and stays with video playback. */
function LyricDisplayCard({initiallyOpen}: {initiallyOpen?:boolean}) {
  const {prefs,palette,updatePrefs,haptic}=useHolySic();
  const vi=prefs.language==='vi';
  const [open,setOpen]=React.useState(!!initiallyOpen);
  const title=vi?'Hiển thị lời':'Lyrics display';
  const fullscreen=prefs.mvFullLyrics!==false;
  const awake=!!prefs.keepAwakeLyrics;
  const ticker=!!prefs.showMiniLyricsTicker;
  const toggle=(label:string,detail:string,value:boolean,set:(v:boolean)=>void) => (
    <View style={{minHeight:56,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:8}}>
      <View style={{flex:1,minWidth:0}}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={styles.rowDesc}>{detail}</Text>
      </View>
      <Switch accessibilityLabel={label} accessibilityState={{checked:value}} aria-checked={value}
        trackColor={{true:palette.accent,false:UI.fg(.16)}} value={value}
        onValueChange={v=>{haptic('selection');set(v);}}/>
    </View>
  );
  return <View style={styles.card} testID="settings-lyric-display">
    <Tap accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded:open}} aria-expanded={open}
      feedback="opacity" onPress={()=>setOpen(x=>!x)}
      style={{minHeight:44,flexDirection:'row',alignItems:'center',gap:10}}>
      <Ionicons name="scan-outline" size={22} color={palette.accent}/>
      <View style={{flex:1,minWidth:0}}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDesc}>
          {vi?'Toàn màn hình, thanh thu nhỏ và giữ sáng':'Full screen, MiniPlayer and keep awake'}
        </Text>
      </View>
      <Ionicons name={open?'chevron-up':'chevron-down'} size={17} color={UI.text2}/>
    </Tap>
    {open&&<View style={{marginTop:8,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:UI.fg(.15)}}>
      {toggle(vi?'Phụ đề toàn màn hình':'Full-screen lyrics',vi?'Hiện trên bìa lẫn MV. Nút Aa toàn màn hình đổi cùng lựa chọn này.':
        'Shows over both the cover and music video. The full-screen Aa button changes this same setting.',fullscreen,
        value=>updatePrefs({mvFullLyrics:value}))}
      {toggle(vi?'Lời trên MiniPlayer':'Lyrics on MiniPlayer',vi?'Hiện câu đang hát trên thanh phát thu nhỏ khi có lời đồng bộ.':
        'Show the current line on the compact player when synced lyrics are available.',ticker,
        value=>updatePrefs({showMiniLyricsTicker:value}))}
      {toggle(vi?'Giữ màn hình sáng khi xem lời':'Keep the screen on for lyrics',vi?'Dành cho màn lời trong trình phát, khi thiết bị hỗ trợ.':
        'Applies in the player’s lyrics view when supported by the device.',awake,
        value=>updatePrefs({keepAwakeLyrics:value}))}
    </View>}
  </View>;
}

function webFocus(ref:View|null){
  if(Platform.OS==='web')(ref as unknown as HTMLElement|null)?.focus({preventScroll:true});
}

const LyricsStorageCards: React.FC<{fontFamily?:string;expandSources?:boolean}> = ({fontFamily,expandSources}) => {
  const {prefs,updatePrefs,palette,haptic,showToast,downloads,ambient}=useHolySic();
  const vi=prefs.language==='vi';
  const say=(v:string,e:string)=>vi?v:e;
  useStoredLyrics();
  const lyricJobs=useOfflineTasks().filter(row=>inFlight(row.parts.lyrics)).length;
  const [sourceOpen,setSourceOpen]=React.useState(!!expandSources);
  const [sheet,setSheet]=React.useState<{copies:DownloadedTrackMeta[];history:boolean}|null>(null);
  const [reviewOpen,setReviewOpen]=React.useState(false);
  const trigger=React.useRef<View>(null), offlineHeading=React.useRef<View>(null);
  const {saved,overrides}=storedLyricsCount();
  const sources=prefs.lyricsSources||{};
  const keep=prefs.lyricsKeepOffline!==false;
  const offlineCount=Object.keys(downloads).length;
  const sourcesOn=LYRICS_SOURCES.filter(src=>sources[src.id]!==false).length;
  React.useEffect(()=>{if(expandSources)setSourceOpen(true);},[expandSources]);

  const sw=(value:boolean,onChange:(v:boolean)=>void,label:string)=>(
    <Switch value={value} onValueChange={v=>{haptic('selection');onChange(v);}}
      trackColor={{false:UI.surface('#2A2A36'),true:palette.accent}} accessibilityLabel={label}/>
  );

  return <>
    <View style={styles.card}>
      <Tap testID="settings-lyrics-sources" accessibilityRole="button" aria-expanded={sourceOpen}
        accessibilityLabel={say('Nguồn lời','Lyrics sources')} accessibilityState={{expanded:sourceOpen}}
        onPress={()=>setSourceOpen(v=>!v)} style={styles.pipDoor}>
        <Ionicons name="list-outline" color={palette.accent} size={22}/>
        <View style={{flex:1}}>
          <Text style={styles.rowTitle}>{say('Nguồn lời','Lyrics sources')}</Text>
          <Text style={styles.rowDesc}>{say(
            sourcesOn+'/'+LYRICS_SOURCES.length+' nguồn được bật',
            sourcesOn+' of '+LYRICS_SOURCES.length+' sources enabled')}</Text>
        </View>
        <Ionicons name={sourceOpen?'chevron-up':'chevron-down'} size={17} color={UI.text2}/>
      </Tap>
      {sourceOpen&&<View style={styles.sourceDetails}>
        <Text style={styles.rowDesc}>{say(
          'HolySic so khớp tên, nghệ sĩ và độ dài. Nếu lời chưa đúng, chạm nhãn nguồn trong màn Lời để chọn hoặc tự nhập.',
          'HolySic matches title, artist and length. Use the source label in Lyrics to pick a different match or enter your own.')}</Text>
        {LYRICS_SOURCES.map((src,i)=>{
          const supported=src.id!=='zing'||Platform.OS!=='web';
          return <View key={src.id} style={[styles.switchRow,i===LYRICS_SOURCES.length-1&&{borderBottomWidth:0,paddingBottom:0}]}>
            <View style={{flex:1,paddingRight:10}}>
              <Text style={styles.rowTitle}>{src.name}</Text>
              <Text style={styles.rowDesc}>{supported?(vi?src.vi:src.en):say('Chỉ chạy trong bản cài. Lựa chọn này vẫn được lưu.',
                'Runs in the installed app only. Your choice is still saved.')}</Text>
            </View>
            {sw(sources[src.id]!==false,v=>updatePrefs({lyricsSources:{...sources,[src.id]:v}}),src.name)}
          </View>;
        })}
      </View>}
    </View>

    <View style={styles.card}>
      <View ref={offlineHeading} testID="settings-offline-lyrics-card" tabIndex={-1} accessible accessibilityRole="header"
        accessibilityLabel={say('Lời ngoại tuyến','Offline lyrics')} style={styles.offlineLyricsHeader}>
        <Ionicons name="cloud-download-outline" color={palette.accent} size={19}/>
        <View style={{flex:1}}>
          <Text style={styles.rowTitle}>{say('Lời ngoại tuyến','Offline lyrics')}</Text>
          <Text style={styles.rowDesc}>{say(
            saved+' bản tự lưu · '+overrides+' lựa chọn của bạn',
            saved+' cached · '+overrides+' personal choices')}</Text>
        </View>
      </View>
      <View style={[styles.switchRow,{borderBottomWidth:0}]}>
        <View style={{flex:1,paddingRight:10}}>
          <Text style={styles.rowTitle}>{say('Tự lưu lời','Keep lyrics offline')}</Text>
          <Text style={styles.rowDesc}>{say('Giữ lời tìm được cho bài trên máy và bài tải kèm lời. Ưu tiên lời nhúng hoặc .lrc.',
            'Keep matching lyrics for local songs and downloads with lyrics enabled. Embedded lyrics and .lrc take priority.')}</Text>
        </View>
        {sw(keep,v=>updatePrefs({lyricsKeepOffline:v}),say('Tự lưu lời','Keep lyrics'))}
      </View>
      {!!(offlineCount||lyricJobs)&&<Tap testID="offline-lyrics-settings"
        onPress={()=>{haptic('selection');setSheet({copies:Object.values(downloads),history:!!lyricJobs});}}
        style={[styles.bigBtn,{minHeight:44,backgroundColor:palette.accent,marginTop:3}]}
        accessibilityRole="button">
        <Ionicons name={lyricJobs?'time-outline':'add'} size={18} color={palette.onAccent}/>
        <Text style={[styles.bigBtnText,{color:palette.onAccent}]}>
          {lyricJobs?say('Xem '+lyricJobs+' bài đang tải lời','View lyric transfers · '+lyricJobs):
            say('Bổ sung lời cho bài đã tải','Add lyrics to downloads')}
        </Text>
        <Ionicons name="chevron-forward" size={16} color={palette.onAccent}/>
      </Tap>}
      {saved>0&&!lyricJobs&&<Tap ref={trigger} testID="settings-lyrics-clear-review" accessibilityRole="button" feedback="opacity"
        onPress={()=>setReviewOpen(true)} style={styles.lyricCacheDoor}>
        <Ionicons name="trash-outline" size={19} color={UI.text2}/>
        <Text style={[styles.rowTitle,{color:UI.text2,flex:1}]}>{say('Dọn lời tự lưu','Clear cached lyrics')}</Text>
        <Ionicons name="chevron-forward" size={16} color={UI.text2}/>
      </Tap>}
    </View>
    {sheet&&<OfflineSheet copies={sheet.copies} history={sheet.history} preset="lyrics" onClose={()=>setSheet(null)}/>}
    {reviewOpen&&<OfflineLyricReview vi={vi} fontFamily={fontFamily}
      still={ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off'} showToast={showToast}
      close={cleared=>{setReviewOpen(false);requestAnimationFrame(()=>webFocus((cleared?offlineHeading:trigger).current??offlineHeading.current));}}/>}
  </>;
};

function OfflineLyricReview({vi,fontFamily,still,showToast,close}:{vi:boolean;fontFamily?:string;still:boolean;showToast:(s:string)=>void;close:(cleared:boolean)=>void}){
  const say=(v:string,e:string)=>vi?v:e;
  const [review,setReview]=React.useState<SavedLyricsReview>();
  const [busy,setBusy]=React.useState(false);
  const [problem,setProblem]=React.useState('');
  const saving=React.useRef(false), cancel=React.useRef<View>(null);
  const loadError=say('Không đọc được lời tự lưu. Chưa xóa gì.','Could not read cached lyrics. Nothing deleted.');
  React.useEffect(()=>{
    let live=true;
    const focus=requestAnimationFrame(()=>webFocus(cancel.current));
    void reviewSavedLyrics().then(r=>{if(live)setReview(r);},()=>{if(live)setProblem(loadError);});
    return ()=>{live=false;cancelAnimationFrame(focus);};
  },[loadError]);
  const exit=()=>{if(!saving.current)close(false);};
  const confirm=async()=>{
    if(!review?.count||saving.current)return;
    saving.current=true;setBusy(true);setProblem('');
    try{
      const result=await clearReviewedLyrics(review,()=>!OfflineQueue.list().some(row=>inFlight(row.parts.lyrics)));
      if(result.status==='changed'){
        setReview(result.review);
        setProblem(say('Lời tự lưu vừa thay đổi. Hãy xem lại số bản.','The cache changed. Review the new count.'));
      }else if(result.status==='busy'){
        setProblem(say('Đang tải lời. Đợi tải xong rồi xem lại.','Lyrics are downloading. Wait for the download to finish.'));
      }else{
        OfflineQueue.forgetSavedLyrics(result.ids);
        const n=result.ids.length;
        showToast(result.cleanupPending?say('Đã gỡ '+n+' bản tự lưu. Chưa dọn xong dữ liệu trên máy.',
          'Removed '+n+' cached entries. Device cleanup was incomplete.'):
          say('Đã dọn '+n+' bản lời tự lưu','Removed '+n+' cached lyric copies'));
        close(true);
      }
    }catch{setProblem(say('Chưa dọn được lời tự lưu. Hãy thử lại.','Could not clear the cache. Try again.'));}
    finally{saving.current=false;setBusy(false);}
  };

  const title=say('Dọn lời tự lưu','Clear cached lyrics');
  const subtitle=review?.count?say('Dọn '+review.count+' bản lời tự lưu?',
    'Clear '+review.count+' cached '+(review.count===1?'copy?':'copies?')):
    review?say('Không còn bản lời tự lưu.','No cached lyrics remain.'):problem?'':say('Đang kiểm tra lời đã lưu…','Checking cached lyrics…');
  return <SheetModal visible peek="contents" still={still} closeLabel={say('Đóng','Close')} title={title}
    wrapTitle onClose={exit} canGestureClose={()=>!saving.current} fontFamily={fontFamily}>
    <ScrollView style={{flexShrink:1}} contentContainerStyle={styles.lyricReviewBody}>
      {!!subtitle&&<Text accessibilityRole="header" style={styles.rowTitle}>{subtitle}</Text>}
      <Text style={styles.rowDesc}>{say('Giữ nguyên bài đã tải, lời bạn đã chọn hoặc sửa, bản nháp và tệp .lrc. Các bản tự lưu có thể được tìm lại khi có mạng.',
        'Downloaded songs, your chosen or edited lyrics, drafts and .lrc files stay. Cached lyrics can be found again online.')}</Text>
      {!!problem&&<Text accessibilityRole="alert" style={[styles.rowDesc,{color:UI.danger}]}>{problem}</Text>}
      <View style={styles.lyricReviewActions}>
        <Tap ref={cancel} onPress={exit} disabled={busy} accessibilityRole="button" style={styles.lyricReviewButton}>
          <Text style={styles.rowTitle}>{say('Hủy','Cancel')}</Text>
        </Tap>
        {!!review?.count&&<Tap testID="settings-lyrics-clear-confirm" accessibilityRole="button" disabled={busy}
          onPress={confirm} style={[styles.lyricReviewButton,{borderColor:UI.danger,opacity:busy?.55:1}]}>
          <Text style={[styles.rowTitle,{color:UI.danger}]}>{busy?say('Đang dọn…','Clearing…'):say('Dọn bản tự lưu','Clear cached copies')}</Text>
        </Tap>}
      </View>
    </ScrollView>
  </SheetModal>;
}

const styles = themedSheet(() => ({
  pipDoor:{flexDirection:'row',alignItems:'center',gap:10,minHeight:44},
  pipBody:{marginTop:9},
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.08),
  },
  sourceDetails:{marginTop:7,paddingTop:9,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:UI.fg(.15)},
  offlineLyricsHeader:{minHeight:38,alignItems:'center',flexDirection:'row',gap:10},
  lyricCacheDoor:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:UI.fg(.14),minHeight:45,
    flexDirection:'row',alignItems:'center',gap:10,marginTop:3,paddingVertical:6},
  lyricReviewBody:{width:'100%',maxWidth:500,alignSelf:'center',paddingHorizontal:18,paddingBottom:14,gap:7},
  lyricReviewActions:{flexDirection:'row',justifyContent:'flex-end',flexWrap:'wrap',gap:8,marginTop:6},
  lyricReviewButton:{minHeight:44,borderWidth:1,borderColor:UI.fg(.2),borderRadius:12,paddingHorizontal:13,
    paddingVertical:8,justifyContent:'center',alignItems:'center'},
  bigBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginTop: 12,
  },
  bigBtnText: { fontSize: 14, fontWeight: '800', flexShrink: 1 },
  // Halo Noir: page sections in the display serif (follows Settings › Look › Big titles)
  sectionTitle: {
    color: UI.text,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '600',
    letterSpacing: -0.2,
    fontFamily: DISPLAY_SERIF,
    marginTop: 24,
    marginBottom: 10,
  },
  card: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  rowTitle: { color: UI.text, fontSize: 14.5, fontWeight: '700' },
  rowDesc: { color: UI.text2, fontSize: 12, lineHeight: 17, marginTop: 2 },
  subLabel: { color: UI.fg(0.88), fontSize: 13, fontWeight: '700' },
  effectGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  effectCard: {
    width: '48.5%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 8,
    backgroundColor: UI.fg(0.03),
  },
  effectStage: {
    height: 62,
    borderRadius: 11,
    backgroundColor: '#15121F',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  effectMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 7,
  },
  effectName: { color: UI.text, fontSize: 13.5, fontWeight: '800', flexShrink: 1 },
  effectDesc: { color: UI.text3, fontSize: 11, lineHeight: 15, marginTop: 2 },
  iconGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, marginTop: 12 },
  iconCell: { width: '25%', alignItems: 'center' },
  iconRing: { padding: 3, borderRadius: 19, borderWidth: 2.5 },
  iconImg: { width: 56, height: 56, borderRadius: 13 },
  iconLabel: { color: UI.text2, fontSize: 11, marginTop: 5, maxWidth: '94%' },
}));
