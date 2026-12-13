import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TextStyle, View } from 'react-native';
import { PlaybackClock } from '../../services/audio/playbackClock';
import { singingVoices, toneOf, type LineTransition, type WordMotion } from '../../services/lyrics/lyricStyle';

export const LyricTime = React.createContext<Pick<typeof PlaybackClock, 'now' | 'rate' | 'subscribe'>>(PlaybackClock);
export const QuietLyrics = React.createContext(false);

const shapes = {
  acute: [0, -0.13, -0.27, -0.15, 0],
  grave: [-0.15, -0.03, 0.17, 0.1, 0],
  hook: [0, 0.16, 0.2, -0.18, 0],
  tilde: [0, -0.21, 0.12, -0.18, 0],
  dot: [0, 0.04, 0.21, -0.05, 0],
  level: [0, -0.03, -0.03, -0.01, 0],
};

type WordProps = {
  effect: WordMotion;
  text: string;
  start: number;
  end: number;
  offset: number;
  playing: boolean;
  accent: string;
  style: TextStyle;
};

// Only the current syllable gets masks and a driver. Each copy uses the full shaped text,
// so a slice can never separate a diacritic, a joined glyph or a surrogate pair.
export const MovingWord = React.memo(function MovingWord({
  effect, text, start, end, offset, playing, accent, style,
}: WordProps) {
  const clock = React.useContext(LyricTime);
  const [width, setWidth] = useState(0);
  const span = Math.min(1.8, Math.max(0.14, end - start));
  const progress = () => Math.max(0, Math.min(1, (clock.now(playing) - offset - start + 0.08) / span));
  const [p] = useState(() => new Animated.Value(progress()));
  useEffect(() => {
    let anchor = 0;
    let rate = clock.rate();
    const sync = (force: boolean) => {
      const phase = progress();
      const now = Date.now();
      const expected = playing ? (now - anchor) * rate / (1000 * span) : anchor;
      if (!force && rate === clock.rate() && Math.abs(Math.min(1, expected) - phase) < 0.1) return;
      rate = clock.rate();
      anchor = playing ? now - phase * span * 1000 / rate : phase;
      p.stopAnimation();
      p.setValue(phase);
      if (playing && phase < 1) {
        Animated.timing(p, {toValue: 1, duration: (1 - phase) * span * 1000 / rate,
          easing: Easing.linear, useNativeDriver: true, isInteraction: false}).start();
      }
    };
    sync(true);
    const off = clock.subscribe(() => sync(false));
    return () => { off(); p.stopAnimation(); };
  }, [clock, playing, offset, start, span, p]);

  const size = style.fontSize || 25;
  const curve = (...values: number[]) => p.interpolate({
    inputRange: values.map((_, i) => i / (values.length - 1)), outputRange: values,
  });
  const main = [style, styles.white];
  if (effect === 'tonal') {
    const tone = toneOf(text);
    return <Animated.Text style={[main, {
      transform: [
        {translateY: curve(...shapes[tone].map(y => y * size))},
        {translateX: tone === 'level' ? curve(-3, 2, 0) : 0},
        {scaleY: tone === 'dot' ? curve(1, 0.78, 1.04, 1) : curve(1, 1.08, 1)},
      ],
    }]}>{text}</Animated.Text>;
  }
  if (effect === 'echo') {
    return <View>
      {(span > 0.6 ? [2,1] : [1]).map(n =>
        <Animated.Text accessible={false} key={n} style={[style, styles.copy, {
          color: accent, opacity: n === 2 ? curve(0, 0, 0.31, 0.14, 0) : curve(0, 0.58, 0.25, 0.06, 0),
          transform: [{translateY: curve(0, -size * 0.3 * n)}, {scale: curve(1, 1 + 0.14 * n)}],
        }]}>{text}</Animated.Text>)}
      <Text style={main}>{text}</Text>
    </View>;
  }
  // Reveal a stationary glyph through a translated clip. All dimensions are measured
  // once, never animated. Offsets and opacity can run on the native driver.
  const movingClip = (from: number, to: number, length: number) => {
    const x = curve(from, from + (to - from) * 0.19, from + (to - from) * 0.52, from + (to - from) * 0.84, to);
    return <Animated.View key={from} accessible={false} style={[styles.clip, {
      width: length, transform: [{translateX: x}],
      borderRadius: size * 0.28,
      backgroundColor: 'rgba(255,255,255,0.13)',
    }]}>
      <Animated.View style={{width, transform: [{translateX: Animated.multiply(x, -1)}]}}>
        <Animated.Text accessible={false} style={[main, {
          textShadowColor: accent, textShadowRadius: 5,
          transform: [{scaleY: curve(1, 1.22, 1)}, {skewX: '-6deg'}],
        }]}>{text}</Animated.Text>
      </Animated.View>
    </Animated.View>;
  };
  const band = Math.min(width * 0.64, size * 0.89);
  return <View style={effect === 'glass' ? styles.crop : undefined}>
    <Animated.Text onLayout={e => setWidth(Math.ceil(e.nativeEvent.layout.width))}
      style={[main, effect === 'ink' && {color:accent, opacity:curve(0.45, 0.85, 1)},
        effect === 'silk' && width > 0 && {opacity:0}]}>{text}</Animated.Text>
    {width > 0 && effect === 'glass' && movingClip(-band, width, band)}
    {width > 0 && effect === 'ink' && <View style={[StyleSheet.absoluteFill, styles.crop]}>
      {[-1, 1].map(side => {
        const half = width / 2;
        const edge = side < 0 ? 0 : half;
        const shift = curve(-side * half, -side * half * 0.26, 0);
        return <View key={side} style={[styles.clip, {left:edge, width:half}]}>
          <Animated.View style={[styles.clip, {
            width:half, transform:[{translateX:shift}],
            borderTopLeftRadius:side < 0 ? size/2 : 0,
            borderBottomRightRadius:side > 0 ? size/2 : 0,
          }]}>
            <Animated.Text accessible={false} style={[main, {
              width, left:-edge, textShadowColor:accent, textShadowRadius:4,
              transform:[{translateX:Animated.multiply(shift,-1)}],
            }]}>{text}</Animated.Text>
          </Animated.View>
        </View>;
      })}
    </View>}
    {width > 0 && effect === 'silk' && [0, 1, 2, 3, 4, 5].map(i => {
      const w = width / 6;
      const waves = [0, -0.05, -0.12, -0.14, -0.08, 0, 0.03, 0, 0, 0, 0, 0, 0];
      const y = curve(...waves.map((_, j) => (waves[j - i] ?? 0) * size));
      return <Animated.View key={i} style={[styles.clip, {left: w*i, width:w+0.4, transform:[{translateY:y}]}]}>
        <Text accessible={false} style={[main, {width, left:-w*i, textShadowColor:accent, textShadowRadius:4}]}>{text}</Text>
      </Animated.View>;
    })}
  </View>;
});

