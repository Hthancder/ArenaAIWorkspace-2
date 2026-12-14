import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { AccessibilityInfo, findNodeHandle, useWindowDimensions, KeyboardAvoidingView, Platform, Switch, TextInput, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {advance, readProgress, steps} from './setupProgress';
import { HolySicPreferences } from '../../constants/preferences';
import { DISPLAY_SERIF, HOLYSIC_COLORS, resolveFontFamily } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { HolySicMarkIcon } from '../HolySicIcons';
import { SheetSlot, useModalLayer } from '../overlay/ModalLayers';
import { Tap } from '../ui/Tap';
import { MiuWelcomeSetup } from './MiuWelcomeSetup';
import { SetupLookStep } from './SetupLookStep';
import { beginLook, resolveConflict, type LookConflict } from '../../services/ui/setupLook';

const FEATURES: { icon: string; vi: string; en: string; dvi: string; den: string }[] = [
  {
    icon: 'flash',
    vi: 'Phát bản đầy đủ, nhiều nguồn',
    en: 'Full tracks, many sources',
    dvi: 'YouTube Music · Monochrome FLAC · JioSaavn, tự nhớ nguồn chạy tốt',
    den: 'YouTube Music · Monochrome FLAC · JioSaavn with source memory',
  },
  {
    icon: 'link',
    vi: 'Dán link là nghe',
    en: 'Paste a link to play',
    dvi: 'YouTube, Spotify, Apple Music; nhập cả playlist Spotify/YouTube',
    den: 'YouTube, Spotify, Apple Music; import whole playlists',
  },
  {
    icon: 'globe-outline',
    vi: 'Bảng xếp hạng 60 quốc gia',
    en: 'Charts in 60 countries',
    dvi: 'Lọc theo thể loại: K-Pop, Hip-Hop, Indie…',
    den: 'Filter by genre: K-Pop, Hip-Hop, Indie…',
  },
  {
    icon: 'list',
    vi: 'Tìm theo danh sách',
    en: 'Search a list',
    dvi: 'Dán cả danh sách bài, chọn bản đúng, lưu thành playlist',
    den: 'Paste a song list, pick versions, save as playlist',
  },
  {
    icon: 'pulse',
    vi: 'Chuẩn hoá âm lượng',
    en: 'Volume normalisation',
    dvi: 'ReplayGain/loudness từ nguồn, chống vỡ tiếng',
    den: 'Source ReplayGain/loudness with clipping prevention',
  },
  {
    icon: 'radio-outline',
    vi: 'Scrobble Last.fm & ListenBrainz',
    en: 'Last.fm & ListenBrainz',
    dvi: 'Lưu lịch sử nghe lên tài khoản của bạn',
    den: 'Scrobble your listening history',
  },
  {
    icon: 'folder-open-outline',
    vi: 'Nghe tệp từ ứng dụng Tệp',
    en: 'Play files from Files',
    dvi: 'MP3, M4A, FLAC, WAV… offline',
    den: 'MP3, M4A, FLAC, WAV… offline',
  },
  {
    icon: 'shield-checkmark-outline',
    vi: 'Sao lưu & danh sách chặn',
    en: 'Backup & blacklist',
    dvi: 'Xuất/nhập thư viện, chặn bài hoặc nghệ sĩ',
    den: 'Export/import library, block songs or artists',
  },
];

export const WelcomeModal: React.FC = () => {
  const { prefs, prefsReady } = useHolySic();
  const show = prefsReady && !prefs.onboarded;
  useModalLayer('welcome', show);
  const close = React.useRef<() => void>(() => {});
  return show ? (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={() => close.current()}>
      <Setup key={prefs.setupProgress} close={close} />
      <SheetSlot layer="welcome" />
    </Modal>
  ) : null;
};

function Setup({close}: {close: React.MutableRefObject<() => void>}) {
  const { rawPrefs: prefs, saveAppearance, darkPalette: palette } = useHolySic();
  const insets = useSafeAreaInsets();
  const {index} = readProgress(prefs.setupProgress);
  const step = steps[index];
  const [draft, setDraft] = useState<Partial<HolySicPreferences>>({});
  const p = {...prefs,...draft};
  const vi = p.language === 'vi';
  const t = (a:string,b:string) => vi ? a : b;
  const saving = React.useRef(false);
  const [look, setLook] = useState(() => beginLook(prefs));
  const [conflict, setConflict] = useState<LookConflict>();
  const [error, setError] = useState<Parameters<typeof advance>[1]>();
  const retry = React.useRef<View>(null);
  const heading = React.useRef<Text>(null);
  React.useEffect(() => {
    if (step !== 'look') return;
    const frame = requestAnimationFrame(() => {
      if (Platform.OS === 'web') heading.current?.focus();
      else {
        const tag = findNodeHandle(heading.current);
        if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [step]);
  const scroll = React.useRef<ScrollView>(null);
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width < 360;
  // Keep at least a 420pt reading area below the progress bar and above both actions.
  const inlineFooter = height - insets.top - insets.bottom < (step === 'look' ? 600 : 420) || fontScale > 1.35;
  React.useEffect(() => {
    if (!error) return;
    const frame = requestAnimationFrame(() => {
      if (inlineFooter) scroll.current?.scrollToEnd({ animated: false });
      if (Platform.OS === 'web') retry.current?.focus();
      else {
        const tag = findNodeHandle(retry.current);
        if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [error, inlineFooter, conflict]);
  const [busy,setBusy] = useState(false);
  const patch = (v:Partial<HolySicPreferences>) => { setError(undefined); setDraft(prev=>({...prev,...v})); };
  const go = async (action:Parameters<typeof advance>[1]) => {
    if(saving.current)return;
    saving.current=true;
    setBusy(true);
    setError(undefined);
    setConflict(undefined);
    const changes = action==='skip'||action==='back'||(action==='later'&&index===0) ? {} : {...draft};
    if(changes.profileName!==undefined)changes.profileName=changes.profileName.trim();
    const trial = step === 'look' ? {
      draft: action === 'back' || action === 'skip' ? beginLook(prefs) : look,
      onConflict: setConflict,
    } : undefined;
    const ok = await saveAppearance({...changes,...advance(prefs.setupProgress,action)}, trial);
    if(!ok){
      saving.current=false;
      setBusy(false);
      setError(action);
    }
  };
  const back = () => go(index ? 'back':'later');
  React.useLayoutEffect(() => { close.current = back; });
  const titles = [
    t('Bạn muốn được gọi là gì?', 'What should we call you?'),
    p.profileName ? t('Chào '+p.profileName+'!', 'Hi '+p.profileName+'!') : t('Cách bạn nghe nhạc','Listening basics'),
    t('Nguồn nhạc và lời bài hát','Sources and lyrics'),
    t('Bạn thích HolySic\ntrông thế nào?', 'How should\nHolySic look?'),
    t('Khám phá HolySic','Explore HolySic'),
  ];
  const toggle = (key:'normalizeVolume'|'videoWifiOnly'|'autoPlaySimilar'|'autoBackup'|'rememberSources'|'allowPreviewFallback'|'lyricsKeepOffline', label:string, detail:string, locked=false) => (
    <View style={styles.feature}>
      <View style={{flex:1}}>
        <Text style={styles.featureTitle}>{label}</Text>
        <Text style={styles.featureDesc}>{detail}</Text>
      </View>
      <Switch accessibilityLabel={label} disabled={locked} value={!locked&&p[key]}
        trackColor={{true:palette.accent,false:'#55555F'}} onValueChange={v=>patch({[key]:v})}/>
    </View>
  );
  const choices = <K extends 'language'|'startTab',>(key:K, title:string, options:[HolySicPreferences[K],string][]) => (
    <View>
      <Text style={styles.label}>{title}</Text>
      <View style={styles.row}>
        {options.map(([value,label])=>{
          const selected=p[key]===value;
          return <Tap key={value} accessibilityRole="button" accessibilityState={{selected}}
            onPress={()=>patch({[key]:value})} style={[styles.choice,selected&&{backgroundColor:palette.accent}]}>
            <Text style={[styles.choiceText,selected&&{color:palette.onAccent}]}>{label}</Text>
          </Tap>;
        })}
      </View>
    </View>
  );
  const quick=step==='listening';
  const primary=quick||step==='tour'?t('Bắt đầu nghe','Start listening'):t('Tiếp tục','Continue');
  const saveText = busy ? t('Đang lưu…','Saving…') : error ? t('Thử lại','Retry') : primary;
  const describe = (v: string | boolean) => {
    if (typeof v === 'boolean') return v ? t('Bật','On') : t('Tắt','Off');
    if (!v) return t('mặc định', 'default');
    const labels: Record<string, string> = {
      light:'Sáng',dark:'Tối',auto:'Hệ thống',theme:'Chủ đề',art:'Theo bìa',blend:'Hoà trộn',
      dynamic:'Theo bìa',off:'Tắt',high:'Mạnh',medium:'Vừa',low:'Nhẹ',custom:'Tùy chỉnh',
    };
    return vi && Object.prototype.hasOwnProperty.call(labels, v) ? labels[v] : v;
  };
  const footer = (
    <View style={[!inlineFooter && styles.footer, {paddingBottom:insets.bottom+10}]}>
      {conflict ? <>
        <Text accessibilityRole="alert" style={styles.lead}>
          {t('Cài đặt này vừa thay đổi.','This setting changed while you were editing.')}
        </Text>
        <View style={styles.row}>
          {[false,true].map(mine => <Tap accessibilityRole="button" key={String(mine)}
            ref={!mine ? retry : undefined} style={styles.choice} onPress={() => {
              setLook(resolveConflict(look, conflict, mine));
              setConflict(undefined);
            }}>
            <Text style={styles.choiceText}>{(mine ? t('Dùng bản thử: ','Use preview: ') : t('Giữ bản mới: ','Keep latest: ')) +
              describe(mine ? conflict.proposed : conflict.current)}</Text>
          </Tap>)}
        </View>
      </> : <>
        {error && <Text accessibilityRole="alert" style={[styles.choiceText,{paddingBottom:8}]}>
          {t('Chưa lưu được. Lựa chọn của bạn vẫn còn.', 'Couldn’t save. Your changes are still here.')}</Text>}
        <Tap accessibilityRole="button" accessibilityLabel={saveText} ref={retry} disabled={busy}
          onPress={()=>go(error ?? (quick?'finish':'next'))} style={[styles.next,{backgroundColor:palette.accent}]}>
          <Text accessibilityLiveRegion="polite" style={{color:palette.onAccent,fontWeight:'800'}}>{saveText}</Text>
          <Ionicons name="arrow-forward" size={17} color={palette.onAccent}/>
        </Tap>
      </>}
      {quick&&<Tap accessibilityRole="button" style={styles.link} disabled={busy} onPress={()=>go('next')}>
        <Text style={[styles.choiceText,{color:palette.accent}]}>{t('Thiết lập chi tiết','Detailed setup')}</Text>
      </Tap>}
      {step!=='name'&&step!=='tour'&&<Tap accessibilityRole="button" style={styles.link} disabled={busy} onPress={()=>go('skip')}>
        <Text style={styles.lead}>{t('Bỏ qua bước này','Skip this step')}</Text>
      </Tap>}
    </View>
  );
  return (
      <LinearGradient colors={[step === 'look' ? '#16151C' : palette.gradient[0],'#100F16','#09090D']} style={[styles.root,{paddingTop:insets.top+8}]}>
        <KeyboardAvoidingView style={styles.root} behavior={Platform.OS==='ios'?'padding':undefined}>
          <View pointerEvents={busy?'none':'auto'} style={styles.root}>
            <View style={styles.bar}>
              {index ? <Tap accessibilityRole="button" accessibilityLabel={t('Quay lại','Back')} onPress={back} disabled={busy} style={styles.arrow}>
                <Ionicons name="chevron-back" size={22} color="#FFF"/>
              </Tap> : <HolySicMarkIcon size={34} color={palette.accent} filled/>}
              <Text style={styles.kicker}>{compact ? '' : 'HolySic   ·   '}{index+1} / {steps.length}</Text>
              <Tap accessibilityRole="button" onPress={()=>go('later')} disabled={busy} style={[styles.link,{maxWidth:'45%'}]}>
                <Text style={styles.choiceText}>{index?t('Lưu và thoát','Save and exit'):t('Bỏ qua','Skip')}</Text>
              </Tap>
            </View>
            <ScrollView ref={scroll} keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.body,{paddingHorizontal:compact ? 16 : 20},step==='look' && { gap:10,paddingTop:10 }]}>
              <Text ref={heading} {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
                accessibilityRole="header" accessibilityLiveRegion="polite"
                style={[styles.h1, {fontFamily:resolveFontFamily(p.fontStyle)}, step === 'look' && {
                  fontFamily: DISPLAY_SERIF, fontWeight: '500', fontSize:compact ? 28 : 31,
                  letterSpacing: -0.35, ...(Platform.OS === 'web' ? { outlineWidth:0 } : {}),
                }]}>{titles[index]}</Text>
              {step==='name'&&<>
                <Text style={styles.lead}>{t('Tên hoặc biệt danh sẽ xuất hiện trong lời chào. Bạn có thể để trống.','Your name or nickname appears in greetings. Leave it blank if you prefer.')}</Text>
                <TextInput style={[styles.input,{borderColor:palette.accent}]} maxLength={24}
                  accessibilityLabel={t('Tên của bạn','Your name')} placeholder={t('Tên của bạn','Your name')} placeholderTextColor="#AAAAAD"
                  autoCorrect={false} autoCapitalize="words" returnKeyType="next" value={p.profileName}
                  onChangeText={profileName=>patch({profileName})} onSubmitEditing={()=>go('next')}/>
                {choices('language','Ngôn ngữ · Language',[['vi','Tiếng Việt'],['en','English']])}
                <Text style={styles.lead}>{t('Tiếp theo, chọn cách phát nhạc và sao lưu. Bạn có thể thiết lập thêm hoặc bắt đầu nghe ngay sau đó.','Next, choose playback and backup settings. Then start listening or fine-tune the rest.')}</Text>
              </>}
              {quick&&<>
                <Text style={styles.lead}>{t('Thiết lập nhanh · Có thể đổi bất cứ lúc nào trong Cài đặt.','Quick setup · Change these anytime in Settings.')}</Text>
                {toggle('autoPlaySimilar',t('Phát tiếp bài tương tự','Play similar songs'),t('Khi hàng chờ kết thúc và có mạng.','When the queue ends and you’re online.'))}
                {toggle('normalizeVolume',t('Cân bằng âm lượng','Normalise volume'),p.bitPerfect?t('Đang dùng Bit-perfect.','Bit-perfect is on.'):t('Giảm chênh lệch giữa các bài có dữ liệu âm lượng.','Even out tracks with loudness data.'),p.bitPerfect)}
                {toggle('videoWifiOnly',t('Chỉ xem MV qua Wi-Fi','Wi-Fi only for videos'),t('Nhạc vẫn phát qua mạng di động.','Audio can still use mobile data.'))}
                {Platform.OS==='ios'&&toggle('autoBackup',t('Sao lưu thư viện','Library backup'),t('Mỗi ngày trên máy, trong Tệp › HolySic › Backups.','Daily on this device in Files › HolySic › Backups.'))}
              </>}
              {step==='sources'&&<>
                {toggle('rememberSources',t('Nhớ nguồn đã phát','Remember working sources'),t('Ưu tiên nguồn đã phát được bài này.','Try the last working source first.'))}
                {toggle('allowPreviewFallback',t('Nghe thử 30 giây','30-second previews'),p.enabledModules.itunes?t('Chỉ khi không tìm được bản đầy đủ.','Only when no full track plays.'):t('Nguồn Apple đang tắt.','Apple source is off.'),!p.enabledModules.itunes)}
                {toggle('lyricsKeepOffline',t('Giữ lời ngoại tuyến','Keep lyrics offline'),t('Cho bài đã tải và tệp trên máy.','For downloads and local files.'))}
                {choices('startTab',t('Mở lần sau tại','On next launch'),[['home',t('Trang chủ','Home')],['search',t('Tìm kiếm','Search')],['library',t('Thư viện','Library')]])}
              </>}
              {step === 'look' && <SetupLookStep draft={look} scroll={scroll} disabled={busy}
                change={value => { setLook(value); setConflict(undefined); setError(undefined); }} />}
              {step==='tour'&&(
            <View style={{ gap: 10, marginTop: 8 }}>
              <MiuWelcomeSetup vi={vi} disabled={busy}/>
              {FEATURES.map((f) => (
                <View key={f.icon} style={styles.feature}>
                  <View style={[styles.featureIcon, { backgroundColor: palette.accent + '22' }]}>
                    <Ionicons name={f.icon as any} size={18} color={palette.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.featureTitle}>{vi ? f.vi : f.en}</Text>
                    <Text style={styles.featureDesc}>{vi ? f.dvi : f.den}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
              {inlineFooter && footer}
            </ScrollView>
            {!inlineFooter && footer}
          </View>
        </KeyboardAvoidingView>
      </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root:{flex:1},
  body:{paddingHorizontal:22,paddingTop:18,paddingBottom:30,gap:12},
  bar:{flexDirection:'row',alignItems:'center',paddingHorizontal:20,gap:10},
  arrow:{minWidth:44,minHeight:44,justifyContent:'center'},
  kicker:{color:'#DED9E6',fontWeight:'700',flex:1},
  link:{minHeight:44,justifyContent:'center',alignItems:'center'},
  input:{color:'#FFF',fontSize:22,borderBottomWidth:2,paddingVertical:14,marginVertical:10},
  h1:{color:'#FFF',fontSize:32,fontWeight:'800'},
  lead:{color:'#CDC9D3',fontSize:15,lineHeight:22},
  label:{color:'#FFF',fontSize:16,fontWeight:'700',marginVertical:10},
  row:{flexDirection:'row',flexWrap:'wrap',gap:6},
  choice:{flexGrow:1,paddingHorizontal:10,minHeight:46,justifyContent:'center',alignItems:'center',backgroundColor:'#FFFFFF18',borderRadius:15},
  choiceText:{color:'#FFF',fontWeight:'700',textAlign:'center'},
  footer:{paddingHorizontal:22,paddingTop:10},
  next:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10,borderRadius:26,minHeight:52},
  feature: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    padding: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  featureDesc: { color: HOLYSIC_COLORS.textSecondary, fontSize: 12.5, marginTop: 2 },
});
