// A page sheet (iOS card that slides up, swipe down to close) with the app's standard header:
// close button · title + subtitle · optional action on the right. Every "manage …" screen opened
// from Settings uses it, so they all look and close the same way.

import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from './Tap';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { ToastHere } from '../overlay/ToastPill';

export const SheetModal: React.FC<{
  visible: boolean;
  still?: boolean;
  /** A short overlay for the fullscreen player's time/lyric finder. */
  peek?:'brief'|'controls'|'roomy'|'contents';
  /** Hardware Back / Escape may close a nested view first. The close button always dismisses. */
  onBackRequest?: () => void;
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
  /** A nested sheet can use a Back affordance instead of dismissing its parent. */
  closeButton?: {testID?:string;back?:boolean;ref?:React.Ref<View>};
  /** false = ignore the iOS swipe-down / back request right now (e.g. while dragging a row:
   *  UIKit reads the drag as an attempt to dismiss the sheet) */
  canGestureClose?: () => boolean;
  children: React.ReactNode;
}> = ({
  visible,
  still,
  peek,
  onClose,
  onBackRequest,
  title,
  wrapTitle,
  subtitle,
  headerContent,
  fontFamily,
  action,
  closeLabel,
  closeButton,
  canGestureClose,
  children,
}) => {
  const insets = useSafeAreaInsets();
  // UIKit can promote pageSheet to full screen on rotation. Obtain its
  // own safe edges rather than reusing the window behind the presentation.
  const Provider=Platform.OS==='ios'?SafeAreaProvider:React.Fragment;
  const content=(
      <SafeAreaView edges={{left:'additive',right:'additive',top:peek?'off':'maximum',bottom:peek==='contents'?'maximum':'off'}}
        style={[
          styles.root,
          {
            // a page sheet sits below the status bar on iOS; full screen elsewhere
            paddingTop: peek || Platform.OS === 'ios' ? 14 : Math.max(14, insets.top + 6),
          },
        ]}
      >
        {headerContent ?? <View style={styles.header}>
          <Tap
            ref={closeButton?.ref}
            testID={closeButton?.testID}
            onPress={onClose}
            style={styles.iconTarget}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
          >
            <View style={styles.iconBtn}><Ionicons name={closeButton?.back?'chevron-back':'chevron-down'} size={22} color={UI.text} /></View>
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
      </SafeAreaView>
  );
  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={visible}
      animationType={still ? "none" : "slide"}
      presentationStyle={peek?'overFullScreen':'pageSheet'}
      transparent={!!peek}
      onRequestClose={() => {
        if (!canGestureClose || canGestureClose()) (onBackRequest??onClose)();
      }}
    >
      <Provider>
      {peek?<PeekFrame size={peek} close={onClose}>{content}</PeekFrame>:content}
      <ToastHere visible={visible} />
      </Provider>
    </Modal>
  );
};

// Resize the paper, not the audio/video stage. A short landscape screen
// still gets nearly the full safe height instead of a cropped half-sheet.
function PeekFrame({children,close,size}:{children:React.ReactNode;close:()=>void;size:'brief'|'controls'|'roomy'|'contents'}){
  const {height}=useWindowDimensions();
  const brief=size==='brief';
  const fit=size==='contents';
  const controls=size==='controls';
  const h=height<450?Math.max(160,height-12):
    Math.min(brief?416:controls?390:fit?630:570,Math.round(height*(brief ? .56 : fit ? .82 : .72)));
  return <KeyboardAvoidingView testID="playback-sheet-peek" behavior={Platform.OS==='ios'?'padding':undefined} style={styles.peekFrame}>
    <Pressable style={StyleSheet.absoluteFill} accessible={false} focusable={false} onPress={close}/>
    <View testID="playback-peek-card" accessibilityViewIsModal style={[styles.peekCard,fit?{maxHeight:h}:{height:h}]}>{children}</View>
  </KeyboardAvoidingView>;
}

const styles = themedSheet(() => ({
  root: { flex: 1, backgroundColor: UI.surface('#0A0A0F') },
  contents:{flex:0,flexShrink:1},
  peekFrame:{flex:1,justifyContent:'flex-end',alignItems:'center',backgroundColor:'rgba(0,0,0,.32)'},
  peekCard:{flexShrink:1,width:'100%',maxWidth:640,overflow:'hidden',
    borderTopLeftRadius:20,borderTopRightRadius:20,borderColor:UI.fg(.14),borderTopWidth:1,
    backgroundColor:UI.surface('#0A0A0F')},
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
