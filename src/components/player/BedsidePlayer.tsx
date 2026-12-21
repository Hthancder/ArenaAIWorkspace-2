// HolySic Bedside Nightstand Clock Player — Ported from BedsideClockFace & BedsideNightTint in PreferenceKeys.kt (Mochy Music)

import { Ionicons } from '@expo/vector-icons';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Tap } from '../ui/Tap';
import { ArtworkImage } from '../ArtworkImage';
import { BedsideClockFace, BedsideNightTint } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { useHoldSeek } from '../../hooks/useHoldSeek';
import { useActiveLyricIndex } from '../../services/lyrics/lyricClock';
import { useOnScreen } from '../../services/appActivity';

/** `wide`: the phone lies sideways (StandBy-like) — the clock and the music side by side */
/**
 * `minimal` (the player's ◐): the nightstand goes quieter still — the tiles lose their cards,
 * the date drops its tag, the cover thumbnail steps out and the tint switch becomes a lone moon.
 * Clock, song, the running lyric line and the three buttons all stay.
 */
export const BedsideClockView: React.FC<{ wide?: boolean; minimal?: boolean; finale?:React.ReactNode }> = ({
  finale,
  wide = false,
  minimal = false,
}) => {
  // the nightstand clock keeps the screen on (released when the style or player closes)
  useEffect(() => {
    activateKeepAwakeAsync('holysic-bedside').catch(() => {});
    return () => {
      deactivateKeepAwake('holysic-bedside').catch(() => {});
    };
  }, []);
  const {
    currentTrack,
    isPlaying,
    togglePlay,
    playNext,
    playPrevious,
    lyrics,
    darkPalette: palette,
    prefs,
    updatePrefs,
    haptic,
    seekBy, queuePlaybackToken, isPlayerOpen,
  } = useHolySic();
  const activeLyricIndex = useActiveLyricIndex();
  const vi = prefs.language === 'vi';
  const { width: winW } = useWindowDimensions();
  const ff = useHoldSeek(seekBy, 1, queuePlaybackToken, isPlayerOpen && !!currentTrack);
  const rw = useHoldSeek(seekBy, -1, queuePlaybackToken, isPlayerOpen && !!currentTrack);

  const [now, setNow] = useState(() => new Date());

  // only hours:minutes are shown, so wake exactly on each minute boundary (not every second),
  // and not at all while the app is in the background; resync on return
  const active = useOnScreen();
  useEffect(() => {
    if (!active) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const d = new Date();
      setNow(d);
      t = setTimeout(tick, 60000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 20);
    };
    tick();
    return () => clearTimeout(t);
  }, [active]);

  if (!currentTrack) return null;

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const dateLabel = now.toLocaleDateString(prefs.language === 'vi' ? 'vi-VN' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  // StandBy at night (22:00–6:00): softer, and a white clock turns warm so it doesn't glare
  const hour = now.getHours();
  const standbyNight = !!prefs.standbyPrevStyle && (hour >= 22 || hour < 6);
  const tintColor =
    prefs.bedsideNightTint === 'ORANGE' || (standbyNight && prefs.bedsideNightTint === 'OFF')
      ? '#FF8A3D'
      : prefs.bedsideNightTint === 'COVER'
        ? palette.accent
        : '#F4F4F8';

  const cycleTint = () => {
    haptic('selection');
    const order: BedsideNightTint[] = ['ORANGE', 'COVER', 'OFF'];
    const next = order[(order.indexOf(prefs.bedsideNightTint) + 1) % order.length];
    updatePrefs({ bedsideNightTint: next });
  };

  const cycleFace = () => {
    haptic('selection');
    const order: BedsideClockFace[] = ['BIG', 'STACKED', 'COVER'];
    const next = order[(order.indexOf(prefs.bedsideClockFace) + 1) % order.length];
    updatePrefs({ bedsideClockFace: next });
  };

  const activeLyric = lyrics && activeLyricIndex >= 0 ? lyrics.lines[activeLyricIndex]?.text : null;

  return (
    <View
      style={[styles.container, wide && styles.containerWide, standbyNight && { opacity: 0.72 }]}
    >
      {/* Clock Tile */}
      <Tap
        onPress={cycleFace}
        accessibilityRole="button"
        accessibilityLabel={vi ? 'Đổi mặt đồng hồ' : 'Change clock face'}
        style={[styles.clockTile, wide && styles.clockTileWide, minimal && styles.tileBare]}
      >
        {prefs.bedsideClockFace === 'STACKED' ? (
          <View style={{ alignItems: 'center' }}>
            <Text style={[styles.stackedDigits, { color: tintColor }]}>{hh}</Text>
            <Text style={[styles.stackedDigits, { color: tintColor, marginTop: -18 }]}>{mm}</Text>
          </View>
        ) : wide ? (
          <View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.bigDigits,
                styles.bigDigitsWide,
                // the tile is ~45 % of the screen: the digits follow its width
                { color: tintColor, fontSize: Math.round(Math.min(112, winW * 0.125)) },
              ]}
            >
              {hh}:{mm}
            </Text>
          </View>
        ) : (
          <Text style={[styles.bigDigits, { color: tintColor }]}>
            {hh}:{mm}
          </Text>
        )}
        <Text style={[styles.dateSub, { color: tintColor + 'AA' }]}>
          {dateLabel.toUpperCase()}
          {minimal ? '' : ' · NIGHTSTAND OLED'}
        </Text>
      </Tap>

      {/* Quiet Music Tile */}
      <View
        style={[
          styles.musicTile,
          wide && styles.musicTileWide,
          { borderColor: tintColor + '28' },
          minimal && styles.tileBare,
        ]}
      >
        <View style={[styles.musicHeader, minimal && styles.musicHeaderBare]}>
          {!minimal && (
            <View style={[styles.miniArt,{overflow:'hidden'}]}>
              <ArtworkImage trackId={currentTrack.id} source={{uri:currentTrack.artworkUrl}} fallbackSeed={currentTrack.title}
                style={StyleSheet.absoluteFill}/>
              {finale}
            </View>
          )}
          <View style={[{ flex: 1 }, minimal && { paddingHorizontal: 36 }]}>
            <Text
              numberOfLines={1}
              style={[styles.songTitle, minimal && styles.centered, { color: tintColor }]}
            >
              {currentTrack.title}
            </Text>
            <Text numberOfLines={1} style={[styles.songArtist, minimal && styles.centered]}>
              {currentTrack.artist}
            </Text>
          </View>
          <Tap
            onPress={cycleTint}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Đổi màu đèn ngủ' : 'Change night tint'}
            style={[styles.tintPill, minimal && styles.tintPillBare]}
            // minimal: the title sits centred under the clock; the moon keeps to the edge
          >
            <Ionicons name="moon" size={13} color={tintColor} />
            {!minimal && (
              <Text style={[styles.tintText, { color: tintColor }]}>{prefs.bedsideNightTint}</Text>
            )}
          </Tap>
        </View>

        {activeLyric && (
          <Text numberOfLines={2} style={[styles.nightLyric, { color: tintColor + 'CC' }]}>
            “{activeLyric}”
          </Text>
        )}

        <View style={styles.nightControls}>
          <Tap
            feedback="opacity"
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Bài trước' : 'Previous'}
            onPress={rw.guard(playPrevious)}
            onPressIn={rw.onPressIn} onLongPress={rw.onLongPress}
            onPressOut={rw.onPressOut}
            delayLongPress={rw.delayLongPress}
            style={styles.nightBtn}
          >
            <Ionicons name="play-skip-back" size={24} color={tintColor} />
          </Tap>
          <Tap
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? (vi ? 'Tạm dừng' : 'Pause') : vi ? 'Phát' : 'Play'}
            onPress={togglePlay}
            style={[styles.nightPlayCircle, { borderColor: tintColor }]}
          >
            <Ionicons
              name={isPlaying ? 'pause' : 'play'}
              size={26}
              color={tintColor}
              style={!isPlaying ? { marginLeft: 2 } : undefined}
            />
          </Tap>
          <Tap
            feedback="opacity"
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Bài tiếp' : 'Next'}
            onPress={ff.guard(playNext)}
            onPressIn={ff.onPressIn} onLongPress={ff.onLongPress}
            onPressOut={ff.onPressOut}
            delayLongPress={ff.delayLongPress}
            style={styles.nightBtn}
          >
            <Ionicons name="play-skip-forward" size={24} color={tintColor} />
          </Tap>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-around',
    paddingVertical: 12,
  },
  containerWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
    paddingVertical: 4,
  },
  // ◐ minimal: no card behind the clock or the song, just the light on black
  tileBare: { backgroundColor: 'transparent', borderColor: 'transparent' },
  tintPillBare: {
    backgroundColor: 'transparent',
    paddingHorizontal: 6,
    position: 'absolute',
    right: 0,
  },
  musicHeaderBare: { justifyContent: 'center' },
  centered: { textAlign: 'center' },
  clockTileWide: { flex: 1.25, paddingHorizontal: 12 },
  bigDigitsWide: { fontSize: 112, letterSpacing: -3 },
  musicTileWide: { flex: 1, justifyContent: 'center' },
  clockTile: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    borderRadius: 28,
    backgroundColor: 'rgba(8, 8, 12, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  bigDigits: {
    fontSize: 84,
    fontWeight: '800',
    letterSpacing: -2,
  },
  stackedDigits: {
    fontSize: 72,
    fontWeight: '900',
    letterSpacing: -1,
  },
  dateSub: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginTop: 6,
  },
  musicTile: {
    padding: 18,
    borderRadius: 26,
    backgroundColor: 'rgba(10, 10, 14, 0.9)',
    borderWidth: 1,
  },
  musicHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  miniArt: {
    width: 52,
    height: 52,
    borderRadius: 12,
    opacity: 0.9,
  },
  songTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  songArtist: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 13,
    marginTop: 2,
  },
  tintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  tintText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  nightLyric: {
    fontSize: 14,
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 14,
  },
  nightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 32,
    marginTop: 18,
  },
  nightBtn: {
    padding: 10,
  },
  nightPlayCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
