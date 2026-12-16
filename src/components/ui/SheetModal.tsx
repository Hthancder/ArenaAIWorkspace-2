// A page sheet (iOS card that slides up, swipe down to close) with the app's standard header:
// close button · title + subtitle · optional action on the right. Every "manage …" screen opened
// from Settings uses it, so they all look and close the same way.

import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from './Tap';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { ToastHere } from '../overlay/ToastPill';

export const SheetModal: React.FC<{
  visible: boolean;
  still?: boolean;
  onClose: () => void;
  title: string;
  wrapTitle?: boolean;
  subtitle?: string;
  /** Fully labelled alternative header; other sheets retain their default header. */
  headerContent?: React.ReactNode;
  fontFamily?: string;
  /** right side of the header (a text button, a menu…) */
  action?: React.ReactNode;
  closeLabel: string;
  /** false = ignore the iOS swipe-down / back request right now (e.g. while dragging a row:
   *  UIKit reads the drag as an attempt to dismiss the sheet) */
  canGestureClose?: () => boolean;
  children: React.ReactNode;
}> = ({
  visible,
  still,
  onClose,
  title,
  wrapTitle,
  subtitle,
  headerContent,
  fontFamily,
  action,
  closeLabel,
  canGestureClose,
  children,
}) => {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={visible}
      animationType={still ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (!canGestureClose || canGestureClose()) onClose();
      }}
    >
      <View
        style={[
          styles.root,
          {
            // a page sheet sits below the status bar on iOS; full screen elsewhere
            paddingTop: Platform.OS === 'ios' ? 14 : Math.max(14, insets.top + 6),
          },
        ]}
      >
        {headerContent ?? <View style={styles.header}>
          <Tap
            onPress={onClose}
            style={styles.iconTarget}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
          >
            <View style={styles.iconBtn}><Ionicons name="chevron-down" size={22} color={UI.text} /></View>
          </Tap>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, wrapTitle && { fontSize: 19 }, fontFamily ? { fontFamily } : null]} numberOfLines={wrapTitle ? 2 : 1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.sub} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {action}
        </View>}
        {children}
      </View>
      <ToastHere visible={visible} />
    </Modal>
  );
};

const styles = themedSheet(() => ({
  root: { flex: 1, backgroundColor: UI.surface('#0A0A0F') },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  // Keep the 36-point visual and hitSlop but give web a real 44-point button.
  iconTarget: { width: 44, height: 44, margin: -4, alignItems: 'center', justifyContent: 'center' },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: UI.fg(0.08),
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: UI.text, fontSize: 21, fontWeight: '800' },
  sub: { color: UI.text2, fontSize: 13, marginTop: 2 },
}));
