import {coverRoomGradient} from '../../services/artwork/playerRoom';
// App, Player and full-screen art use independent preferences. Keep these previews
// still: the current palette and optional local cover, no network, player or clock.
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { Image, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { coverDepth } from '../../../modules/holysic-cover-depth';
import type { HolySicPreferences, PlayerBackgroundStyle } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { reflectionStrength } from '../../services/artwork/sleeveLighting';
import { mix, withAlpha } from '../../theme/colorMath';
import { T as UI, themedSheet } from '../../theme/ui';
import { useArtworkUri } from '../ArtworkImage';
import { useAmbientColors } from '../ambient/AmbientLight';
import { SleeveLight } from '../ambient/SleeveLight';
import { LowRes } from '../ui/LowRes';
import { Tap } from '../ui/Tap';
import { COVER_EFFECTS, CoverEffectSample } from '../video/CoverEffectSample';
import { coverEffect } from '../video/coverStage';

export const backdropPanels = [
  ['app', 'Ứng dụng', 'App'],
  ['player', 'Trình phát', 'Player'],
  ['cover', 'Toàn màn hình', 'Full screen'],
] as const;
export type BackdropPanel = typeof backdropPanels[number][0];

const backgrounds = [
  ['AMBIENT', 'Ánh bìa', 'Ambient'],
  ['APPLE_MUSIC', 'Đan màu', 'Mesh'],
  ['COVER_GRADIENT', 'Chuyển sắc', 'Gradient'],
  ['DARK_GRADIENT', 'Tông tối', 'Dark'],
  ['SOLID', 'Đen', 'Black'],
] as const;
const strength = [
  ['off', 'Tắt', 'Off'], ['low', 'Nhẹ', 'Low'], ['medium', 'Vừa', 'Medium'], ['high', 'Mạnh', 'High'],
] as const;

type LightPrefs = Pick<HolySicPreferences, 'playerBackground' | 'ambientLight' | 'ambientBreathing' |
  'ambientSpill' | 'fullCoverEffect' | 'fullCoverDepth'>;
type Change = { before: Partial<LightPrefs>; after: Partial<LightPrefs> };
type Gradient = readonly [string, string, ...string[]];

// Large screens have room to compare on the actual sleeve. Only use a local
// copy identified by the playing recording. Never fetch a remote cover here.
function LocalSample({ colors, light, reflected }: { colors: Gradient; light: number; reflected: boolean }) {
  const { currentTrack } = useHolySic();
  const art = useAmbientColors();
  const uri = useArtworkUri(currentTrack?.artworkUrl, currentTrack?.id,currentTrack??undefined);
  const [failed, fail] = useState('');
  const [ready, loaded] = useState('');
  if (!currentTrack || failed === uri || !/^(?:blob:|file:\/\/|data:image\/(?:png|jpe?g);)/i.test(uri)) return null;
  return <LinearGradient pointerEvents="none" accessible={false} testID="settings-light-preview"
    colors={colors} start={{x: .1, y: 0}} end={{x: .9, y: 1}} style={s.scene}>
    {light > 0 && ready === uri && <View style={s.sceneGlow} testID="settings-preview-light">
      <LowRes><SleeveLight colors={art} level={light}/></LowRes>
    </View>}
    {reflected && <LinearGradient colors={['#00000000', '#000000fb']} style={s.shade}/>}
    <Image key={uri} source={{uri}} style={s.sceneArt} fadeDuration={0} accessible={false}
      onLoad={() => loaded(uri)} onError={() => fail(uri)}/>
    {reflected && ready === uri && <View style={s.sceneFloor} testID="settings-preview-floor">
      <Image source={{uri}} style={[s.sceneArt, {transform: [{translateY: -24}, {scaleY: -.55}], opacity: reflectionStrength(art, light > 0)}]}
        fadeDuration={0} accessible={false}/>
      <LinearGradient colors={['#00000000', '#00000022', '#000000fd']} style={StyleSheet.absoluteFill}/>
    </View>}
  </LinearGradient>;
}

export function BackdropLighting({ panel }: { panel: Exclude<BackdropPanel, 'app'> }) {
  const { prefs, palette, darkPalette, haptic, ambient, updatePrefs, perfSaver, activeTab, playerRoomArtwork } = useHolySic();
  const art = useAmbientColors();
  const vi = prefs.language === 'vi';
  const t = (vn: string, en: string) => vi ? vn : en;
  const [change, setChange] = useState<Change>();
  // Immediate settings like the original controls. Undo only the touched fields,
  // and never overwrite a newer value chosen in the full-screen wand.
  const matches = (patch: Partial<LightPrefs>) =>
    Object.entries(patch).every(([k, v]) => prefs[k as keyof LightPrefs] === v);
  const apply = (after: Partial<LightPrefs>) => {
    if (matches(after)) return;
    const before = Object.fromEntries(Object.keys(after).map(k => [k, prefs[k as keyof LightPrefs]]));
    haptic('selection');
    setChange({ before, after });
    updatePrefs(after);
  };
  const title = panel === 'player' ? t('Nền trình phát', 'Player background') : t('Hiệu ứng bìa', 'Cover effects');
  const {height, width, fontScale} = useWindowDimensions();
  const tall = height >= 710 && width >= 350 && fontScale < 1.35 && activeTab === 'settings' && !perfSaver.active && !ambient.lowPower;
  const onLight = prefs.ambientLight !== 'off';
  const follow = coverEffect('auto', ambient.level) === 'both';
  const playerGradients: Record<PlayerBackgroundStyle, Gradient> = {
    AMBIENT: [mix('#0a0a10', art.corners[0], .78), mix('#0a0a10', art.corners[3], .7), '#08090b'],
    APPLE_MUSIC: darkPalette.appleMesh,
    COVER_GRADIENT: coverRoomGradient(playerRoomArtwork||art),
    DARK_GRADIENT: [darkPalette.surface, '#0A0A0F', '#040406'],
    SOLID: ['#050508', '#020204', '#000000'],
  };
  const selectedEffect = coverEffect(prefs.fullCoverEffect, ambient.level);
  const player = panel === 'player';
  const resolved = prefs.playerBackground==='COVER_GRADIENT'?'COVER_GRADIENT':prefs.pureBlack || prefs.playerStyle === 'BEDSIDE' ? 'SOLID'
    : prefs.playerBackground === 'AMBIENT' && !onLight ? 'COVER_GRADIENT' : prefs.playerBackground;
  const option = (id: string, name: string, on: boolean, pick: () => void, preview?: React.ReactNode) =>
    <Tap key={id} testID={'settings-light-' + id} feedback="opacity" accessibilityRole="radio"
      accessibilityLabel={name} accessibilityState={{ checked: on }} aria-checked={on}
      style={[s.choice, !!preview && s.tile, fontScale > 1.3 && {flexBasis: 95}, on && {
        borderColor: palette.accent, backgroundColor: preview ? palette.accent + '1e' : palette.accent,
      }]} onPress={pick}>
      {preview}
      {on && preview && <View style={[s.check, {backgroundColor: palette.accent}]}>
        <Ionicons name="checkmark" color={palette.onAccent} size={13}/>
      </View>}
      <Text style={[s.option, !preview && on && {color: palette.onAccent}]}>{name}</Text>
    </Tap>;

  const toggle = (key: 'ambientBreathing' | 'ambientSpill' | 'fullCoverDepth', label: string, hint?: string) => {
    const enabled = key === 'fullCoverDepth' || onLight;
    const checked = prefs[key] === true;
    return <Tap accessibilityRole="switch" testID={'settings-toggle-' + key}
      accessibilityLabel={label} accessibilityHint={hint} disabled={!enabled}
      accessibilityState={{ checked, disabled: !enabled }} aria-checked={checked} feedback="opacity"
      onPress={() => apply({ [key]: !checked })} style={s.row}>
      <View style={s.copy}>
        <Text style={[s.toggleText, !enabled && { color: UI.text2 }]}>{label}</Text>
        {hint && <Text style={s.detail}>{hint}</Text>}
      </View>
      <View style={[s.track, checked && {backgroundColor: enabled ? palette.accent : UI.fg(.28), alignItems: 'flex-end'}]}>
        <View style={[s.knob, checked && enabled && {backgroundColor: palette.onAccent}]}/>
      </View>
    </Tap>;
  };
  return <View testID={'settings-lighting-' + panel} style={s.card}>
    <View style={s.head}>
      <Text style={s.title} accessibilityRole="header">{title}</Text>
      {change && matches(change.after) && <Tap testID="settings-light-undo" feedback="opacity"
        accessibilityRole="button" accessibilityLabel={t('Hoàn tác', 'Undo')} style={s.undo}
        onPress={() => {
          if (!matches(change.after)) return;
          haptic('selection');
          updatePrefs(change.before);
          setChange(undefined);
        }}>
        <Ionicons name="arrow-undo-outline" size={17} color={UI.text} />
        <Text style={s.undoText}>{t('Hoàn tác', 'Undo')}</Text>
      </Tap>}
    </View>
    {tall && <LocalSample colors={player ? playerGradients[resolved] : ['#0d0d14', '#000000']}
      light={player ? resolved === 'AMBIENT' ? ambient.level : 0
        : selectedEffect === 'light' || selectedEffect === 'both' ? ambient.level || .8 : 0}
      reflected={!player && (selectedEffect === 'mirror' || selectedEffect === 'both')}/>}
    {player ? <>
      <View style={s.grid} accessibilityRole="radiogroup" accessibilityLabel={title}>
        {backgrounds.map(([id, vn, en]) => option(id, t(vn, en), id === prefs.playerBackground,
          () => apply({ playerBackground: id }),
          <CoverEffectSample art={art} background={playerGradients[id]} glow={id === 'AMBIENT'} reflection={false} player/>))}
      </View>
      <Text style={s.label}>{t('Ánh sáng quanh bìa', 'Cover light')}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('Ánh sáng quanh bìa', 'Cover light')} style={s.grid}>
        {strength.map(([id, vn, en]) => option('level-' + id, t(vn, en), id === prefs.ambientLight,
          () => apply({ ambientLight: id })))}
      </View>
      <View style={s.group}>
        {toggle('ambientBreathing', t('Ánh sáng nhịp theo nhạc', 'Breathe with the music'))}
        {toggle('ambientSpill', t('Lan sáng ra MiniPlayer & Trang chủ', 'Spill onto MiniPlayer & Home'))}
      </View>
      <Text style={s.detail} testID="settings-palette-note" accessibilityLiveRegion="polite">
        {prefs.playerBackground==='COVER_GRADIENT' ? t('Màu bìa áp dụng riêng cho trình phát; không đổi nền của ứng dụng.',
          'Cover color applies just to the player; the rest of the app is unchanged.')
          : prefs.pureBlack ? t('Đen tuyệt đối đang ưu tiên nền đen.', 'Pure Black takes priority over the palette.')
          : prefs.playerStyle === 'BEDSIDE' ? t('Kiểu đồng hồ dùng nền đen riêng.', 'Bedside uses its own dark background.')
          : !onLight && prefs.playerBackground === 'AMBIENT' ? t('Ánh sáng đang tắt. Nền chuyển sang màu bìa.', 'Light is off. The background falls back to the cover gradient.')
          : t('Kiểu trình phát có nền riêng sẽ giữ nền đó.', 'Styles with their own background keep it.')}
      </Text>
      {!onLight ? <Text style={s.detail}>{t('Bật lại ánh sáng để dùng hai lựa chọn trên.', 'Turn the light back on to use these options.')}</Text>
        : ambient.lowPower ? <Text style={s.detail}>{t('Nguồn điện thấp: ánh sáng dịu và đứng yên.', 'Low Power Mode keeps light dim and steady.')}</Text>
        : ambient.reduceMotion ? <Text style={s.detail}>{t('Giảm chuyển động: ánh sáng không phóng to, thu nhỏ.', 'Reduce Motion: the light does not zoom.')}</Text>
        : perfSaver.active ? <Text style={s.detail}>{t('Tiết kiệm pin có thể tạm giảm hiệu ứng.', 'Battery saver may temporarily reduce effects.')}</Text> : null}
    </> : <>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('Nền toàn màn hình', 'Full-screen backdrop')}>
        <View style={s.grid}>
          {COVER_EFFECTS.map(([id, vn, en]) => option(id, t(vn, en), prefs.fullCoverEffect === id,
            () => apply({ fullCoverEffect: id }),
            <CoverEffectSample art={art} glow={id === 'light' || id === 'both'}
              reflection={id === 'mirror' || id === 'both'}/>))}
        </View>
        <Tap feedback="opacity" accessibilityRole="radio" testID="settings-light-auto"
          accessibilityState={{checked: prefs.fullCoverEffect === 'auto'}} aria-checked={prefs.fullCoverEffect === 'auto'}
          onPress={() => apply({ fullCoverEffect: 'auto' })} style={s.row}>
          <Ionicons name={prefs.fullCoverEffect === 'auto' ? 'checkmark-circle' : 'ellipse-outline'} size={21}
            color={prefs.fullCoverEffect === 'auto' ? palette.accent : UI.text2}/>
          <View style={s.copy}>
            <Text style={s.toggleText}>{t('Theo ánh sáng trình phát', 'Follow player light')}</Text>
            <Text style={s.detail}>{prefs.fullCoverEffect !== 'auto' ? t('Bật cả hai khi có ánh sáng.', 'Both effects when light is on.')
              : follow ? t('Hiện tại: cả hai hiệu ứng', 'Currently: both effects') : t('Hiện tại: tắt cả hai', 'Currently: no effects')}</Text>
          </View>
        </Tap>
      </View>
      <Text style={s.detail}>{t('Chỉ áp dụng cho bìa toàn màn hình, không đổi MV. Phản chiếu cần ảnh bìa đã tải.',
        'For full-screen artwork only, not video. Reflection needs loaded artwork.')}</Text>
      {coverDepth ? <>
        {toggle('fullCoverDepth', t('Bìa nổi toàn màn hình', 'Full-screen cover depth'),
          t('Tách chủ thể khi bìa đủ rõ.', 'For covers with a distinct subject.'))}
        {prefs.fullCoverDepth && <Tap style={s.row} accessibilityRole="button"
          accessibilityLabel={t('Đặt lại toàn bộ hiệu ứng bìa', 'Reset all cover effects')}
          onPress={() => apply({fullCoverEffect: 'auto', fullCoverDepth: false})}>
          <Text style={s.toggleText}>{t('Đặt lại toàn bộ hiệu ứng bìa', 'Reset all cover effects')}</Text>
        </Tap>}
      </> : <Text style={s.detail}>{t('Bìa nổi cần iPhone hỗ trợ tính năng này từ iOS 17.', 'Cover depth requires a supported iPhone on iOS 17 or later.')}</Text>}
    </>}
  </View>;
}

