import {BrowseFrame} from './src/components/ui/BrowseFrame';
import {useNativeViewport} from './src/components/ui/NativeViewport';
import { aiAvailableNow, onAiOffline } from './src/services/net/aiAvailability';
import {readVisual} from './src/services/ui/signature';
import {recoverRender} from './src/services/spaces/runtime';
import {touchStart,touchEnd} from './src/services/spaces/gate';
import { useMusicScheduleRunner } from './src/services/ai-dj/useMusicScheduleRunner';
import { subscribeDjReadyTap } from './src/services/notify/djScheduleReminders';
import { readDjReadyTap } from './src/services/ai-dj/scheduleHistoryRead';
import { useAiDjEntries, withAiDjEntry } from './src/services/ai-dj/entryVisibility';
import { onAskAiDjItem, type AiDjPickedItem } from './src/services/ai-dj/itemPicker';
/**
 * HolySic — iOS music player (Expo / React Native + TypeScript)
 * Started life as an iOS port of Mochy Music by realidkroo (https://github.com/realidkroo/Mochy-Music)
 * Licensed under GNU General Public License v3.0 (GPL-3.0) — Free & Open Source Forever.
 */

import { StatusBar } from 'expo-status-bar';
import React, { Suspense, use, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Animated,
  Appearance,
  Platform,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { OfflineBanner } from './src/components/OfflineBanner';
import { AppBackdrop } from './src/components/ambient/AppBackdrop';
import { TabDepthScene } from './src/components/motion/TabDepthScene';
import { MiniPlayer } from './src/components/MiniPlayer';
import {SceneArrival} from './src/components/motion/SceneArrival';
import {LinearGradient} from 'expo-linear-gradient';
import {withAlpha} from './src/theme/colorMath';
import type {MotionLevel} from './src/services/ui/sceneMotion';
import { TabBar, TabDef } from './src/components/TabBar';
import { FullPlayerModal } from './src/components/player/FullPlayerModal';
import { MusicVideoHost } from './src/components/video/MusicVideoHost';
import { AppVideoAmbient } from './src/components/video/VideoSurfaces';
import { perfOn, perfOnRender } from './src/services/perfProbe';
import { HomeScreen } from './src/components/screens/HomeScreen';
import { LibraryScreen } from './src/components/screens/LibraryScreen';
import { RecapModal } from './src/components/screens/RecapModal';
import { SearchScreen } from './src/components/screens/SearchScreen';
import { SettingsScreen } from './src/components/screens/SettingsScreen';
import { ChartsModal } from './src/components/merge/ChartsModal';
import { RadioModal } from './src/components/merge/RadioModal';
import { ImportModal } from './src/components/merge/ImportModal';
import { WelcomeModal } from './src/components/merge/WelcomeModal';
import { SheetSlot } from './src/components/overlay/ModalLayers';
import { LaunchIntro } from './src/components/brand/LaunchIntro';
import { LocalLibraryScreen, LocalOverlayHost } from './src/components/local/LocalLibraryScreen';
import { LocalLibrary } from './src/services/local/localLibrary';
import { t } from './src/constants/i18n';
import { MainTab } from './src/constants/preferences';
import { resolveFontFamily, setDisplayFont } from './src/constants/theme';
import { normalizeTabOrder } from './src/services/ui/appearance';
import { HolySicProvider, useHolySic } from './src/context/HolySicContext';
import { useWidgetBridge } from './src/services/widget/useWidgetBridge';

/** iOS home-screen widget: publish now playing, handle its buttons. Its own component so the
 *  position it follows never re-renders the app shell. */
const WidgetBridge: React.FC = () => {
  useWidgetBridge();
  return null;
};
import { usePipBridge } from './src/services/pip/usePipBridge';
import { ShakeToSkip } from './src/components/motion/ShakeToSkip';
import { LockScreenLyrics } from './src/components/system/LockScreenLyrics';
import { StandbyMode } from './src/components/system/StandbyMode';
import { TrackBanner } from './src/components/system/TrackBanner';
import { PerfHud } from './src/components/system/PerfHud';

/** Picture in Picture (lyrics / now playing card): own component for the same reason */
const PipBridge: React.FC = () => {
  usePipBridge();
  return null;
};
import { useQuickActions } from './src/services/shortcuts/useQuickActions';
import { PlayerStack } from './src/services/ui/playerStack';
import { TabSeenContext } from './src/services/ui/tabSeen';
import {
  applyUiSchemeSilently,
  applyStyleVariant,
  notifyUiScheme,
  resolveScheme,
  T as UI,
  themedSheet,
} from './src/theme/ui';
import { swipeTouchOutside } from './src/components/ui/SwipeRow';

const HolySicShell: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {
    openCollection, collectionTarget, setIsPlayerOpen, isBlocked, likedTracks, playlists,
    activeTab,
    setActiveTab,
    prefs, rawPrefs,
    isOnline,networkReady,
    importSheet,
    closeImport,
    chartsSheet,
    closeCharts,
    isPlayerOpen,
    currentTrack,
    prefsReady,
    isRecapOpen,
    radioOpen,
    palette,
    ambient,
  } = useHolySic();
  useMusicScheduleRunner(isBlocked, likedTracks, playlists);
  const [alertDraft,setAlertDraft] = useState<{id:string;anchor:number;at:number}>();
  useEffect(() => {
    // Wait for first system state before consuming an iOS launch notification.
    // Cold offline taps are discarded; a positive initial link may open only a fresh draft.
    if(!networkReady)return;
    let ticket = 0;
    const offline=onAiOffline(()=>{++ticket;setAlertDraft(undefined);});
    const unsubscribe = subscribeDjReadyTap(id=>{
      if(!aiAvailableNow())return;
      const current = ++ticket;
      void readDjReadyTap(id,isBlocked).then(draft=>{
        if (draft && current===ticket) void withAiDjEntry(()=>{
          if (current!==ticket) return;
          openCollection(null);
          setIsPlayerOpen(false);
          LocalLibrary.close();
          setActiveTab('home');
          setAlertDraft(draft);
        });
      }).catch(()=>undefined);
    });
    return () => { ticket++; offline(); unsubscribe(); };
  },[networkReady,isBlocked,openCollection,setIsPlayerOpen,setActiveTab]);
  const [djItem,setDjItem]=useState<AiDjPickedItem>();
  const [homeDjRunning,setHomeDjRunning]=useState(false);
  const [searchKeyboard, setSearchKeyboard] = useState(false);
  const [libraryKeyboard, setLibraryKeyboard] = useState(false);
  const [searchReading, setSearchReading] = useState(false);
  const [libraryReading,setLibraryReading]=useState(false);
  const djEntries = useAiDjEntries();
  useEffect(()=>{ if(!djEntries)setDjItem(undefined); },[djEntries]);
  useEffect(()=>onAiOffline(()=>setDjItem(undefined)),[]);
  useEffect(()=>onAskAiDjItem(item=>{
    void withAiDjEntry(()=>{openCollection(null);setIsPlayerOpen(false);LocalLibrary.close();setActiveTab('home');setDjItem(item);});
  }),[openCollection,setIsPlayerOpen,setActiveTab]);
  // launch intro: the app's content settles in under it (styles only while it plays)
  const reveal = useRef(new Animated.Value(0)).current;
  const [introOn, setIntroOn] = useState(true);
  const entering = introOn && !ambient.reduceMotion && prefs.launchAnimation !== 'off';
  // Only the veil changes opacity. Cross-fading the underlying UI as well dims the midpoint.
  const revealStyle = entering
    ? { transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.984, 1] }) }] }
    : null;
  const dockRevealStyle = entering
    ? { transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }
    : null;
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  useQuickActions();

  // Appearance (Dark / Light / Auto). On iOS the choice is also applied to the native window, so
  // system sheets, keyboards and pickers match; Auto follows the system (and switches at sunset).
  const mode = prefs.themeMode || 'dark';
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme?.(mode === 'auto' ? 'unspecified' : mode);
  }, [mode]);
  const system = useColorScheme();
  const scheme = resolveScheme(mode, system);
  const signature=React.useMemo(()=>readVisual(prefs.signatureVisual||rawPrefs.signatureVisual),[prefs.signatureVisual,rawPrefs.signatureVisual]);
  const surface=signature && prefs.signatureVisual && prefs.musicColorMode==='theme' && !prefs.pureBlack ? palette.surface : undefined;
  applyUiSchemeSilently(scheme,signature,surface);
  // A Space can change the heading font at a clock boundary. Invalidate theme tokens
  // instead of replacing the entire navigation tree, player, modal and text drafts.
  const title=signature?.title;
  const styleVariant=setDisplayFont(prefs.headingFont,title && title!=='serif'?resolveFontFamily(title):fontFamily);
  applyStyleVariant(styleVariant);
  useEffect(() => notifyUiScheme(), [scheme,signature,surface,styleVariant]);

  // Local Files page (Spotify-style): slides over the tabs, mini player + tab bar stay visible
  const localOpen = useSyncExternalStore(
    LocalLibrary.subscribe,
    () => LocalLibrary.getState().openAt !== null,
    () => false
  );
  useEffect(() => LocalLibrary.init(), []);

  const bg = prefs.pureBlack ? UI.surface('#000000') : UI.surface('#0A0A0E');

  // card stack: while the full player is up the app recedes behind it (scaled back, rounded),
  // following the player's drag. The transform only exists while the player is open / closing.
  const { height: winH,width:winW,fontScale } = useWindowDimensions();
  const viewport=useNativeViewport(prefsReady && !localOpen && (activeTab==='search'||activeTab==='library'));
  const [dockHeight,setDockHeight]=useState(0);
  const compactBrowse = !localOpen && (activeTab==='search'&&searchKeyboard || activeTab==='library'&&libraryKeyboard);
  const keyboardGap=compactBrowse?viewport.overlap:0;
  const browseFrame=React.useMemo(()=>({keyboard:viewport.overlap,clearance:keyboardGap?12:dockHeight?dockHeight+12:undefined}),
    [viewport.overlap,keyboardGap,dockHeight]);
  // Reserve a 44pt target per tab plus the title, artwork and three transports.
  // Only change geometry: never remount playback or the focused tab on rotate.
  const dockWidth=(Platform.OS==='web'?Math.min(winW,520):winW)-insets.left-insets.right;
  const sideBySide=!!currentTrack&&!compactBrowse&&winH<=440&&dockWidth>=512&&winW>=winH*1.3;
  const narrowTabs=sideBySide&&dockWidth<620;
  // These screens report connectivity in their own chrome. Keep the timed
  // pill out of titles and search hit targets without resetting its timer.
  // Main tabs own the network cue (or deliberately omit it); overlays still use the transient pill.
  const inlineNetworkStatus = !localOpen;
  const [stacked, setStacked] = useState(false);
  const hasFullPlayer = isPlayerOpen && !!currentTrack;
  const backdropCovered=hasFullPlayer||localOpen||!!collectionTarget||!!chartsSheet||!!importSheet||isRecapOpen||radioOpen;
  useEffect(() => {
    if (hasFullPlayer) {
      setStacked(true);
      return;
    }
    const t = setTimeout(() => setStacked(false), 380);
    return () => clearTimeout(t);
  }, [hasFullPlayer]);
  const stackProgress = useRef(
    Animated.multiply(
      PlayerStack.open,
      PlayerStack.drag.interpolate({
        inputRange: [0, 900],
        outputRange: [1, 0],
        extrapolate: 'clamp',
      })
    )
  ).current;

  // tabs are mounted on first visit and then kept alive
  const [visited, setVisited] = useState<MainTab[]>([activeTab]);
  useEffect(() => {
    setVisited((v) => (v.includes(activeTab) ? v : [...v, activeTab]));
  }, [activeTab]);

  const allTabs: TabDef<MainTab>[] = [
    {
      id: 'home',
      label: t(prefs.language, 'home'),
      icon: 'home-outline',
      iconActive: 'home',
    },
    {
      id: 'search',
      label: t(prefs.language, 'search'),
      icon: 'search-outline',
      iconActive: 'search',
    },
    {
      id: 'library',
      label: t(prefs.language, 'library'),
      icon: 'library-outline',
      iconActive: 'library',
    },
    {
      id: 'settings',
      label: t(prefs.language, 'settings'),
      icon: 'sparkles-outline',
      iconActive: 'sparkles',
      isBrandMark: true,
    },
  ];
  // Settings › Tab bar: your order for Home / Search / Library; HolySic stays last
  const tabOrder = normalizeTabOrder(prefs.tabOrder);
  const tabs = [
    ...tabOrder.map((id) => allTabs.find((tb) => tb.id === id)!),
    allTabs[allTabs.length - 1],
  ];

  // The launch surface survives preference hydration.
  return (
    <>
    {prefsReady && (
    <View
      style={[styles.outerFrame, { backgroundColor: stacked ? '#000000' : bg }]}
      // like UITableView: touching anything but the open swipe row closes it
      onTouchStart={()=>{touchStart();swipeTouchOutside()}} onTouchEnd={touchEnd} onTouchCancel={touchEnd}
    >
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      {/* Centered responsive container on wide iPad/desktop web while full-bleed on iPhone */}
      <Animated.View
        style={[
          styles.appViewport,
          {
            backgroundColor: bg,
            paddingTop: Math.max(insets.top, Platform.OS === 'web' ? 10 : 0),
          },
          stacked && {
            borderRadius: 14,
            overflow: 'hidden',
            transform: [
              {
                scale: stackProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, winH > 700 ? 0.93 : 0.95],
                }),
              },
            ],
          },
        ]}
      >
        {/* Settings › Background & effects: one layer under every tab */}
        <Perf id="backdrop">
          <AppBackdrop covered={backdropCovered}/>
        </Perf>
        {prefs.musicVideo && prefs.videoAmbientApp && (
          <AppVideoAmbient
            hidden={backdropCovered}
            level={prefs.videoAmbientLevel * (scheme === 'light' ? 0.45 : 0.6)}
            light={scheme === 'light'}
            whenHidden={prefs.videoAmbientWhenHidden !== false}
          />
        )}
        {/* Settings › Motion effects › Tab scenes: the depth scene of the tab on screen only */}
        <TabDepthScene hidden={backdropCovered||(activeTab==='search'&&searchReading)||(activeTab==='library'&&libraryReading)}/>
        {viewport.probe}
        <BrowseFrame.Provider value={browseFrame}>
        <Perf id="tabs">
          {/* Keep the content drawable while the native modal hands the screen back. */}
          <Animated.View testID="app-tab-content" style={[{flex:1,marginLeft:insets.left,marginRight:insets.right,
            marginBottom:keyboardGap}, revealStyle]}>
            {/* tabs stay alive once visited (scroll position, search text, open filters survive a
              tab switch, like a native UITabBarController); the shown one fades in */}
            {TAB_IDS.map((id) =>
              activeTab === id || visited.includes(id) ? (
                <TabPane id={id} initial={visited.length===1 && visited[0]===id}
                  level={ambient.reduceMotion || ambient.lowPower ? 'off' : prefs.motionFx}
                  key={id} active={activeTab === id} keepLive={id==='home' && homeDjRunning}>
                  {id === 'home' ? (
                    <HomeScreen onDjRunning={setHomeDjRunning} pickedItem={djItem} clearPickedItem={()=>setDjItem(undefined)}
                      alertDraft={alertDraft} clearAlertDraft={()=>setAlertDraft(undefined)} />
                  ) : id === 'search' ? (
                    <SearchScreen onCompactKeyboard={setSearchKeyboard} onReadingChange={setSearchReading} />
                  ) : id === 'library' ? (
                    <LibraryScreen onCompactKeyboard={setLibraryKeyboard} onReadingChange={setLibraryReading} />
                  ) : (
                    <SettingsScreen />
                  )}
                </TabPane>
              ) : null
            )}
            {localOpen && <LocalLibraryScreen />}
          </Animated.View>
        </Perf>

        </BrowseFrame.Provider>
        {/* Floating Dock: MiniPlayer + iOS Translucent Bottom Tab Bar */}
        <Animated.View
          testID="app-bottom-dock"
          onLayout={Platform.OS==='ios'?e=>{
            const h=Math.ceil(e.nativeEvent.layout.height);
            if(h>0&&!keyboardGap)setDockHeight(h);
          }:undefined}
          style={[
            styles.bottomDock,
            { paddingBottom: Math.max(insets.bottom, 8) },
            sideBySide&&{flexDirection:'row',alignItems:'center',paddingLeft:insets.left,paddingRight:insets.right},
            keyboardGap>0&&{display:'none'},
            dockRevealStyle,
          ]}
        >
          {/* Soften text sliding under the floating controls, including
              the small gaps between surfaces. No extra blur or scroll work. */}
          <LinearGradient pointerEvents="none" accessible={false}
            colors={[withAlpha(bg, 0), withAlpha(bg, UI.glassMode === 'clear' ? .31 : .69),
              withAlpha(bg, UI.glassMode === 'clear' ? .52 : .94)]}
            locations={[0,.28,1]}
            style={[StyleSheet.absoluteFill,{top:-12}]}/>
          <Perf id="mini">
            {/* Keep playback mounted; yield the dock space to a cramped browsing keyboard. */}
            <View style={[compactBrowse && {display:'none'},sideBySide&&{flex:1,minWidth:0}]}>
              <MiniPlayer inline={sideBySide} visible={!compactBrowse}/>
            </View>
          </Perf>

          <Perf id="tabbar">
            <View style={sideBySide?{width:narrowTabs?192:296}:{marginLeft:insets.left,marginRight:insets.right}}>
              <TabBar
                compact={narrowTabs}
                joined={!!currentTrack&&!sideBySide&&!compactBrowse&&prefs.miniPlayerStyle!=='capsule'}
                sideInset={dockWidth<352||fontScale>=1.45?8:10}
                tabs={tabs}
                active={activeTab}
                fontFamily={fontFamily}
                mutedMotion={backdropCovered}
                onSelect={(id) => {
                  if (localOpen) LocalLibrary.close();
                  setActiveTab(id);
                }}
              />
            </View>
          </Perf>
        </Animated.View>

        {/* Connection pill (10 s when the network drops, 5 s on launch while offline) */}
        {/* Main tab headers own their status; never cover their date, field or menu. */}
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, {zIndex: 50}, Platform.OS==='web' && {bottom:'auto'}, inlineNetworkStatus && {display:'none'}]}>
          <OfflineBanner
            isOnline={isOnline}
            vi={prefs.language === 'vi'}
            enabled={prefs.offlinePill !== false}
          />
        </View>
        {/* Non-intrusive Toast Pill */}
        {/* Local Files sheets / prompts (above the dock) */}
        <LocalOverlayHost />

        {/* one muted music-video player for the whole app (follows the audio) */}
        <MusicVideoHost />
        {/* Modals & Sheets */}
        <Perf id="player">
          <FullPlayerModal />
        </Perf>
        <KeepWhileOpen open={isRecapOpen}>
          <RecapModal />
        </KeepWhileOpen>
        <KeepWhileOpen open={!!importSheet}>
          <ImportModal
            visible={!!importSheet}
            onClose={closeImport}
            initialMode={importSheet?.mode}
            initialText={importSheet?.text}
          />
        </KeepWhileOpen>
        <KeepWhileOpen open={radioOpen}>
          <RadioModal />
        </KeepWhileOpen>
        <KeepWhileOpen open={!!chartsSheet}>
          <ChartsModal visible={!!chartsSheet} onClose={closeCharts} target={chartsSheet} />
        </KeepWhileOpen>
        <WelcomeModal />
        {/* Shared sheets + toast for the root layer (see overlay/ModalLayers) */}
        <SheetSlot layer="root" />
      </Animated.View>
    </View>
    )}
    <LaunchIntro
          ready={prefsReady}
          lowPower={ambient.lowPower}
          style={prefs.launchAnimation || 'full'}
          reduceMotion={ambient.reduceMotion}
          vi={prefs.language === 'vi'}
          name={prefs.profileName}
          reveal={reveal}
          onRunning={setIntroOn}
    />
    </>
  );
};

