import {confirmAsk} from '../library/confirmAsk';
import {InlineOfflineStatus} from '../ui/InlineOfflineStatus';
import {BrowseField} from '../ui/BrowseField';
import {folio} from '../../theme/listeningFolio';
import {useDockClearance} from '../ui/BrowseFrame';
import { restorePlace, savePlace, useSettingsKeys, type SettingsPlace } from '../settings/settingFocus';
import { withAlpha } from '../../theme/colorMath';
import {aiAvailableNow,onAiOffline,useAiOnline} from '../../services/net/aiAvailability';
import {SpaceEntry} from '../settings/Spaces';
import {HandednessEntry} from '../settings/Handedness';
import {CueCard} from '../settings/CueCard';
import {StyleStudio} from '../player/StyleStudio';
import {SheetModal as LookSheet} from '../ui/SheetModal';
import type {AiSettingsDoor} from '../../services/ai-dj/readiness';
// HolySic Tab (Settings, Player Customizer, Source Modules, iOS Install Guide & Complete Open-Source Credits)
// Preserves full attribution to realidkroo/Mochy-Music and all upstream open-source contributors.

import { skinPreview } from '../../constants/appIcons';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Linking,
  PanResponder,
  Platform,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  UPSTREAM_DISCORD_URL,
  UPSTREAM_ORIGIN_URL,
  UPSTREAM_CREDITS,
} from '../../constants/credits';
import { t } from '../../constants/i18n';
import {
  AppFontStyle,
  JioSaavnQuality,
  PLAYER_STYLE_META,
  PlayerStyle,
} from '../../constants/preferences';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { RawPrefsScope, useHolySic } from '../../context/HolySicContext';
import { StreamFileCache } from '../../services/audio/streamFileCache';
import { SourceMemory } from '../../services/providers/sourceMemory';
import { MergedSettings } from '../merge/MergedSettings';
import { EffectsSettings } from '../settings/EffectsSettings';
import { ProfileHeader } from '../settings/ListenerProfile';
import { LyricsIconSettings } from '../settings/LyricsIconSettings';
import { VideoSettings } from '../settings/VideoSettings';
import { settingChoices } from '../settings/SettingChoices';
import { MinimalSettings } from '../settings/MinimalSettings';
import { CleanLookSettings } from '../settings/CleanLookSettings';
import { LockLyricsCard, StandbyCard, TrackBannerCard } from '../settings/SystemSettings';
import { StorageSettings } from '../settings/StorageSettings';
import { PerformanceSettings } from '../settings/PerformanceSettings';
import { aiDjEntryTicket, withAiDjEntry, useAiDjEntries } from '../../services/ai-dj/entryVisibility';
import { AiPrivacySettings } from '../settings/AiPrivacySettings';
import { T as UI, themedSheet } from '../../theme/ui';
import { TabBus, useTabScrollToTop } from '../../services/ui/tabBus';
import { Tap } from '../ui/Tap';
import { ScrollEdgeBar } from '../ui/ScrollEdgeBar';
import {
  PageHeader,
  SettingsHome,
  type SettingsPanel,
  SettingsPageId,
  SettingsSearchResults,
  pageTitle,
} from '../settings/SettingsHome';
import { TabBarSettings, ThemePacks, TypeSettings } from '../settings/LookPacks';
import { perfCount } from '../../services/perfProbe';

let lastSettingsPage: SettingsPageId | null = null;
// One-time route request; not a saved preference or a grant. A mounted Settings tab and a
// lazily-created one should land at the same destination without dropping the DJ's draft.
let requestedAiDoor:AiSettingsDoor|null=null;
type AiReturn={source:'chat'|'composer'|'workbench';open:()=>void};
let requestedAiReturn:(AiReturn & {ticket:number})|undefined;
type StudioEntry = 'style' | 'ending' | 'vocalTail' | 'coverEnd';
const settingsLinks=new Set<(page:SettingsPageId,door:AiSettingsDoor|null)=>void>();

/**
 * Open Settings on a specific page.
 *
 * `setActiveTab('settings')` alone was not enough: Settings restores the page you were last on, so a
 * person told "enable AI DJ in settings" landed somewhere unrelated and had to hunt for it. Deep
 * links into one feature are the difference between an error message and a fix.
 */
export function openSettingsPage(id: SettingsPageId,door?:AiSettingsDoor,backTo?:AiReturn): void {
  if(id==='ai'&&!aiAvailableNow())return;
  lastSettingsPage=id;requestedAiDoor=id==='ai'?door??null:null;requestedAiReturn=id==='ai'&&backTo?{...backTo,ticket:aiDjEntryTicket()}:undefined;
  for(const update of settingsLinks)update(id,requestedAiDoor);
}

/** Settings shows (and changes) your saved settings — not what the automatic performance saver
 *  has turned down for the moment */
export const SettingsScreen: React.FC = () => (
  <RawPrefsScope>
    <SettingsScreenInner />
  </RawPrefsScope>
);

