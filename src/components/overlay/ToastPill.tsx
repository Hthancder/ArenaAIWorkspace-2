// The app's toast pill, and <ToastHere/> for sheets: every iOS Modal is its own view controller,
// so a toast drawn by the layer underneath is hidden behind an open sheet — buttons there looked
// dead ("Tối đa 4 lối tắt" never showed). A sheet that renders <ToastHere visible/> as its last
// child takes the toast while it is the top-most sheet.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { GlassSurface } from '../GlassSurface';
import { T as UI, themedSheet } from '../../theme/ui';
import {
  ToastStore,
  useToastHost,
  useToastNotice,
} from '../../services/ui/toastStore';

/** Put as the LAST child inside a sheet's <Modal>: the toast shows on top of the sheet */
export const ToastHere: React.FC<{ visible: boolean }> = ({ visible }) =>
  useToastHost(visible) ? <ToastPill /> : null;

/** The app's toast, drawn in whichever layer is on top (it used to hide behind open modals).
 *  Drops in from the top with a spring and lifts away when it ends, like an iOS banner. */
export const ToastPill: React.FC = () => {
  const { palette, ambient } = useHolySic();
  const notice = useToastNotice();
  const insets = useSafeAreaInsets();
  // Retain the label for exit motion, never the previous tap handler.
  const [closing,setClosing] = useState('');
  const v = useRef(new Animated.Value(0)).current;
  const still = ambient.reduceMotion || ambient.lowPower;
  const message = notice?.text;
  useEffect(() => {
    if (message) {
      setClosing(message);
      if (still) v.setValue(1);
      else {
        v.setValue(0);
        Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 9 }).start();
      }
    } else if (still) {
      setClosing('');
      v.setValue(0);
    } else {
      Animated.timing(v, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => finished && setClosing(''));
    }
    return () => v.stopAnimation();
  }, [message, v, still]);
  const shown = message || closing;
  const act = notice?.action;
  if (!shown) return null;
  const bad = /lỗi|không thể|thất bại|error|fail|couldn|can.t/i.test(shown);
  return (
    <Animated.View
      accessible={false}
      accessibilityElementsHidden={!notice}
      importantForAccessibility={notice ? 'auto' : 'no-hide-descendants'}
      pointerEvents={notice ? 'box-none' : 'none'}
      accessibilityLiveRegion="polite"
      style={[
        styles.toastWrap,
        {
          top: Math.max(insets.top + 12, 22),
          opacity: v,
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-28, 0] }) },
            { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
          ],
        },
      ]}
    >
      <GlassSurface
        intensity={75}
        tintColor={UI.shade(22, 22, 32, 0.92)}
        style={[styles.toastPill, act && {paddingVertical: 3}, { borderColor: palette.accent + '44' }]}
      >
        {/* tap the message to dismiss early; the action (e.g. Undo) is its own button */}
        <Pressable
          disabled={!notice}
          onPress={() => notice && ToastStore.dismiss(notice)}
          accessibilityRole="button"
          accessibilityLabel={shown}
          style={styles.toastMsg}
        >
          <Ionicons
            name={bad ? 'alert-circle' : 'checkmark-circle'}
            size={16}
            color={bad ? '#FBBF24' : palette.accent}
          />
          <Text style={styles.toastText}>{shown}</Text>
        </Pressable>
        {notice && act && (
          <Pressable
            onPress={() => ToastStore.perform(notice)}
            accessibilityRole="button"
            accessibilityLabel={act.label}
            style={({ pressed }) => [styles.toastAction, pressed && { opacity: 0.6 }]}
          >
            <Text style={[styles.toastActionText, { color: palette.accent }]}>{act.label}</Text>
          </Pressable>
        )}
      </GlassSurface>
    </Animated.View>
  );
};

const styles = themedSheet(() => ({
  toastWrap: { position: 'absolute', left: 20, right: 20, alignItems: 'center', zIndex: 999 },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 99,
    borderWidth: 1,
  },
  toastMsg: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  toastText: { color: UI.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  toastAction: {
    minHeight: 44, minWidth: 44, maxWidth: '44%', justifyContent: 'center',
    marginLeft: 4,
    paddingLeft: 10,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: UI.fg(0.25),
  },
  toastActionText: { fontSize: 13, fontWeight: '800' },
}));