/** Sheets that are rarely open are mounted only while shown (+ their closing slide), so their
 *  hooks and memos (e.g. the Recap stats) don't run on every app update while hidden. */
const KeepWhileOpen: React.FC<{ open: boolean; children: React.ReactNode }> = ({
  open,
  children,
}) => {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), 800);
    return () => clearTimeout(t);
  }, [open]);
  return mounted || open ? <>{children}</> : null;
};

/** Benchmark only (see services/perfProbe): React.Profiler around a part of the tree */
const PERF = perfOn();
const Perf: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) =>
  PERF ? (
    <React.Profiler id={id} onRender={perfOnRender}>
      {children}
    </React.Profiler>
  ) : (
    <>{children}</>
  );

// Only a captured render error counts, never a force quit or a suspended launch.
class SpaceRecovery extends React.Component<React.PropsWithChildren, {retry:boolean}> {
  state={retry:false};
  static getDerivedStateFromError(){return {retry:true}}
  componentDidCatch(error:Error){
    if(!recoverRender())throw error;
    this.setState({retry:false});
  }
  render(){return this.state.retry?null:this.props.children}
}

export default function App() {
  return (
    <SafeAreaProvider>
      <HolySicProvider>
        <Perf id="all">
          <SpaceRecovery><HolySicShell /></SpaceRecovery>
        </Perf>
        <WidgetBridge />
        <PipBridge />
        <ShakeToSkip />
        <LockScreenLyrics />
        <StandbyMode />
        <TrackBanner />
        <PerfHud />
      </HolySicProvider>
    </SafeAreaProvider>
  );
}

