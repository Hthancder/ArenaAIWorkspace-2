import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { T as UI, themedSheet } from '../../theme/ui';
import {
  reloadWidgets,setWidgetSimple,
  widgetStatus,
  widgetSupported,
} from '../../services/widget/nowPlayingWidget';
import type { WidgetStatus } from '../../services/widget/nowPlayingWidget';
import { Tap } from '../ui/Tap';

export const WidgetDiagnostics: React.FC<{ vi: boolean }> = ({ vi }) => {
  const [status, setStatus] = useState<WidgetStatus | null>(null);
  const [modeError,setModeError]=useState(false);
  const [loading, setLoading] = useState(true);

  const check = useCallback(async (refresh = false) => {
    setLoading(true);
    if (refresh) {
      reloadWidgets();
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    try {
      setStatus(await widgetStatus());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  if (Platform.OS !== 'ios') return null;

  const hasBridge = widgetSupported();
  const extensionReady = status?.extensionEmbedded === true;
  const groupReady = status?.groupAvailable === true;
  const pinged = !!status?.lastPing;
  const color = !hasBridge
    ? UI.text2
    : !status || !extensionReady || !groupReady
      ? '#F87171'
      : pinged
        ? '#34D399'
        : '#FBBF24';
  const headline = loading
    ? vi
      ? 'Đang kiểm tra widget…'
      : 'Checking widgets…'
    : !hasBridge
      ? vi
        ? 'Bản cài này chưa có cầu nối widget'
        : 'Widget bridge is not in this install'
      : !status
        ? vi
          ? 'Chưa đọc được trạng thái widget'
          : 'Could not read widget status'
        : !extensionReady
          ? vi
            ? 'Thiếu phần mở rộng WidgetKit'
            : 'WidgetKit extension is missing'
          : !groupReady
            ? vi
              ? 'Widget chưa đọc được dữ liệu dùng chung'
              : 'Widget cannot read shared data'
            : pinged
              ? vi
                ? 'Widget đã chạy trên thiết bị này'
                : 'Widget has run on this device'
              : vi
                ? 'Đã cài, nhưng iOS chưa chạy widget'
                : 'Installed, but iOS has not run it yet';
  const explanation = loading
    ? vi
      ? 'Đang đọc trạng thái phần mở rộng và lần chạy gần nhất.'
      : 'Reading the extension and its last run.'
    : !hasBridge
      ? vi
        ? 'Expo Go không chứa WidgetKit. Hãy dùng bản iOS đã cài đầy đủ.'
        : 'Expo Go does not include WidgetKit. Use the installed iOS build.'
      : !status
        ? vi
          ? 'Hãy thử kiểm tra lại; nếu vẫn lỗi, đóng rồi mở lại Settings.'
          : 'Try checking again; if it keeps failing, close and reopen Settings.'
        : !extensionReady
          ? vi
            ? 'Bản cài có thể đã bị công cụ cài đặt lược bỏ phần mở rộng.'
            : 'The installer may have stripped the widget extension.'
          : !groupReady
            ? vi
              ? 'App Group không hoạt động nên widget không nhận được bài đang phát.'
              : 'The App Group is unavailable, so the widget cannot receive playback.'
            : pinged
              ? vi
                ? `Lần chạy gần nhất: ${new Date(status.lastPing! * 1000).toLocaleString(vi ? 'vi-VN' : 'en-US')} · ${status.pingFrom || 'WidgetKit'}. Nếu ô đen, hãy thử chế độ nhẹ.`
                : `Last run: ${new Date(status.lastPing! * 1000).toLocaleString('en-US')} · ${status.pingFrom || 'WidgetKit'}. Try lightweight mode for a blank tile.`
              : vi
                ? 'Thêm widget vào Màn hình chính trước. Nếu đã có mà vẫn đen, hãy xoá rồi thêm lại để iOS tạo ảnh xem trước mới.'
                : 'Add a widget to the Home Screen first. If one is already there and still black, remove and add it again to refresh its snapshot.';
  const placed = status?.placedCount;

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.icon}>
          <Ionicons name="apps-outline" size={17} color={color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{vi ? 'Widget màn hình chính' : 'Home Screen widgets'}</Text>
          <Text style={[styles.status, { color }]}>{headline}</Text>
        </View>
        {loading && <ActivityIndicator size="small" color={color} />}
      </View>
      <Text style={styles.description}>{explanation}</Text>
      {status && (
        <Text style={styles.detail}>
          {placed === undefined
            ? ''
            : vi
              ? `Đang đặt: ${placed} widget`
              : `Placed: ${placed} widget${placed === 1 ? '' : 's'}`}
          {status.osVersion ? `  ·  iOS ${status.osVersion}` : ''}
        </Text>
      )}
      {extensionReady && groupReady && status && <>
        <Text style={styles.detail}>{status.timelineAt
          ? (vi?'Lần đọc dữ liệu gần nhất · ':'Last data read · ')+new Date(status.timelineAt*1000).toLocaleString(vi?'vi-VN':'en-US')+
            (status.timelineHasSong?(vi?' · Có bài':' · Track received'):(vi?' · Chưa có bài':' · No track'))
          : (vi?'Chưa xác nhận widget đã đọc dữ liệu.':'Widget data read not confirmed.')}</Text>
        <Tap accessibilityRole="switch" accessibilityState={{checked:!!status.simpleMode,disabled:loading}}
          disabled={loading} style={[styles.refresh,{minHeight:44}]} onPress={()=>{
            const next=!status.simpleMode;
            setModeError(false);
            if(!setWidgetSimple(next)){setModeError(true);return;}
            void check();
          }}>
          <Ionicons name={status.simpleMode?'checkmark-circle':'ellipse-outline'} size={18} color={UI.text}/>
          <Text style={styles.refreshText}>{vi?'Chế độ nhẹ cho widget':'Lightweight widgets'}</Text>
        </Tap>
        <Text style={styles.description}>{vi?'Giữ tên bài và lời trên màn hình chính, tạm ẩn ảnh bìa và điều khiển. Tắt để trở về giao diện đầy đủ.':'Keep titles and lyrics on Home Screen without art or controls. Turn off for the full layout.'}</Text>
        {modeError && <Text accessibilityRole="alert" style={styles.detail}>{vi?'Không ghi được cài đặt widget.':'Could not update widgets.'}</Text>}
      </>}
      <Tap
        onPress={() => void check(true)}
        disabled={loading}
        accessibilityRole="button"
        accessibilityLabel={vi ? 'Làm mới và kiểm tra widget' : 'Refresh and check widgets'}
        style={styles.refresh}
      >
        <Ionicons name="refresh-outline" size={14} color={UI.text} />
        <Text style={styles.refreshText}>{vi ? 'Làm mới & kiểm tra' : 'Refresh & check'}</Text>
      </Tap>
    </View>
  );
};

const styles = themedSheet(() => ({
  card: {
    marginTop: 12,
    padding: 15,
    borderRadius: 20,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.07),
  },
  title: { color: UI.text, fontSize: 14, fontWeight: '800' },
  status: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  description: { color: UI.text2, fontSize: 12, lineHeight: 17, marginTop: 10 },
  detail: { color: UI.text3, fontSize: 11, lineHeight: 16, marginTop: 6 },
  refresh: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: UI.fg(0.07),
  },
  refreshText: { color: UI.text, fontSize: 12, fontWeight: '700' },
}));
