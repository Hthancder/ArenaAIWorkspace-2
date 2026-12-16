import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import { ACCENT_PRESETS, PLAYER_STYLE_META } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { origin, resolveLook } from '../../services/playback/playerLook';
import { sessionLook } from '../../services/playback/sessionLook';
import { useSpaceHold, useSpaces } from '../../services/spaces/runtime';
import { chooseTaste, editTaste, matchingTaste, tastes, personalTastes, trialValues, type SetupLook, type Taste } from '../../services/ui/setupLook';
import { LookPreview } from '../settings/LookPreview';
import { Tap } from '../ui/Tap';

type Props = {
  draft: SetupLook;
  change: (value: SetupLook) => void;
  scroll: React.RefObject<ScrollView | null>;
  disabled: boolean;
};

export function SetupLookStep({ draft, change, scroll, disabled }: Props) {
  const { rawPrefs, ambient, darkPalette, currentTrack, queue, queueIndex, likedTracks, downloads, history, perfSaver } = useHolySic();
  const { width, fontScale } = useWindowDimensions();
  const vi = rawPrefs.language === 'vi';
  const t = (v: string, e: string) => vi ? v : e;
  const [scene, setScene] = useState<'home' | 'player'>('home');
  const [largeText, setLargeText] = useState(false);
  const [pickedManual, setPickedManual] = useState(false);
  const manualY = useRef(0);
  const manualButton = useRef<View>(null);
  const oneColumn = fontScale > 1.25 || largeText;
  const space = useSpaces().result.item;
  useSpaceHold();
  const reduced = ambient.reduceMotion || perfSaver.active || ambient.lowPower;
  const values = trialValues(draft);
  const p = { ...draft.base, ...values, language: rawPrefs.language };
  // Freeze the illustration for the whole visit. Never start a resolver,
  // advance the queue or acquire another player's audio / sensor subscriptions.
  const [sample] = useState(() => {
    const track = currentTrack ?? likedTracks[0] ?? Object.values(downloads)[0]?.track ?? history[0]?.track;
    if (!track) return null;
    const cover = downloads[track.id]?.artworkLocalUri;
    const playing = queue[queueIndex];
    const playlist = currentTrack && playing?.id === track.id ? origin(playing)?.playlist : undefined;
    const look = resolveLook(draft.base, track, playlist, currentTrack ? sessionLook() : undefined);
    return { track: cover ? { ...track, artworkUrl: cover } : track, look };
  });
  const personal=React.useMemo(()=>personalTastes(draft.base),[draft.base]);
  const selected = draft.selected;
  const suggested = selected?.player;
  const style = draft.applyPlayer && suggested ? suggested : sample?.look.style ?? resolveLook(draft.base).style;
  const name = (choice?: Taste) => choice ? t(choice.vi, choice.en) : t('Tùy chỉnh', 'Custom');
  const current = matchingTaste(draft.base);
  const changed = Object.keys(values).some(k => p[k as keyof typeof p] !== draft.base[k as keyof typeof p]);
  const label = !changed && !draft.applyPlayer ? t('Đang dùng', 'In use') + ' · ' + name(current)
    : selected ? t('Đang thử', 'Preview') + ' · ' + name(selected) : t('Đã chỉnh', 'Edited');
  const manualSelected = !selected && (pickedManual || Object.keys(draft.manual).length > 0);
  const choose = (choice?: Taste) => {
    setPickedManual(!choice);
    change(chooseTaste(draft, choice));
    if (!choice) {
      scroll.current?.scrollTo({ y: Math.max(0, manualY.current - 12), animated: !reduced });
      manualButton.current?.focus();
    }
  };
  const check = <Ionicons name="checkmark" size={17} color="#FFF" />;
  const segments = <K extends 'themeMode' | 'motionFx',>(key: K, title: string, choices: [typeof p[K], string][]) => (
    <View>
      <Text style={styles.label}>{title}</Text>
      <View style={[styles.group, oneColumn && styles.vertical]}>
        {choices.map(([value, text]) => {
          const on = p[key] === value;
          return <Tap key={value} accessibilityRole="button" accessibilityLabel={text}
            ref={key === 'themeMode' && value === 'auto' ? manualButton : undefined}
            disabled={disabled} accessibilityState={{ selected: on }} aria-selected={on} feedback="opacity"
            onPress={() => change(editTaste(draft, { [key]: value }))}
            style={[styles.segment, oneColumn && styles.stacked, on && styles.segmentOn]}>
            <Text style={[styles.text, !on && styles.muted]}>{text}</Text>{on && check}
          </Tap>;
        })}
      </View>
    </View>
  );
  return <>
    <View style={styles.tabs}>
      {(['home','player'] as const).map(key => {
        const active = scene === key;
        const text = key === 'home' ? t('Trang chủ','Home') : t('Trình phát','Player');
        return <Tap key={key} accessibilityRole="button" accessibilityLabel={text} feedback="opacity"
          accessibilityState={{ selected: active }} aria-selected={active} onPress={() => setScene(key)} disabled={disabled}
          style={[styles.tab, active && { borderColor:darkPalette.accent }]}>
          <Text style={[styles.text, !active && styles.muted]}>{text}</Text>
        </Tap>;
      })}
    </View>
    <LookPreview prefs={p} scene={scene} track={sample?.track} style={style} compact={width < 360} reduced={reduced} />
    <Text accessibilityLiveRegion="polite" style={styles.note}
      onLayout={e => { if (e.nativeEvent.layout.height > 32) setLargeText(true); }}>{label}</Text>
    <View style={styles.tastes}>
      {[...tastes, undefined].map(choice => {
        const on = choice ? selected?.pack.id === choice.pack.id : manualSelected;
        const text = choice ? name(choice) : t('Tự chỉnh','Custom');
        return <Tap key={choice?.pack.id ?? 'manual'} accessibilityRole="button" accessibilityLabel={text}
          disabled={disabled} feedback="opacity" accessibilityState={{ selected: on }} aria-selected={on}
          onPress={() => choose(choice)}
          style={[styles.choice, oneColumn && styles.full, on && { borderColor:darkPalette.accent }]}>
          {choice ? <View style={[styles.disc, { backgroundColor: choice.pack.accent }]}>
            <View style={styles.spindle} />
          </View> : <Ionicons name="options-outline" size={18} color="#DDD8E4" />}
          <Text style={[styles.text, { flex: 1, textAlign:'left' }, !on && styles.muted]}>{text}</Text>
          {on ? check : !choice && <Ionicons name="chevron-down" size={15} color="#DDD8E4" />}
        </Tap>;
      })}
    </View>
    {!!personal.length && <View>
      <Text style={styles.label}>{t('Mẫu của tôi','My styles')}</Text>
      {personal.map(choice=><Tap key={choice.pack.id} accessibilityRole="button"
        accessibilityState={{selected:choice.pack.id===selected?.pack.id}} disabled={disabled}
        onPress={()=>choose(choice)} style={[styles.choice,choice.pack.id===selected?.pack.id && {borderColor:darkPalette.accent}]}>
        <Text style={[styles.text,{flex:1,textAlign:'left'}]}>{name(choice)}</Text>
        {choice.pack.id===selected?.pack.id && check}
      </Tap>)}
    </View>}
    {suggested && <View>
      <Tap accessibilityRole="switch" accessibilityState={{ checked: draft.applyPlayer }} aria-checked={draft.applyPlayer}
        accessibilityLabel={t('Áp dụng cả kiểu trình phát', 'Use player style too')}
        accessibilityValue={{text: PLAYER_STYLE_META.find(m => m.id === suggested)?.titleEn}}
        disabled={disabled} feedback="opacity" style={styles.switchRow}
        onPress={() => change({ ...draft, applyPlayer: !draft.applyPlayer })}>
        <Text style={[styles.text,{flex:1,textAlign:'left'}]}>{t('Áp dụng cả kiểu trình phát', 'Use player style too') + ' · ' +
          PLAYER_STYLE_META.find(m => m.id === suggested)?.titleEn}</Text>
        <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Switch disabled={Platform.OS === 'web'} focusable={false} value={draft.applyPlayer} trackColor={{ true: darkPalette.accent, false: '#655F69' }} />
        </View>
      </Tap>
      <Text style={styles.note}>{draft.applyPlayer
        ? t('Đổi màu, nền, phông chữ và kiểu trình phát chung.', 'Change colours, background, fonts and default player.')
        : scene === 'player' ? t('Đang thử màu · Giữ kiểu hiện tại', 'Previewing colours · Keep current style')
          : t('Đổi màu, nền và phông chữ. Giữ kiểu trình phát.', 'Change colours, background and fonts. Keep the player.')}</Text>
    </View>}
    {(scene === 'player' || draft.applyPlayer) && sample && sample.look.source !== 'global' &&
      <Text style={styles.note}>{t('Bài này đang dùng kiểu riêng.', 'This track uses a separate style.')}</Text>}
    {space && <Text style={styles.note}>{t('Lưu vào bản chung. Vẫn dùng Không gian “', 'Saved as your default. Space “') +
      space.name + t('” cho đến khi bạn đổi.', '” stays active.')}</Text>}
    {perfSaver.active && <Text style={styles.note}>
      {t('Hiệu ứng đang giảm để tiết kiệm pin.', 'Effects are reduced to save power.')}</Text>}
    <View onLayout={e => { manualY.current = e.nativeEvent.layout.y; }} style={styles.manual}>
      {segments('themeMode', t('Giao diện','Appearance'), [['auto',t('Hệ thống','System')],['dark',t('Tối','Dark')],['light',t('Sáng','Light')]])}
      {segments('motionFx', t('Chuyển động theo độ nghiêng','Tilt effects'), [['off',t('Tắt','Off')],['low',t('Nhẹ','Low')],['medium',t('Vừa','Mid')],['high',t('Mạnh','High')]])}
      <View>
        <Text style={styles.label}>{t('Màu nhấn','Accent colour')}</Text>
        <View style={styles.row}>
          {ACCENT_PRESETS.map(a => {
            const active = p.accentColor === a.color && p.musicColorMode === (a.color === 'dynamic' ? 'art' : 'theme');
            return <Tap key={a.id} accessibilityRole="button" accessibilityLabel={t(a.vi,a.en)}
              accessibilityState={{ selected: active }} aria-selected={active} feedback="opacity" disabled={disabled}
              onPress={() => change(editTaste(draft, { accentColor: a.color }))}
              style={[styles.swatch, oneColumn && styles.full, active && styles.active]}>
              <View style={[styles.color, { backgroundColor: a.color === 'dynamic' ? '#373341' : a.color }]}>
                {a.color === 'dynamic' && <Ionicons name="color-palette" size={16} color="#FFF" />}
              </View>
              <Text style={[styles.note,{color:'#FFF',textAlign:'center'}]}>{t(a.vi,a.en)}</Text>
              {active && check}
            </Tap>;
          })}
        </View>
      </View>
    </View>
  </>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection:'row', gap: 8 },
  tab: { flex: 1, minHeight: 44, borderBottomWidth:2, borderColor:'transparent',
    alignItems:'center', justifyContent:'center', paddingVertical:4 },
  text: { color:'#FFF', fontSize: 15, fontWeight:'600', flexShrink:1, textAlign:'center' },
  muted: { color:'#DBD7E1', fontWeight:'400' },
  note: { color:'#D6D2DE', fontSize: 14 },
  row: { flexDirection:'row', flexWrap:'wrap', gap: 8 },
  tastes: { flexDirection:'row', flexWrap:'wrap', columnGap:16 },
  choice: { flexDirection:'row', minHeight:52, flexGrow:1, flexBasis:'46%', alignItems:'center', gap:8,
    paddingVertical:6, borderBottomWidth:StyleSheet.hairlineWidth, borderColor:'#FFFFFF22' },
  disc: { width:18, height:18, borderRadius:9, alignItems:'center', justifyContent:'center' },
  spindle: { width:5, height:5, borderRadius:3, backgroundColor:'#15151C' },
  group: { flexDirection:'row', borderRadius:12, backgroundColor:'#FFFFFF0D', padding:3 },
  vertical: { flexDirection:'column' },
  segment: { flexDirection:'row', flexGrow:1, flexBasis:0, minHeight:46, gap:4,
    alignItems:'center', justifyContent:'center', padding:4 },
  stacked: { flexBasis:'auto' },
  segmentOn: { backgroundColor:'#FFFFFF23', borderRadius:10 },
  full: { flexBasis:'100%' },
  active: { borderColor:'#C8C2CD', backgroundColor:'#FFFFFF22' },
  switchRow: { flexDirection:'row', alignItems:'center', minHeight: 52, gap: 8 },
  manual: { gap: 20, paddingTop: 12 },
  label: { color:'#FFF', fontWeight:'700', fontSize:16, marginBottom: 10 },
  swatch: { flexDirection:'row', flexWrap:'wrap', alignItems:'center', justifyContent:'center', gap: 6, minHeight: 52, padding: 4,
    flexGrow:1, flexBasis:'30%', borderRadius:12, borderWidth:1, borderColor:'transparent' },
  color: { width:24, height:24, borderRadius:12, alignItems:'center', justifyContent:'center' },
});
