// HolySic tab bar — a quiet index mark tracks the selected tab (spring), the icon pops when chosen,
// and tapping the tab you're already on scrolls that screen to the top (UIKit behaviour).

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useHolySic } from '../context/HolySicContext';
import { TabBus } from '../services/ui/tabBus';
import { T as UI, themedSheet } from '../theme/ui';
import { GlassSurface } from './GlassSurface';
import { HolySicMarkIcon } from './HolySicIcons';
import { SpectrumBars, useSpectrumBars } from './ambient/SpectrumBars';
import { useAmbientEnergy } from './ambient/AmbientLight';
import { useAppActive } from './ambient/AppBackdrop';
import { mix, withAlpha } from '../theme/colorMath';
import { fitInk } from '../services/ui/signature';
import { perfCount } from '../services/perfProbe';
import {miniDockEdge} from '../theme/listeningFolio';

export interface TabDef<Id extends string> {
  id: Id;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
  isBrandMark?: boolean;
}

interface Props<Id extends string> {
  tabs: TabDef<Id>[];
  active: Id;
  onSelect: (id: Id) => void;
  fontFamily?: string;
  mutedMotion?:boolean;
  compact?:boolean;
  joined?:boolean;
  sideInset?:number;
}

export function TabBar<Id extends string>({ tabs, active, onSelect, fontFamily, mutedMotion, compact, joined,sideInset }: Props<Id>) {
  perfCount('render:TabBar');
  const { palette, haptic, prefs, ambient } = useHolySic();
  const still = ambient.reduceMotion || ambient.lowPower || prefs.motionFx==='off' || !!mutedMotion;
  const labels = !compact && prefs.tabLabels !== false;
  // Contrast is based on the actual rail surface, not the original bolder
  // tint. The selected tab is also distinguished by its weight and mark.
  const base = prefs.pureBlack && UI.scheme==='dark' ? '#09090D' : UI.surface('#141419');
  const { accent } = palette;
  const text = UI.text;
  const activeInk = React.useMemo(() => fitInk(accent, base), [base, accent]);
  const inactiveInk = React.useMemo(() => fitInk(mix(base, text, .68), base), [base, text]);
  const [width, setWidth] = useState(0);
  const index = Math.max(
    0,
    tabs.findIndex((t) => t.id === active)
  );
  const slot = width / Math.max(1, tabs.length);
  const tabRefs=useRef(new Map<Id,View>());
  const [keyFocus,setKeyFocus]=useState<Id>();
  const webArrow=(event:React.KeyboardEvent,i:number)=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!tabs.length)return;
    let next=-1;
    if(event.key==='ArrowRight')next=(i+1)%tabs.length;
    else if(event.key==='ArrowLeft')next=(i-1+tabs.length)%tabs.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=tabs.length-1;
    if(next<0)return;
    event.preventDefault();
    const id=tabs[next].id;
    if(id!==active){haptic('selection');pop(next);onSelect(id);}
    tabRefs.current.get(id)?.focus();
  };

  // The index springs between tabs (starts in place, no fly-in on first layout)
  const x = useRef(new Animated.Value(0)).current;
  const lastSlot = useRef(0);
  React.useLayoutEffect(() => {
    const resized = lastSlot.current !== slot;
    lastSlot.current = slot;
    if (!slot) return;
    // Rotation is not a tab switch. Settle on the same tab immediately
    // instead of sweeping the highlight across a neighbour on the way.
    if (resized || still) {
      x.setValue(index * slot);
      return;
    }
    const motion = Animated.spring(x, {
      toValue:index*slot, useNativeDriver:true, isInteraction:false, speed:18, bounciness:7,
    });
    motion.start();
    return () => motion.stop();
  }, [index, slot, x, still]);

  // icon pop on selection
  const pops = useRef(tabs.map(() => new Animated.Value(1))).current;
  useEffect(() => {
    if (still) for (const v of pops) v.setValue(1);
  }, [still,pops]);
  const pop = (i: number) => {
    const v = pops[i];
    if (!v || still) return;
    v.setValue(0.78);
    Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 14 }).start();
  };

  const contents = <>
      {prefs.dockVisualizer && prefs.dockVisualizer !== 'off' && (
        <DockVisualizer kind={prefs.dockVisualizer} still={still}/>
      )}
      <View
        style={styles.row}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessibilityRole="tablist"
      >
        {slot > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.activePill,
              {
                left: 4,
                width: Math.max(0, slot - 8),
                backgroundColor: withAlpha(activeInk, UI.scheme === 'light' ? .12 : .16),
                borderColor: withAlpha(activeInk, UI.scheme === 'light' ? .24 : .28),
                transform: [{ translateX: x }],
              },

            ]}
          />
        )}
        {tabs.map((tab, i) => {
          const selected = active === tab.id;
          const tint = selected ? activeInk : inactiveInk;
          return (
            <Pressable
              key={tab.id}
              onPress={() => {
                if (selected) {
                  // already here → back to the top
                  haptic('light');
                  TabBus.reselect(tab.id);
                  return;
                }
                haptic('selection');
                pop(i);
                onSelect(tab.id);
              }}
              style={[styles.tabItem, !labels && styles.tabItemCompact,joined&&{minHeight:44,paddingVertical:3},
                keyFocus===tab.id ? ({
                  borderRadius:13,outline:'2px solid '+activeInk,outlineOffset:-3,
                } as object):null]}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={tab.label}
              {...(Platform.OS==='web'?{
                tabIndex:selected?0:-1,
                'aria-selected':selected,
                ref:(node:View|null)=>{if(node)tabRefs.current.set(tab.id,node);else tabRefs.current.delete(tab.id);},
                onKeyDown:(event:React.KeyboardEvent)=>webArrow(event,i),
                onFocus:(event:Parameters<NonNullable<PressableProps['onFocus']>>[0])=>{
                  const element=event.currentTarget as unknown as HTMLElement;
                  if(element?.matches?.(':focus-visible'))setKeyFocus(tab.id);
                },
                onBlur:()=>setKeyFocus(old=>old===tab.id?undefined:old),
              }:{})}
            >
              <Animated.View style={{ transform: [{ scale: still ? 1 : pops[i] ?? 1 }] }}>
                {tab.isBrandMark ? (
                  <HolySicMarkIcon size={23} color={tint} filled={selected} />
                ) : (
                  <Ionicons name={selected ? tab.iconActive : tab.icon} size={22} color={tint} />
                )}
              </Animated.View>
              {labels && (
                <Text
                  numberOfLines={2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  style={[
                    styles.tabLabel,
                    slot > 0 && slot < 82 && { fontSize: 10, letterSpacing: -0.2 },
                    { color: tint },
                    fontFamily ? { fontFamily } : null,
                    selected && { fontWeight: '800' },
                  ]}
                >
                  {tab.label}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
  </>;
  const frame=[styles.tabBar,!labels&&{paddingVertical:3},compact&&{marginLeft:1,marginRight:8}];
  // The dock used to blur the scrolling screen twice. A joined bottom rail
  // now shares the MiniPlayer edge and stays opaque. Standalone and capsule
  // still follow the chosen glass treatment.
  // Keep the interactive subtree stable when the keyboard, a rotation or
  // the first audio track changes the dock shape. Only swap the background.
  return <View testID={joined?'joined-tab-rail':undefined} style={[frame,joined&&[
    styles.joined,{marginHorizontal:sideInset,backgroundColor:base,borderColor:miniDockEdge()}
  ]]}>
    {!joined&&<View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <GlassSurface intensity={58} tintColor={UI.shade(14,14,20,.84)}
        style={[StyleSheet.absoluteFill,styles.standaloneBackdrop]}><View/></GlassSurface>
    </View>}
    {contents}
  </View>;
}

/** Settings › Dock visualizer: a quiet spectrum (or a light that breathes with the bass) inside
 *  the tab bar. Still while the full player is open or the app is in the background. */
const DockVisualizer: React.FC<{ kind: 'bars' | 'glow'; still:boolean }> = ({ kind, still }) => {
  const { palette, isPlaying, isPlayerOpen } = useHolySic();
  const appActive = useAppActive();
  const live = appActive && !isPlayerOpen && !still;
  const bars = useSpectrumBars(kind === 'bars' ? 22 : 0, live && kind === 'bars', isPlaying, 30);
  const energy = useAmbientEnergy(live && kind === 'glow', true, isPlaying);
  const glow = live ? energy.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.9] }) : .35;
  const scheme = UI.scheme === 'light';
  return (
    <View pointerEvents="none" testID="dock-light" style={styles.vizClip}>
      {kind === 'bars' ? (
        <SpectrumBars
          values={bars}
          colors={[palette.accent]}
          variant="bars"
          opacity={scheme ? 0.2 : 0.24}
          gap={3}
          style={styles.vizBars}
        />
      ) : (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: glow }]}>
          <LinearGradient
            colors={[withAlpha(palette.accent, 0.42), withAlpha(palette.accent, 0)]}
            locations={[0, 1]}
            start={{ x: 0.5, y: 1 }}
            end={{ x: 0.5, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.vizEdge, { backgroundColor: palette.accent }]} />
        </Animated.View>
      )}
    </View>
  );
};