const styles = themedSheet(() => ({
  outerFrame: {
    flex: 1,
    alignItems: 'center',
  },
  appViewport: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 520 : undefined,
    position: 'relative',
  },
  bottomDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
}));

const TAB_IDS: MainTab[] = ['home', 'search', 'library', 'settings'];

/** One tab's screen: kept mounted, hidden when inactive, fades + rises in when shown. The
 *  animated layer is dropped once settled, so the idle screen is a plain view (no lingering
 *  compositing layer over the blurred glass). */
const TabPane: React.FC<{ id:MainTab;initial:boolean;level:MotionLevel;active:boolean;keepLive?:boolean;children:React.ReactNode }> = ({
  id,initial,active,level,keepLive=false,children,
}) => {
  // frozen a moment after it hides (its live bits get "not seen" first and settle), thawed in the
  // very render that shows it again
  const [frozen, setFrozen] = useState(false);
  useEffect(() => {
    if (active) {
      setFrozen(false);
      return;
    }
    const t = setTimeout(() => setFrozen(true), 400);
    return () => clearTimeout(t);
  }, [active]);
  return (
    <SceneArrival id={'scene-'+id} level={level} active={active} initial={initial}>
      <TabSeenContext.Provider value={active}>
        {/* Hidden DJ tools must see live blocklist/player/library refs during an authorized run. */}
        <Freeze frozen={frozen && !active && !keepLive}>{children}</Freeze>
      </TabSeenContext.Provider>
    </SceneArrival>
  );
};

// ── a hidden tab holds still ──
// Every app-wide change (play / pause, a new song, a like, a setting) used to re-render all the
// tabs ever visited, hidden ones included — Library, Search and Settings rebuilt for nothing.
// A tab that has been hidden for a moment is now "frozen": it suspends on a promise that never
// settles, so React skips it entirely until it is shown again, then catches it up in one render.
// Its state, scroll position and native views are kept; its timers keep their own pace (their
// visuals already rest through useTabSeen, which reaches the tab before it freezes).
const NEVER = new Promise<never>(() => undefined);
const Suspender: React.FC<{ frozen: boolean; children: React.ReactNode }> = ({
  frozen,
  children,
}) => {
  if (frozen) use(NEVER);
  return <>{children}</>;
};
const Freeze: React.FC<{ frozen: boolean; children: React.ReactNode }> = ({ frozen, children }) => (
  <Suspense fallback={null}>
    <Suspender frozen={frozen}>{children}</Suspender>
  </Suspense>
);