const SettingsScreenInner: React.FC = () => {
  perfCount('render:Settings');
  const {width, height, fontScale} = useWindowDimensions();
  const short = height < 640;
  const clearance=useDockClearance();
  const shortKicker = width < 360 || fontScale > 1.25;
  const {
    prefs,
    activeTab,isOnline,
    updatePrefs,
    palette,
    monochromeServers,
    addMonochromeServer,
    removeMonochromeServer,
    verifyAllServers,
    haptic,
    ambient,
  } = useHolySic();
  const scrollRef = useTabScrollToTop('settings');
  const settingsKeys = useSettingsKeys();
  const scrollY = useRef(new Animated.Value(0)).current;

  const [studio, setStudio] = useState<StudioEntry | null>(null);
  const studioEntry = useRef<SettingsPlace | undefined>(undefined);
  const [newServerUrl, setNewServerUrl] = useState('');
  const serverBusy = useRef(false);
  const [addingServer, setAddingServer] = useState(false);
  const [serverError, setServerError] = useState('');
  const [invDraft, setInvDraft] = useState<string | null>(null);
  const [newServerKind, setNewServerKind] = useState<'streamer' | 'relay'>('relay');
  const [verifying, setVerifying] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [memoryCount, setMemoryCount] = useState(() => SourceMemory.stats().tracks);

  const vi = prefs.language === 'vi';
  const submitServer = async () => {
    if (serverBusy.current || !newServerUrl.trim()) return;
    const url = newServerUrl.trim();
    if (!/^https?:\/\/[^/\s?#]+(?:[/?#]\S*)?$/.test(url)) {
      setServerError(vi ? 'Nhập địa chỉ đầy đủ bắt đầu bằng http:// hoặc https://.' : 'Enter a full address starting with http:// or https://.');
      return;
    }
    serverBusy.current = true;
    setAddingServer(true);
    setServerError('');
    try {
      // The service keeps unreachable servers in the list with their last status.
      if (await addMonochromeServer(url, newServerKind)) setNewServerUrl('');
      else setServerError(vi ? 'Đã thêm nhưng chưa kết nối được. Kiểm tra địa chỉ và thử lại.' : 'Added, but unreachable. Check the address and try again.');
    } catch {
      setServerError(vi ? 'Không kiểm tra được máy chủ. Thử lại.' : 'Could not check the server. Try again.');
    } finally {
      serverBusy.current = false;
      setAddingServer(false);
    }
  };
  const showOffline = !isOnline&&prefs.offlinePill!==false;
  const offlineHeader=showOffline?<InlineOfflineStatus testID="settings-network-header" vi={vi}
    compact={width<500||fontScale>1.2}/>:undefined;
  const setupLabel = prefs.setupProgress ? (vi ? 'Tiếp tục thiết lập' : 'Resume setup')
    : (vi ? 'Thiết lập ban đầu' : 'Initial setup');
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  // Settings is a short list of doors; each opens its own page (like iOS Settings) instead of
  // one endless scroll. Every option still exists — just one tap deeper, grouped by purpose.
  // kept outside the component too: changing light / dark or the title font re-mounts the UI, and
  // you should stay on the page you were changing it from
  const online=useAiOnline();
  const [selectedPage,setPageState]=useState<SettingsPageId|null>(()=>lastSettingsPage);
  const page=!online && selectedPage==='ai'?null:selectedPage;
  useEffect(()=>{
    const leave=()=>{
      if(lastSettingsPage==='ai'){lastSettingsPage=null;requestedAiDoor=null;requestedAiReturn=undefined;}
      setPageState(id=>id==='ai'?null:id);
    };
    if(!aiAvailableNow())leave();
    return onAiOffline(leave);
  },[]);
  const [doorRequest,setDoorRequest]=useState(()=>({door:requestedAiDoor,seq:0}));

  const setPage = (id: SettingsPageId | null) => {
    requestedAiDoor=null;requestedAiReturn=undefined;setDoorRequest(prev=>({door:null,seq:prev.seq+1}));
    lastSettingsPage = id;
    setPageState(id);
  };
  // search the settings (iOS Settings style); kept when you open a result and come back
  const [query, setQuery] = useState('');
  const [searchFocused,setSearchFocused]=useState(false);
  const searchField = useRef<TextInput>(null);
  const [panel, setPanel] = useState<SettingsPanel>('app');
  const home = useRef<SettingsPlace | undefined>(undefined);
  // Cross-links reach the same settings panel as its directory entry. A
  // one-level return belongs to this specific destination, not another
  // settings link opened later from outside.
  const parent = useRef<{
    page: SettingsPageId; child: SettingsPageId; place: SettingsPlace; scope: SettingsPanel;
  } | undefined>(undefined);
  const [videoOpen,setVideoOpen] = useState({fit:false,save:false});
  const returning = useRef<SettingsPlace | undefined>(undefined);
  useEffect(()=>{
    const handle=(id:SettingsPageId,door:AiSettingsDoor|null)=>{
      parent.current=undefined;home.current=undefined;returning.current=undefined;
      setPanel('app');setVideoOpen({fit:false,save:false});
      setPageState(id);setDoorRequest(prev=>({door,seq:prev.seq+1}));
    };
    settingsLinks.add(handle);
    return ()=>{settingsLinks.delete(handle);};
  },[]);
  React.useLayoutEffect(() => {
    const place = returning.current;
    returning.current = undefined;
    if (page === 'ai') return;
    const keyboard = (parent.current?.place ?? home.current)?.keyboard;
    if (!place && !keyboard) return;
    const frame = requestAnimationFrame(() => {
      if (place) restorePlace(scrollRef.current, place);
      else if (Platform.OS === 'web' && document.activeElement === document.body) {
        document.querySelector<HTMLElement>('[data-testid="settings-back"]')?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [page, scrollRef]);
  const searching = page === null && query.trim().length > 0;
  const enter = useRef(new Animated.Value(1)).current;
  const openStudio = (section: StudioEntry, row: string) => {
    studioEntry.current = savePlace(scrollRef.current, scrollY, row);
    searchField.current?.blur();
    setStudio(section);
  };
  const closeStudio = () => {
    const place = studioEntry.current;
    studioEntry.current = undefined;
    setStudio(null);
    if (place) requestAnimationFrame(() => restorePlace(scrollRef.current, place));
  };
  const openPage = (id: SettingsPageId | null, scope: SettingsPanel = 'app', via?:string | true) => {
    if(id==='ai'&&!aiAvailableNow())return;
    haptic('selection');
    if (id === 'player' && (scope === 'ending' || scope === 'vocalTail' || scope === 'coverEnd')) {
      return openStudio(scope, 'setting-row-player');
    }
    setPanel(scope);
    if (!page && id) {
      home.current = savePlace(scrollRef.current, scrollY, 'setting-row-' + id);
      searchField.current?.blur();
    }
    parent.current = typeof via==='string' && page && id
      ? {page,child:id,scope:panel,place:savePlace(scrollRef.current,scrollY,via)} : undefined;
    if (id==='video' && via!==true) setVideoOpen({fit:scope==='fit',save:scope==='save'});
    if (!id) {
      returning.current = home.current;
      home.current = undefined;
      parent.current = undefined;
    }
    setPage(id);
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
    if (ambient.reduceMotion || ambient.lowPower || prefs.motionFx === 'off') { enter.stopAnimation(); enter.setValue(1); return; }
    enter.setValue(0);
    Animated.timing(enter, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };
  const djEntries = useAiDjEntries();
  // A return belongs only to this visit. Switching tabs manually must not make
  // Back in ordinary Settings open an old conversation or mix.
  useEffect(()=>{if(!djEntries||activeTab!=='settings') requestedAiReturn=undefined;},[djEntries,activeTab]);
  const origin = page==='ai' && djEntries ? requestedAiReturn : undefined;
  const returnLabel = origin?.source==='chat' ? (vi?'Quay lại hội thoại':'Return to chat')
    : origin?.source==='composer' ? (vi?'Quay lại trình tạo mix':'Return to mix composer')
    : (vi?'Quay lại bản mix':'Return to mix workspace');
  const back = () => {
    if (parent.current && page===parent.current.child) {
      const previous = parent.current;
      parent.current = undefined;
      returning.current = previous.place;
      openPage(previous.page,previous.scope,true);
      return;
    }
    if (!origin) {openPage(null);return;}
    if(requestedAiReturn!==origin)return;
    requestedAiReturn=undefined;requestedAiDoor=null;
    setDoorRequest(p=>({door:null,seq:p.seq+1}));
    void withAiDjEntry(origin.open,origin.ticket);
  };
  // re-tapping the HolySic tab on a settings page goes back to the front page (UIKit pops to root)
  const backFn = useRef(back);
  backFn.current = () => parent.current?.child===page ? openPage(null) : back();
  const onPage = useRef(false);
  onPage.current = page !== null;
  useEffect(
    () =>
      TabBus.subscribe((t) => {
        if (t === 'settings' && onPage.current) backFn.current();
      }),
    []
  );
  // swipe from the left edge to go back (iOS navigation gesture)
  const backRef = useRef(back);
  backRef.current = back;
  const pageRef = useRef(page);
  pageRef.current = page;
  const edgePan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) =>
        // x0 is still zero before grant. Do not steal a slider drag, text
        // selection, or horizontal scroll that started inside the page.
        pageRef.current !== null && g.numberActiveTouches===1 && g.moveX-g.dx < 28 &&
        g.dx > 12 && g.dx > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_e, g) => {
        if (g.dx > Math.abs(g.dy) * 1.5 && (g.dx > 70 || (g.dx > 32 && g.vx > 0.6))) backRef.current();
      },
    })
  ).current;

  // Apple previews are governed by the "Allow 30-second previews" switch alone, so the list only
  // shows the full-length sources (one control per behaviour).
  const visibleModules = prefs.moduleOrder.filter((m) => m !== 'itunes');
  const moveModuleUp = (idx: number) => {
    if (idx <= 0) return;
    haptic('selection');
    const vis = [...visibleModules];
    [vis[idx - 1], vis[idx]] = [vis[idx], vis[idx - 1]];
    const rest = prefs.moduleOrder.filter((m) => m === 'itunes');
    updatePrefs({ moduleOrder: [...vis, ...rest] });
  };

  const lightLink = <Tap testID="settings-light-link" accessibilityRole="button"
    feedback="opacity" onPress={() => openPage('backdrop', 'player','settings-light-link')} style={[styles.switchRow, { borderBottomWidth: 0 }]}>
    <Ionicons name="color-filter-outline" color={palette.accent} size={20} />
    <View style={{ flex: 1, marginHorizontal: 10 }}>
      <Text style={styles.rowTitle}>{vi ? 'Nền trình phát & hiệu ứng bìa' : 'Player background & cover effects'}</Text>
      <Text style={styles.rowDesc}>{vi ? 'Ánh sáng và phản chiếu' : 'Light, reflection and full-screen artwork'}</Text>
    </View>
    <Ionicons name="chevron-forward" size={17} color={UI.text2} />
  </Tap>;
  return (
    <View style={{ flex: 1 }} {...edgePan.panHandlers}>
      {page&&<View style={{paddingHorizontal:16,paddingVertical:5,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:UI.fg(.12)}}>
            {origin ? <View style={styles.djReturnRow}>
              <Tap testID="dj-settings-return" accessibilityRole="button" accessibilityLabel={returnLabel}
                feedback="opacity" style={styles.djReturn} onPress={back}>
                <Ionicons name="chevron-back" size={22} color={palette.accent}/>
                <Text style={{color:palette.accent,fontWeight:'600',fontSize:16,flexShrink:1}}>{returnLabel}</Text>
              </Tap>
              {offlineHeader}
            </View> : <PageHeader
              title={pageTitle(page, vi)}
              back={parent.current?.child===page ? pageTitle(parent.current.page, vi) : vi ? 'Cài đặt' : 'Settings'}
              onBack={back}
              nested={parent.current?.child===page}
              accent={palette.accent}
              fontFamily={fontFamily}
              trailing={offlineHeader}
            />}
      </View>}
      {page==='ai' ? <AiPrivacySettings routeRequest={doorRequest} scrollRef={scrollRef}/> : <Animated.ScrollView
        ref={scrollRef as any}
        testID="settings-scroll"
        {...settingsKeys}
        style={styles.container}
        contentContainerStyle={[styles.content, short && {paddingTop: 6},clearance!=null&&{paddingBottom:clearance}]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
      >
        <Animated.View
          testID={page ? 'settings-page-' + page : searching ? 'settings-search' : 'settings-index'}
          style={{
            opacity: enter,
            transform: [
              {
                translateX: enter.interpolate({
                  inputRange: [0, 1],
                  outputRange: [page === null ? -18 : 28, 0],
                }),
              },
            ],
          }}
        >
          {page === null && !searching && (
            // Halo Noir head: a gold kicker with your name, then the serif title
            <View style={styles.homeHead}>
              <ProfileHeader vi={vi} name={prefs.profileName}>
                <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
                  <View style={{flex:1,minWidth:0}}>
                    {!!prefs.profileName?.trim() && <Text numberOfLines={1} style={styles.homeKick}>{prefs.profileName.trim()}</Text>}
                    <Text accessibilityRole="header" style={[styles.homeTitle,{fontSize:short?25:29}]}>
                      {vi?'Cài đặt':'Settings'}
                    </Text>
                  </View>
                  <Tap accessibilityRole="button" accessibilityLabel={setupLabel} onPress={()=>updatePrefs({onboarded:false})}
                    style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:5}}>
                    <Ionicons name="options-outline" size={18} color={palette.accent}/>
                    {!shortKicker&&<Text style={{color:palette.accent,fontSize:14,fontWeight:'600'}}>
                      {prefs.setupProgress?(vi?'Tiếp tục':'Resume'):(vi?'Thiết lập':'Setup')}
                    </Text>}
                  </Tap>
                </View>
              </ProfileHeader>
            </View>
          )}
          {page === null && (
            <BrowseField focused={searchFocused} accent={palette.accent} style={styles.searchBox}>
              <TextInput
                ref={searchField}
                value={query}
                onKeyPress={e => {
                  if (e.nativeEvent.key === 'Escape' && query) setQuery('');
                }}
                onChangeText={setQuery}
                placeholder={vi ? 'Tìm cài đặt' : 'Search settings'}
                placeholderTextColor={UI.text2}
                style={[styles.searchInput,folio.searchText]}
                onFocus={()=>setSearchFocused(true)}
                onBlur={()=>setSearchFocused(false)}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                clearButtonMode="never"
                accessibilityLabel={vi ? 'Tìm cài đặt' : 'Search settings'}
              />
              {showOffline&&<InlineOfflineStatus testID="settings-network-search" vi={vi} compact/>}
              {query.length > 0 && (
                <Tap
                  onPress={() => { setQuery(''); searchField.current?.focus(); }}
                  accessibilityRole="button"
                  style={styles.clearSearch}
                  accessibilityLabel={vi ? 'Xoá' : 'Clear'}
                >
                  <Ionicons name="close-circle" size={19} color={UI.text2} />
                </Tap>
              )}
            </BrowseField>
          )}
          {searching&&<SettingsSearchResults query={query} vi={vi} open={openPage}/>}

          {page === null && !searching && (
            <SettingsHome vi={vi} fontFamily={fontFamily} open={openPage} />
          )}
          {page === 'player' && (
            <>
              <View style={[styles.cardGroup, { paddingVertical: 4 }]}>
                <Tap testID="settings-style" accessibilityRole="button" feedback="opacity" style={styles.switchRow}
                  onPress={() => openStudio('style', 'settings-style')}>
                  <Ionicons name="albums-outline" color={palette.accent} size={20}/>
                  <View style={{ flex: 1, marginHorizontal: 10 }}>
                    <Text style={styles.rowTitle}>{vi ? 'Kiểu trình phát' : 'Player style'}</Text>
                    <Text style={styles.rowDesc}>{PLAYER_STYLE_META.find(m => m.id === prefs.playerStyle)?.[vi ? 'titleVi' : 'titleEn']}
                      {vi ? ' · Tùy chỉnh và mẫu' : ' · Customize & presets'}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={UI.text2} />
                </Tap>
                <Tap testID="settings-ending" accessibilityRole="button" feedback="opacity" style={styles.switchRow}
                  onPress={() => openStudio('ending', 'settings-ending')}>
                  <Ionicons name="film-outline" color={palette.accent} size={20} />
                  <View style={{ flex: 1, marginHorizontal: 10 }}>
                    <Text style={styles.rowTitle}>{vi ? 'Chuyển cảnh cuối bài' : 'Song endings'}</Text>
                    <Text style={styles.rowDesc}>{vi ? 'Hết lời, hết bài · Toàn ứng dụng' : 'Vocals & track · Everywhere'}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={UI.text2} />
                </Tap>
                {lightLink}
              </View>
              <MinimalSettings fontFamily={fontFamily} />
              <StandbyCard fontFamily={fontFamily} />
            </>
          )}
          {page === 'look' && (
            <>
              <SpaceEntry />
              <ThemePacks onLyrics={()=>setPage('lyrics')} />
              <TypeSettings />
              {/* Customize HolySic Appearance */}
              <Text style={styles.sectionTitle}>{t(prefs.language, 'customizeLook')}</Text>
              <View style={styles.cardGroup}>
                <View style={styles.themeBlock}>
                  <Text style={styles.rowTitle}>{vi ? 'Giao diện' : 'Appearance'}</Text>
                  <Text style={styles.rowDesc}>
                    {vi
                      ? 'Tự động: sáng ban ngày, tối ban đêm — theo cài đặt của iPhone'
                      : 'Auto follows your iPhone: light by day, dark at night'}
                  </Text>
                  <View style={styles.themeRow}>
                    {(
                      [
                        { id: 'light', icon: 'sunny', vi: 'Sáng', en: 'Light' },
                        { id: 'dark', icon: 'moon', vi: 'Tối', en: 'Dark' },
                        { id: 'auto', icon: 'contrast', vi: 'Tự động', en: 'Auto' },
                      ] as const
                    ).map((o) => {
                      const on = (prefs.themeMode || 'dark') === o.id;
                      return (
                        <Tap
                          key={o.id}
                          onPress={() => updatePrefs({ themeMode: o.id })}
                          style={[
                            styles.themeChip,
                            on && {
                              borderColor: palette.accent,
                              backgroundColor: palette.accent + '22',
                            },
                          ]}
                          accessibilityLabel={
                            (vi ? 'Giao diện ' : 'Appearance ') + (vi ? o.vi : o.en)
                          }
                          accessibilityState={{ selected: on }}
                        >
                          <View
                            style={[
                              styles.themePreview,
                              o.id === 'light'
                                ? { backgroundColor: '#F6F5FA' }
                                : o.id === 'dark'
                                  ? { backgroundColor: '#0A0A0E' }
                                  : { backgroundColor: '#0A0A0E', overflow: 'hidden' },
                            ]}
                          >
                            {o.id === 'auto' && <View style={styles.themeHalf} />}
                            <Ionicons
                              name={o.icon}
                              size={18}
                              color={
                                o.id === 'light'
                                  ? '#F59E0B'
                                  : o.id === 'dark'
                                    ? '#C4B5FD'
                                    : palette.accent
                              }
                            />
                          </View>
                          <Text style={[styles.themeLabel, on && { color: palette.accent }]}>
                            {vi ? o.vi : o.en}
                          </Text>
                        </Tap>
                      );
                    })}
                  </View>
                </View>
                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.rowTitle}>{t(prefs.language, 'pureBlackOled')}</Text>
                    <Text style={styles.rowDesc}>
                      {vi
                        ? 'Tiết kiệm pin tối đa trên màn hình OLED của iPhone'
                        : 'Pitch-black #000000 surfaces for iPhone Super Retina OLED'}
                    </Text>
                  </View>
                  <Switch
                    value={prefs.pureBlack}
                    onValueChange={(v) => updatePrefs({ pureBlack: v })}
                    trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
                  />
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.rowTitle}>{t(prefs.language, 'frostedBlur')}</Text>
                    <Text style={styles.rowDesc}>
                      {vi
                        ? 'Tắt nếu muốn máy đời cũ chạy siêu mượt (như gợi ý trong FAQ HolySic)'
                        : 'Disable blur on older devices for maximum frame rate'}
                    </Text>
                  </View>
                  <Switch
                    value={prefs.enableBlur}
                    onValueChange={(v) => updatePrefs({ enableBlur: v })}
                    trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
                  />
                </View>

                {lightLink}
              </View>

              <CleanLookSettings fontFamily={fontFamily} />
              <MergedSettings part="look" />
            </>
          )}
          {page === 'tabs' && <TabBarSettings />}
          {page === 'backdrop' && <EffectsSettings fontFamily={fontFamily} part="backdrop" initialPanel={panel === 'player' || panel === 'cover' ? panel : 'app'}/>}
          {page === 'motion' && <EffectsSettings fontFamily={fontFamily} part="motion" initialLaunch={panel === 'launch'}/>}
          {page === 'lyrics' && (
            <>
              <LyricsIconSettings fontFamily={fontFamily} part="lyrics" initiallyOpenStyle={panel==='lyricStyle'} initiallyOpenDisplay={panel==='lyricDisplay'} initiallyOpenSources={panel==='lyricSources'}
              pipEntry={panel==='pipWindow'?'window':panel==='pipLyrics'?'effects':undefined} />
              <LockLyricsCard fontFamily={fontFamily} />
            </>
          )}
          {page === 'video' && <VideoSettings fontFamily={fontFamily} open={videoOpen} onChangeOpen={setVideoOpen}
            openLyricsDisplay={()=>openPage('lyrics','lyricDisplay','video-lyrics-display-link')}/>}
          {page === 'icon' && <LyricsIconSettings fontFamily={fontFamily} part="icon" />}
          {page === 'playback' && <MergedSettings part="playback" />}
          {page === 'controls' && (
            <>
              {panel!=='songCue'&&<HandednessEntry/>}
              <CueCard key={panel==='songCue'?'search':'controls'} expandedOnEntry={panel==='songCue'}/>
              {panel==='songCue'&&<HandednessEntry/>}
              <EffectsSettings fontFamily={fontFamily} part="controls" />
              <TrackBannerCard fontFamily={fontFamily} />
            </>
          )}
          {page === 'sources' && (
            <>
              {/* Audio Source Modules & Priority Order */}
              <Text style={styles.sectionTitle}>{t(prefs.language, 'sourceModules')}</Text>
              <View style={styles.cardGroup}>
                <Text style={styles.rowDesc}>
                  {vi
                    ? 'Thứ tự ưu tiên khi HolySic tìm luồng nhạc chất lượng cao nhất cho bài hát:'
                    : 'Module resolution priority when matching tracks:'}
                </Text>

                {visibleModules.map((modId, idx) => {
                  const enabled = prefs.enabledModules[modId];
                  const labelMap: Record<typeof modId, string> = {
                    monochrome: 'Monochrome · Lossless FLAC (16/24-bit)',
                    jiosaavn: `JioSaavn · Full AAC (${prefs.preferredJioSaavnQuality} kbps)`,
                    innertube: vi ? 'YouTube Music · phát ngay' : 'YouTube Music · instant start',
                    soundcloud: vi
                      ? 'SoundCloud · bản free, remix, DJ set'
                      : 'SoundCloud · free streams, remixes, DJ sets',
                    bandcamp: vi
                      ? 'Bandcamp · nghệ sĩ indie (MP3 128)'
                      : 'Bandcamp · indie artists (MP3 128)',
                    zing: vi
                      ? 'Zing MP3 · nhạc Việt, lời karaoke (MP3 128)'
                      : 'Zing MP3 · Vietnamese catalogue, synced lyrics (MP3 128)',
                    invidious: vi
                      ? 'Invidious · YouTube qua máy chủ trung gian'
                      : 'Invidious · YouTube through public relays',
                  };
                  return (
                    <View key={modId} style={styles.moduleRow}>
                      <Tap
                        disabled={idx === 0}
                        accessibilityRole="button"
                        accessibilityLabel={vi ? `Đưa ${modId} lên một vị trí` : `Move ${modId} up one position`}
                        onPress={() => moveModuleUp(idx)}
                        style={[styles.upBtn, idx === 0 && { opacity: 0.25 }]}
                      >
                        <Ionicons name="arrow-up" size={16} color={UI.text} />
                      </Tap>
                      <Text style={[styles.moduleLabel, !enabled && { opacity: 0.45 }]}>
                        {idx + 1}. {labelMap[modId]}
                      </Text>
                      <Switch
                        value={enabled}
                        accessibilityLabel={labelMap[modId]}
                        onValueChange={(v) =>
                          updatePrefs({
                            enabledModules: { ...prefs.enabledModules, [modId]: v },
                          })
                        }
                        trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
                      />
                    </View>
                  );
                })}

                <Text style={[styles.rowDesc, { marginTop: 8 }]}>
                  {vi
                    ? 'Spotify, Apple Music, Tidal và bản đầy đủ của Deezer được khoá DRM (mã hoá cho tài khoản trả phí), nên HolySic không phát trực tiếp từ đó: dán liên kết bài / playlist / album (Thư viện › Nhập) để nhập danh sách, rồi bài hát được phát từ các nguồn trên. SoundCloud, Bandcamp và Zing MP3 chỉ phát bản mà chính họ cho nghe miễn phí (bài VIP của Zing được tìm ở nguồn khác).'
                    : 'Spotify, Apple Music, Tidal and Deezer’s full streams are DRM-locked (encrypted for subscribers), so HolySic doesn’t play from them: paste a song / playlist / album link (Library › Import) to bring the list in, and the songs play from the sources above. SoundCloud, Bandcamp and Zing MP3 only play what they themselves stream for free (Zing’s VIP songs are found elsewhere).'}
                </Text>

                {/* Invidious: the user's own instance, asked before the public ones */}
                {prefs.enabledModules.invidious && (
                  <View style={{ marginTop: 10 }}>
                    <Text style={styles.rowTitle}>
                      {vi ? 'Máy chủ Invidious riêng' : 'Your Invidious instance'}
                    </Text>
                    <Text style={styles.rowDesc}>
                      {vi
                        ? 'Không bắt buộc. Máy chủ công khai hay chặn hoặc quá tải; điền một máy chủ chạy tốt với bạn (hoặc tự dựng) để HolySic hỏi nó trước.'
                        : 'Optional. Public instances are often blocked or busy; enter one that works for you (or your own) and HolySic asks it first.'}
                    </Text>
                    <View style={[styles.addSrvRow, { marginTop: 6, alignItems: 'center' }]}>
                      <TextInput
                        value={invDraft ?? prefs.invidiousInstance}
                        onChangeText={setInvDraft}
                        onEndEditing={() => {
                          if (invDraft == null) return;
                          updatePrefs({ invidiousInstance: invDraft.trim() });
                          setInvDraft(null);
                        }}
                        onSubmitEditing={() => {
                          if (invDraft == null) return;
                          updatePrefs({ invidiousInstance: invDraft.trim() });
                          setInvDraft(null);
                        }}
                        placeholder="https://invidious.example.org"
                        placeholderTextColor={UI.text3}
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="url"
                        returnKeyType="done"
                        style={styles.srvInput}
                      />
                      {!!(invDraft ?? prefs.invidiousInstance) && (
                        <Tap
                          onPress={() => {
                            setInvDraft(null);
                            updatePrefs({ invidiousInstance: '' });
                          }}
                          accessibilityLabel={vi ? 'Xoá máy chủ' : 'Clear instance'}
                        >
                          <Ionicons name="close-circle" size={18} color={UI.text3} />
                        </Tap>
                      )}
                    </View>
                  </View>
                )}

                {/* Playback source behaviour */}
                <View style={[styles.switchRow, { marginTop: 10 }]}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.rowTitle}>
                      {vi ? 'Nhớ nguồn phát được' : 'Remember working sources'}
                    </Text>
                    <Text style={styles.rowDesc}>
                      {vi
                        ? `Bài đã phát được sẽ dùng lại đúng nguồn đó lần sau, nguồn hay lỗi bị xếp xuống cuối (${memoryCount} bài đã nhớ)`
                        : `Replays use the source that worked last time; failing modules are tried last (${memoryCount} remembered)`}
                    </Text>
                  </View>
                  <Switch
                    value={prefs.rememberSources}
                    onValueChange={(v) => updatePrefs({ rememberSources: v })}
                    trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
                  />
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.rowTitle}>
                      {vi ? 'Ưu tiên phát ngay' : 'Prefer instant start'}
                    </Text>
                    <Text style={styles.rowDesc}>
                      {vi
                        ? 'Trên iPhone, FLAC Monochrome phải tải về 1 lần (~30 MB) mới phát được, nên chỉ dùng khi nguồn phát ngay (YouTube / JioSaavn) không có. Tắt nếu luôn muốn lossless.'
                        : 'On iPhone, Monochrome FLAC needs a one-time ~30 MB download, so it is used after instant sources. Turn off to always prefer lossless.'}
                    </Text>
                  </View>
                  <Switch
                    value={prefs.preferInstantStart}
                    onValueChange={(v) => updatePrefs({ preferInstantStart: v })}
                    trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
                  />
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.rowTitle}>
                      {vi ? 'Cho phép bản preview 30 giây' : 'Allow 30-second previews'}
                    </Text>
                    <Text style={styles.rowDesc}>
                      {vi
                        ? 'Tắt (mặc định): chỉ phát bản đầy đủ, không bao giờ phát đoạn preview Apple 30s. Bật: dùng preview khi mọi nguồn đầy đủ đều lỗi.'
                        : 'Off (default): full-length tracks only. On: fall back to Apple 30s previews when every full source fails.'}
                    </Text>
                  </View>
                  <Switch
                    value={prefs.allowPreviewFallback}
                    onValueChange={(v) => updatePrefs({ allowPreviewFallback: v })}
                    trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
                  />
                </View>

                <View style={styles.sourceMaintenance}>
                  <Tap testID="settings-storage-link" accessibilityRole="button" feedback="opacity"
                    onPress={() => openPage('storage','app','settings-storage-link')} style={styles.sourceRow}>
                    <Ionicons name="pie-chart-outline" size={19} color={palette.accent}/>
                    <View style={styles.sourceCopy}>
                      <Text style={styles.rowTitle}>{vi?'Xem toàn bộ dung lượng':'See all storage'}</Text>
                      <Text style={styles.rowDesc}>{vi?'Tệp đã tải, lời, MV và bộ nhớ đệm':'Downloads, lyrics, videos and cache'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={UI.text2}/>
                  </Tap>
                  <Tap accessibilityRole="button" feedback="opacity" onPress={() => {
                    const title=vi?'Xoá bộ nhớ nguồn & cache FLAC?':'Clear source memory & FLAC cache?';
                    const detail=vi?'Không xoá bài đã tải hoặc playlist. Lần phát sau có thể phải tìm nguồn lại.':
                      'Downloads and playlists are kept. A source may need to be found again next time.';
                    confirmAsk(title,detail,vi?'Xoá bộ nhớ đệm':'Clear cache',vi?'Huỷ':'Cancel',()=>{
                      haptic('selection');SourceMemory.clear();StreamFileCache.clear();setMemoryCount(0);
                    });
                  }} style={styles.sourceRow}>
                    <Ionicons name="trash-outline" size={19} color={UI.text2}/>
                    <Text style={[styles.rowTitle,styles.sourceCopy]}>{vi?'Xoá bộ nhớ nguồn & cache FLAC':'Clear source memory & FLAC cache'}</Text>
                  </Tap>
                </View>

                <Tap
                  feedback="opacity"
                  onPress={() => {
                    haptic('selection');
                    setShowAdvanced((v) => !v);
                  }}
                  style={styles.disclosureRow}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showAdvanced }}
                >
                  <Ionicons name="construct-outline" size={16} color={UI.text2} />
                  <Text style={[styles.rowTitle, { flex: 1 }]}>
                    {vi ? 'Nâng cao: bitrate & máy chủ FLAC' : 'Advanced: bitrate & FLAC servers'}
                  </Text>
                  <Ionicons
                    name={showAdvanced ? 'chevron-up' : 'chevron-down'}
                    size={17}
                    color={UI.text3}
                  />
                </Tap>
                {showAdvanced && (
                  <>
                    {/* JioSaavn Bitrate Choice */}
                    <Text style={[styles.inlineSubLabel, { marginTop: 12 }]}>
                      JioSaavn Stream Bitrate
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                      {(['320', '160', '96'] as JioSaavnQuality[]).map((q) => {
                        const active = prefs.preferredJioSaavnQuality === q;
                        return (
                          <Tap
                            key={q}
                            onPress={() => updatePrefs({ preferredJioSaavnQuality: q })}
                            style={[
                              styles.smallOptionPill,
                              active && { backgroundColor: palette.accent },
                            ]}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '700',
                                color: active ? palette.onAccent : UI.fg(1),
                              }}
                            >
                              {q} kbps
                            </Text>
                          </Tap>
                        );
                      })}
                    </View>

                    {/* Monochrome Relay Server List */}
                    <View style={styles.relaySection}>
                      <View style={styles.relayTopRow}>
                        <Text style={styles.inlineSubLabel}>{vi ? 'Máy chủ Monochrome FLAC' : 'Monochrome FLAC Servers'}</Text>
                        <Tap
                          disabled={verifying || addingServer}
                          accessibilityRole="button" accessibilityState={{ busy: verifying }}
                          style={{ minHeight: 44, justifyContent: 'center' }}
                          onPress={async () => {
                            if (serverBusy.current) return;
                            serverBusy.current = true;
                            setVerifying(true);
                            setServerError('');
                            try {
                              await verifyAllServers();
                            } catch {
                              setServerError(vi ? 'Không kiểm tra được các máy chủ. Thử lại.' : 'Could not check the servers. Try again.');
                            } finally {
                              serverBusy.current = false;
                              setVerifying(false);
                            }
                          }}
                        >
                          <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '700' }}>
                            {verifying ? (vi ? 'Đang kiểm tra…' : 'Checking…') : t(prefs.language, 'verifyServers')}
                          </Text>
                        </Tap>
                      </View>

                      {monochromeServers.map((srv) => (
                        <View key={srv.url} style={styles.srvRow}>
                          <Ionicons
                            name={
                              srv.lastStatus === 'ok'
                                ? 'checkmark-circle'
                                : srv.lastStatus === 'down'
                                  ? 'alert-circle'
                                  : 'radio-outline'
                            }
                            size={16}
                            color={
                              srv.lastStatus === 'ok'
                                ? '#34D399'
                                : srv.lastStatus === 'down'
                                  ? '#FBBF24'
                                  : '#94A3B8'
                            }
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: UI.text, fontSize: 13, fontWeight: '600' }}>
                              {srv.name} ({srv.kind})
                            </Text>
                            {srv.lastMessage && (
                              <Text style={{ color: UI.text3, fontSize: 11 }}>
                                {srv.lastMessage}
                              </Text>
                            )}
                          </View>
                          {!srv.builtIn && (
                            <Tap disabled={verifying || addingServer} onPress={() => removeMonochromeServer(srv.url)} style={styles.addSrvBtn}
                              accessibilityRole="button" accessibilityLabel={vi ? `Xoá máy chủ ${srv.name}` : `Remove server ${srv.name}`}>
                              <Ionicons name="trash-outline" size={17} color="#F87171" />
                            </Tap>
                          )}
                        </View>
                      ))}

                      <View style={styles.addSrvRow}>
                        <TextInput
                          value={newServerUrl}
                          onChangeText={text => { setNewServerUrl(text); setServerError(''); }}
                          accessibilityLabel={vi ? 'Địa chỉ máy chủ' : 'Server address'}
                          autoCorrect={false} keyboardType="url" returnKeyType="done" editable={!addingServer}
                          onSubmitEditing={submitServer}
                          placeholder="https://your-relay.example.dev"
                          placeholderTextColor={UI.text3}
                          autoCapitalize="none"
                          style={[styles.srvInput, { flex: 0, width: '100%', minHeight: 44 }]}
                        />
                        <Tap
                          disabled={addingServer} accessibilityRole="button"
                          accessibilityLabel={vi ? `Đổi loại máy chủ, hiện là ${newServerKind}` : `Change server type, currently ${newServerKind}`}
                          onPress={() => {
                            setServerError('');
                            setNewServerKind((k) => (k === 'relay' ? 'streamer' : 'relay'));
                          }}
                          style={styles.kindToggle}
                        >
                          <Text style={{ color: UI.text, fontSize: 11, fontWeight: '700' }}>
                            {newServerKind.toUpperCase()}
                          </Text>
                        </Tap>
                        <Tap
                          onPress={submitServer} disabled={addingServer || verifying || !newServerUrl.trim()}
                          accessibilityRole="button" accessibilityState={{ busy: addingServer }}
                          accessibilityLabel={vi ? 'Thêm máy chủ' : 'Add server'}
                          style={[styles.addSrvBtn, { backgroundColor: palette.accent, opacity: addingServer || verifying || !newServerUrl.trim() ? 0.45 : 1 }]}
                        >
                          <Ionicons name={addingServer ? 'time-outline' : 'add'} size={18} color={palette.onAccent} />
                        </Tap>
                      </View>
                      {!!serverError && <Text accessibilityRole="alert" style={styles.rowDesc}>{serverError}</Text>}
                    </View>
                  </>
                )}
              </View>
            </>
          )}
          {page === 'scrobble' && <MergedSettings part="scrobble" />}
          {page === 'library' && (
            <>
              <MergedSettings part="library" />
              <MergedSettings part="blacklist" />
            </>
          )}
          {page === 'performance' && <PerformanceSettings fontFamily={fontFamily} />}
          {page === 'storage' && (
            <StorageSettings fontFamily={fontFamily} startDownloads={panel==='downloadStorage'}
              onOpenPage={(id) => openPage(id)} />
          )}
          {page === 'language' && settingChoices(palette)(
            prefs.language,
            [['vi', 'Tiếng Việt'], ['en', 'English']] as const,
            language => {
              haptic('selection');
              updatePrefs({ language });
            },
            'Language / Ngôn ngữ'
          )}
          {page === 'credits' && (
            <>
            <View testID="settings-about-banner" style={[styles.brandBanner,width>=760&&fontScale<=1.25&&styles.brandWide]}>
              <View style={styles.brandTop}>
                <Image
                  source={skinPreview(prefs.appIcon)}
                  style={styles.heroIcon}
                  accessibilityIgnoresInvertColors
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.brandName}>
                    Holy<Text style={{ fontStyle: 'italic', color: palette.accent }}>Sic</Text>
                    <Text style={styles.brandOs}> · iOS</Text>
                  </Text>
                  <Text style={styles.brandSub}>
                    {vi
                      ? 'Nghe nhạc lossless trên iPhone · dựa trên Mochy Music của realidkroo (GPL-3.0)'
                      : 'Lossless listening on iPhone · built on Mochy Music by realidkroo (GPL-3.0)'}
                  </Text>
                </View>
              </View>
              <View style={styles.bannerLinksRow}>
                <Tap
                  accessibilityRole="button" onPress={() => Linking.openURL(UPSTREAM_ORIGIN_URL)}
                  style={styles.miniLink}
                >
                  <Ionicons name="logo-github" size={16} color={UI.text} />
                  <Text style={styles.linkText}>
                    {vi ? 'Mã nguồn gốc' : 'Upstream'}
                  </Text>
                </Tap>
                <Tap
                  accessibilityRole="button" onPress={() => Linking.openURL(UPSTREAM_DISCORD_URL)}
                  style={styles.miniLink}
                >
                  <Ionicons name="chatbubbles-outline" size={14} color={UI.text} />
                  <Text style={styles.linkText}>
                    Discord
                  </Text>
                </Tap>
              </View>
            </View>
              {/* Open-Source Credits & GPL-3.0 Attribution */}
              <Text style={styles.sectionTitle}>{t(prefs.language, 'aboutAndCredits')}</Text>
              <View style={styles.cardGroup}>
                <Text style={[styles.rowDesc, { marginBottom: 12 }]}>
                  {t(prefs.language, 'freeForeverNote')}
                </Text>

                {UPSTREAM_CREDITS.map((credit) => (
                  <Tap
                    key={credit.name}
                    onPress={() => Linking.openURL(credit.url)}
                    style={[
                      styles.creditItem,
                      credit.highlight && {
                        borderColor: palette.accent + '66',
                        backgroundColor: palette.container + '44',
                      },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.creditTitle}>
                        {credit.name}{' '}
                        <Text style={{ color: palette.accent, fontWeight: '600' }}>
                          by {credit.author}
                        </Text>
                      </Text>
                      <Text style={styles.creditDesc}>{vi ? credit.roleVi : credit.roleEn}</Text>
                    </View>
                    <Ionicons name="open-outline" size={17} color={UI.text2} />
                  </Tap>
                ))}
              </View>
            </>
          )}
        </Animated.View>
      </Animated.ScrollView>}
      {studio && <LookSheet visible title={vi ? 'Toàn ứng dụng' : 'Everywhere'}
        still={ambient.reduceMotion || ambient.lowPower || prefs.motionFx === 'off'}
        closeLabel={vi ? 'Đóng' : 'Close'} onClose={closeStudio}>
        <StyleStudio target={{global: true}} initialEnding={studio === 'style' ? undefined : studio} close={closeStudio}/>
      </LookSheet>}
      {!page&&!searching&&<ScrollEdgeBar
        scrollY={scrollY}
        title={vi?'Cài đặt':'Settings'}
        from={60}
        to={110}
        fontFamily={fontFamily}
      />}
    </View>
  );
};