const styles = themedSheet(() => ({
  vizClip: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 24,
    overflow: 'hidden',
  },
  // the bars rise from the bar's floor and stop well below its top edge: they never reach up to
  // the mini player's title just above
  vizBars: { position: 'absolute', left: 18, right: 18, top: 24, bottom: 0 },
  vizEdge: {
    position: 'absolute',
    left: '18%',
    right: '18%',
    bottom: 0,
    height: 2,
    borderRadius: 2,
    opacity: 0.85,
  },
  tabItemCompact: { minHeight:44, paddingVertical:11 },
  tabBar: {
    marginHorizontal: 10,
    borderRadius: 24,
    paddingVertical: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  standaloneBackdrop:{borderRadius:24},
  activePill:{position:'absolute',top:2,bottom:2,borderWidth:StyleSheet.hairlineWidth,
    borderRadius:20,shadowColor:'#000',shadowOpacity:.12,shadowRadius:8,shadowOffset:{width:0,height:3},
    elevation:2},
  joined:{paddingVertical:3,borderWidth:StyleSheet.hairlineWidth,borderTopWidth:0,
    borderTopLeftRadius:0,borderTopRightRadius:0,borderBottomLeftRadius:20,borderBottomRightRadius:20,
    overflow:'hidden'},
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
  },
  tabLabel: {
    textAlign: 'center',
    maxWidth: '100%',
    fontSize: 10.5,
    fontWeight: '600',
  },
}));
