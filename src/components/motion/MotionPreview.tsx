// Settings › Depth & motion. A real sample of the cover effect, not a new
// control. When the picture can't respond there is no reason to hold motion.
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI } from '../../theme/ui';
import { ArtworkImage, useArtworkUri } from '../ArtworkImage';
import { useAmbientColors } from '../ambient/AmbientLight';
import { TiltCard, useTilt } from './TiltLayers';

const SIZE = 88;

function canHover() {
  return Platform.OS !== 'web' || typeof window === 'undefined' ||
    (window.matchMedia?.('(any-hover: hover)').matches ?? true);
}

export const MotionPreview: React.FC<{ cover: boolean; edge?: boolean }> = ({
  cover,
  edge = true,
}) => {
  const { currentTrack, palette, prefs, ambient, activeTab, isPlayerOpen } = useHolySic();
  const vi = prefs.language === 'vi';
  const anchor = useRef<View>(null);
  const [seen, setSeen] = useState(Platform.OS !== 'web');
  const [hover, setHover] = useState(canHover);
  // Web only: a preview scrolled out of view should no longer keep the
  // global pointer running. Native still follows its page/foreground gates.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = anchor.current as unknown as Element | null;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const watcher = new IntersectionObserver(([entry]) => {
      setSeen(entry.isIntersecting && entry.intersectionRatio >= 0.2);
    }, { threshold: [0, 0.2] });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const media = window.matchMedia?.('(any-hover: hover)');
    if (!media) return;
    const changed = () => setHover(media.matches);
    changed();
    media.addEventListener?.('change', changed);
    return () => media.removeEventListener?.('change', changed);
  }, []);

  const off = prefs.motionFx === 'off';
  const enabled = !off && !ambient.reduceMotion && !ambient.lowPower && cover && hover;
  const tilt = useTilt(enabled && seen && activeTab === 'settings' && !isPlayerOpen);
  const uri = useArtworkUri(currentTrack?.artworkUrl, currentTrack?.id,currentTrack??undefined);
  const amb = useAmbientColors();
  const title = vi ? 'Xem trước bìa nghiêng' : 'Cover motion preview';
  const hint = off ? (vi ? 'Chuyển động đang tắt.' : 'Motion is off.')
    : ambient.reduceMotion ? (vi ? 'Giữ yên theo “Giảm chuyển động”.' : 'Still because Reduce Motion is on.')
    : ambient.lowPower ? (vi ? 'Giữ yên để tiết kiệm pin.' : 'Still to save battery.')
    : !cover ? (vi ? 'Bìa nghiêng 3D đang tắt.' : '3D cover motion is off.')
    : !hover ? (vi ? 'Cần chuột để xem chuyển động trên web.' : 'Use a mouse to preview motion on the web.')
    : Platform.OS === 'web' ? (vi ? 'Di chuột để thử nghiêng bìa.' : 'Move the mouse to tilt the cover.')
    : (vi ? 'Nghiêng máy để thử.' : 'Tilt your phone to try.');
  return (
    <View testID="motion-preview" style={styles.wrap}>
      <View ref={anchor} testID="motion-preview-art" style={styles.art}
        pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <TiltCard on={tilt.on} maxDeg={11} float={3} depth={edge ? 4 : 0} radius={15} crisp glass={amb.corners}>
          <View style={styles.card}>
            {uri ? <ArtworkImage trackId={currentTrack?.id} recording={currentTrack??undefined}
              source={{ uri }} fallbackSeed={currentTrack?.title} style={StyleSheet.absoluteFill}/>
              : <LinearGradient colors={[palette.accent, '#2a213c', '#0e0c18']}
                start={{ x: 0, y: .1 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill}/>}
          </View>
        </TiltCard>
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: UI.text }]}>{title}</Text>
        <Text testID="motion-preview-status" accessibilityLiveRegion="polite" style={[styles.hint, { color: UI.text2 }]}>
          {hint}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { minHeight: 112, flexDirection: 'row', gap: 14, alignItems: 'center', paddingVertical: 13, paddingHorizontal: 9 },
  art: { width: SIZE, height: SIZE },
  card: {
    width: SIZE, height: SIZE, borderRadius: 15, overflow: 'hidden', backgroundColor: '#191922',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)',
  },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 14.5, fontWeight: '700' },
  hint: { marginTop: 4, fontSize: 12.5, fontWeight: '500' },
});