export function LineMotion({mode, distance, children, duration = 320, step, preview}: {
  mode: LineTransition; distance?: number; children: React.ReactNode; duration?: number; step?: number; preview?: boolean;
}) {
  if (distance === undefined) return <View>{children}</View>;
  return <NearbyLine mode={mode} distance={distance} duration={duration} step={step} preview={preview}>
    {children}
  </NearbyLine>;
}

function NearbyLine({mode, distance, children, duration, step, preview}: {
  mode: LineTransition; distance: number; children: React.ReactNode; duration: number;
  step?: number; preview?: boolean;
}) {
  const [p] = useState(() => new Animated.Value(1));
  const position = step === undefined ? distance : -step;
  const prev = useRef<number | undefined>(preview && distance === 0 ? 1 : undefined);
  React.useLayoutEffect(() => {
    const old = prev.current;
    prev.current = position;
    if (mode === 'none' || distance === undefined || old === undefined ||
        position === undefined || old - position !== 1 ||
        (mode !== 'cascade' && distance !== 0 && distance !== -1 && !(mode === 'spring' && distance === 1))) {
      p.setValue(1);
      return;
    }
    p.setValue(0);
    const movement = Animated.timing(p, {
      toValue: 1, duration, delay: mode === 'cascade' ? Math.max(0, distance) * Math.min(22, duration * 0.07) : 0,
      useNativeDriver: true, isInteraction: false, easing: mode === 'spring' ? Easing.linear : Easing.out(Easing.quad),
    });
    movement.start();
    return () => movement.stop();
  }, [distance, position, mode, duration, p]);
  const style = useMemo(() => {
    if (distance === undefined || mode === 'none') return undefined;
    const interp = (...outputRange: number[]) => p.interpolate({
      inputRange:outputRange.map((_, i) => i/(outputRange.length-1)), outputRange,
    });
    const past = distance < 0;
    switch (mode) {
      case 'cascade': return {transform:[{translateY:interp(0, Math.min(15, 4 * (distance + 1)), 2, 0)}]};
      case 'spring': return {transform:[{translateY:interp(0, past ? -3 : distance === 0 ? 10 : 4, -3, 1, 0)}]};
      case 'horizon': return {transform:[{perspective:540}, {rotateX:p.interpolate({
        inputRange:[0,1], outputRange:[past ? '15deg' : '-34deg','0deg']})},
        {scale:interp(past ? 1.06 : 0.87, 0.99, 1)}]};
      case 'cinema': return {opacity:past ? 1 : interp(0.62,0.94,1),
        transform:[{scaleX:past ? interp(1,1.035,1) : interp(1.055,1.015,1)}]};
      case 'cross': return {opacity:past ? 1 : interp(0.68,1,1),
        transform:[{translateX:past ? interp(0,-5,0) : interp(8,1,0)}]};
    }
  }, [distance, mode, p]);
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  white:{color:'#fff',textAlign:'left'},
  copy:{position:'absolute',left:0,top:0},
  clip:{position:'absolute',top:0,bottom:0,left:0,overflow:'hidden'},
  crop:{overflow:'hidden'},
});

// Only subscribe while a previous voice is still singing. The nearest end, not a
// frame loop, wakes the list. Seeking within the same line also restores overlaps.
export function useSingingVoices(
  layout: ReturnType<typeof import('../../services/lyrics/lyricStyle').vocalLayout>,
  index: number, offset: number, playing: boolean, visible: boolean
) {
  const [,refresh] = useState(0);
  const previous = layout.overlaps[index];
  useEffect(() => {
    if (!visible || !previous?.length) return;
    let timer: ReturnType<typeof setTimeout>;
    let active = singingVoices(layout, index, PlaybackClock.now(playing) - offset).join(',');
    function update() {
      clearTimeout(timer);
      const at = PlaybackClock.now(playing) - offset;
      const remaining = singingVoices(layout, index, at);
      const key = remaining.join(',');
      if (active !== key) { active = key; refresh(n => n + 1); }
      if (!playing || !remaining.length) return;
      const next = Math.min(...remaining.map(i => layout.ends[i]));
      timer = setTimeout(update, Math.max(20, (next - at) * 1000 / PlaybackClock.rate()));
    }
    const off = PlaybackClock.subscribe(update);
    update();
    return () => {clearTimeout(timer); off();};
  }, [previous, index, layout, offset, playing, visible]);
  const now = PlaybackClock.now(playing) - offset;
  return visible ? singingVoices(layout, index, now) : [index];
}