const s = themedSheet(() => ({
  card: { paddingHorizontal: 11, paddingBottom: 13, borderRadius: UI.radius ?? 20, backgroundColor: withAlpha(UI.sheet, .96) },
  head: { minHeight: 47, flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flex: 1, paddingVertical: 7, fontWeight: '700', fontSize: 16, color: UI.text },
  undo: { minHeight: 44, paddingHorizontal: 4, maxWidth: '46%', flexDirection: 'row', gap: 4, alignItems: 'center' },
  undoText: { fontSize: 13, fontWeight: '600', color: UI.text, flexShrink: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  scene: { height: 146, paddingTop: 12, marginBottom: 10, borderRadius: 13, alignItems: 'center', overflow: 'hidden' },
  shade: { position: 'absolute', bottom: 0, height: 60, left: 0, right: 0 },
  // The same projection as the full-screen sleeve, here scaled to 106 pt.
  sceneGlow: { position: 'absolute', top: -13, width: 187, height: 156, alignSelf: 'center' },
  sceneArt: { width: 106, height: 106, borderRadius: 7, borderWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff4d' },
  sceneFloor: { width: 106, height: 26, marginTop: 2, overflow: 'hidden', borderRadius: 6, backgroundColor: '#000' },
  // Let enlarged labels wrap the visual grid, never truncate individual words.
  choice: { flexGrow: 1, flexBasis: 52, minWidth: 44, minHeight: 44,
    ...(Platform.OS === 'web' ? {minWidth: 'min-content'} as object : {}), maxWidth: '100%', justifyContent: 'center',
    paddingHorizontal: 2, paddingVertical: 3, borderRadius: 11, backgroundColor: UI.fg(.07), borderWidth: 1.5, borderColor: 'transparent' },
  tile: { flexBasis: 48, backgroundColor: UI.fg(.04), justifyContent: 'flex-start', paddingBottom: 6, gap: 5 },
  check: { position: 'absolute', top: 4, right: 3, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  option: { color: UI.text, fontSize: 13, fontWeight: '600', textAlign: 'center', flexShrink: 1, maxWidth: '100%' },
  detail: { fontSize: 13, lineHeight: 18, marginTop: 5, color: UI.text2 },
  label: { fontSize: 15, fontWeight: '700', color: UI.text, marginTop: 11, marginBottom: 8 },
  group: { marginTop: 8 },
  row: { minHeight: 47, gap: 8, flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderColor: UI.fg(.1) },
  copy: { flex: 1, minWidth: 0 },
  toggleText: { fontSize: 14, fontWeight: '600', color: UI.text, flexShrink: 1 },
  track: { height: 25, width: 43, backgroundColor: UI.fg(.15), padding: 3, borderRadius: 13 },
  knob: { backgroundColor: UI.text, width: 19, height: 19, borderRadius: 10 },
}));