const styles = themedSheet(() => ({
  sourceMaintenance:{marginTop:8,borderTopWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.12)},
  sourceRow:{minHeight:44,paddingVertical:8,gap:10,alignItems:'center',flexDirection:'row'},
  sourceCopy:{flex:1,minWidth:0},
  djReturnRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  djReturn: {flexShrink:1,alignSelf:'flex-start',maxWidth:'100%',minHeight:44,flexDirection:'row',alignItems:'center',gap:4},
  disclosureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: UI.fg(0.1),
  },
  themeBlock: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 },
  themeRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  themeChip: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.04),
  },
  themePreview: {
    width: 54,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(128,128,140,0.35)',
  },
  themeHalf: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '50%',
    backgroundColor: '#F6F5FA',
  },
  themeLabel: { color: UI.text2, fontSize: 13, fontWeight: '700' },
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 185,
  },
  searchBox: {marginBottom:8},
  clearSearch: { width: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, color: UI.text, fontSize: 16, paddingVertical: 0 },
  brandBanner:{paddingTop:5,paddingHorizontal:7,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:UI.fg(.14)},
  brandWide:{flexDirection:'row',alignItems:'center',gap:12,paddingBottom:7},
  brandTop:{flexGrow:1,flexShrink:1,flexDirection:'row',alignItems:'center',gap:10},
  // the real app icon, in the iOS squircle proportion (corner ≈ 22.5% of the side)
  heroIcon: {
    width: 46,
    height: 46,
    borderRadius: 11,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: UI.fg(0.14),
  },
  brandName: {
    color: UI.text,
    fontSize: 22,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    letterSpacing: -0.2,
  },
  brandOs: { color: UI.text3, fontSize: 15, fontStyle: 'normal' },
  homeHead: { paddingTop: 0, paddingBottom: 7, paddingHorizontal: 2 },
  homeKick: { color: UI.gold, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.3 },
  homeTitle: {
    color: UI.text,
    fontSize: 31,
    lineHeight: 37,
    fontWeight: '500',
    letterSpacing: -0.4,
    fontFamily: DISPLAY_SERIF,
    marginTop: 2,
  },
  brandSub: {
    color: UI.text2,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 3,
  },
  bannerLinksRow:{flexDirection:'row',flexWrap:'wrap',columnGap:12,justifyContent:'flex-start',paddingLeft:4},
  miniLink: { flexDirection: 'row', maxWidth: '100%', minHeight: 44, alignItems: 'center', gap: 6, paddingHorizontal: 5 },
  linkText: { flexShrink: 1, color: UI.text, fontSize: 12.5, fontWeight: '700' },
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
  cardGroup: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.08),
  },
  rowTitle: {
    color: UI.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  rowDesc: {
    color: UI.text2,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  inlineSubLabel: {
    color: UI.fg(0.88),
    fontSize: 13,
    fontWeight: '700',
  },
  smallOptionPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: UI.fg(0.08),
  },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.08),
  },
  upBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: UI.fg(0.09),
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleLabel: {
    flex: 1,
    color: UI.text,
    fontSize: 13.5,
    fontWeight: '600',
  },
  relaySection: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: UI.fg(0.1),
  },
  relayTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 10,
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  srvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 6,
  },
  addSrvRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  srvInput: {
    flex: 1,
    backgroundColor: UI.fg(0.07),
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    color: UI.text,
    fontSize: 12.5,
  },
  kindToggle: {
    flex: 1, minHeight: 44, alignItems: 'center',
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: UI.fg(0.1),
    justifyContent: 'center',
  },
  addSrvBtn: {
    width: 44, minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  creditItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: UI.fg(0.07),
    marginBottom: 8,
  },
  creditTitle: {
    color: UI.text,
    fontSize: 14,
    fontWeight: '800',
  },
  creditDesc: {
    color: UI.text2,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16.5,
  },
}));
