import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { foldDeviceText } from '../../services/search/deviceSearch';
import { T as UI, themedSheet } from '../../theme/ui';
import { LyricsData, LyricLine } from '../../types/music';
import { formatTimeSec } from '../HolySicIcons';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';

const fold = (text: string) => foldDeviceText(text).replace(/[\p{P}\s]+/gu, ' ').trim();

export function lyricTarget(line: LyricLine, synced: boolean, offset: number, duration: number) {
  const at = Math.max(0, line.startSec + offset);
  if (synced && !line.estimated && line.startSec >= 0 && Number.isFinite(at) && at < duration)
    return at;
}

// Only mounted while searching. Neither the index nor the query leaves this sheet.
export const LyricsFinder: React.FC<{
  lyrics: LyricsData;
  title: string;
  fontFamily?: string;
  onClose: () => void;
  onPick: (index: number) => void;
}> = ({ lyrics, title, fontFamily, onClose, onPick }) => {
  const { prefs, palette, lyricsOffsetSec, durationSec, currentTrack } = useHolySic();
  const vi = prefs.language === 'vi';
  const [query, setQuery] = useState('');
  const input = useRef<TextInput>(null);
  const bottom = useSafeAreaInsets().bottom;
  const key = fold(query);
  const index = useMemo(() => lyrics.lines.map((line, i) => ({
    i, line, text: fold(line.text), alt: fold(line.romanization || ''),
  })), [lyrics]);
  const hits = useMemo(() => key
    ? index.filter(row => row.text.includes(key) || row.alt.includes(key))
    : [], [index, key]);
  const synced = lyrics.synced && !currentTrack?.isLive && durationSec > 0;
  const label = vi ? 'Tìm trong lời' : 'Find in lyrics';
  const hint = hits.some(({line}) => lyricTarget(line, synced, lyricsOffsetSec, durationSec) !== undefined)
    ? vi ? 'Chạm câu có mốc giờ để tua đến đó.' : 'Tap a timed line to seek.'
    : vi ? 'Chạm kết quả để đọc tại dòng đó.' : 'Tap a result to read from that line.';
  return (
    <SheetModal visible onClose={onClose} title={label} subtitle={title} fontFamily={fontFamily}
      closeLabel={vi ? 'Đóng tìm trong lời' : 'Close lyric search'}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.field}>
          <Ionicons name="search-outline" size={20} color={UI.text2} />
          <TextInput ref={input} testID="lyrics-find-input" autoFocus value={query}
            onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
            onSubmitEditing={Keyboard.dismiss} accessibilityLabel={label}
            placeholder={vi ? 'Nhập một câu bạn nhớ' : 'Enter a line you remember'}
            placeholderTextColor={UI.text2} selectionColor={palette.accent}
            style={[s.input, { fontFamily }]} />
          {!!query && (
            <Tap style={s.clear} accessibilityRole="button" accessibilityLabel={vi ? 'Xóa từ tìm' : 'Clear query'}
              onPress={() => { setQuery(''); input.current?.focus(); }}>
              <Ionicons name="close-circle" size={19} color={UI.text2} />
            </Tap>
          )}
        </View>
        <Text style={s.info} accessibilityLiveRegion="polite">
          {!key ? (vi ? 'Bạn có thể gõ không dấu.' : 'You can leave out accents.')
            : !hits.length ? (vi ? 'Không tìm thấy câu này. Thử ít từ hơn.' : 'No matching lines. Try fewer words.')
            : (vi ? hits.length + ' kết quả' : hits.length + (hits.length === 1 ? ' match' : ' matches'))}
        </Text>
        <FlatList key={key} data={hits} keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: bottom + 16 }}
          keyExtractor={row => String(row.i)}
          ListFooterComponent={hits.length ? <Text style={s.info}>{hint}</Text> : null}
          renderItem={({ item: { i, line, text } }) => {
            const at = lyricTarget(line, synced, lyricsOffsetSec, durationSec);
            const marker = at === undefined ? (vi ? 'Dòng ' : 'Line ') + (i + 1) : formatTimeSec(at);
            const detail = !text.includes(key) ? line.romanization : lyrics.lines[i + 1]?.text;
            return (
              <Tap testID={'lyrics-hit-' + i} style={s.row} accessibilityRole="button"
                accessibilityLabel={[marker, line.text, detail].filter(Boolean).join(', ')}
                accessibilityHint={at === undefined ? (vi ? 'Đọc từ đây' : 'Read from here')
                  : (vi ? 'Tua tới câu này' : 'Seek to this line')}
                onPress={() => onPick(i)}>
                <Text style={[s.marker, { color: palette.accent }]}>{marker}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.line, { fontFamily }]}>{line.text}</Text>
                  {!!detail && <Text style={s.detail} numberOfLines={1}>{detail}</Text>}
                </View>
                <Ionicons name="chevron-forward" size={16} color={UI.text2} />
              </Tap>
            );
          }} />
      </KeyboardAvoidingView>
    </SheetModal>
  );
};

const s = themedSheet(() => ({
  field: { flexDirection: 'row', alignItems: 'center', backgroundColor: UI.fg(0.08),
    paddingLeft: 13, borderRadius: 15, marginHorizontal: 20, marginTop: 8 },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 10, minHeight: 46, fontSize: 16, color: UI.text },
  clear: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  info: { marginHorizontal: 22, marginVertical: 16, fontSize: 14, lineHeight: 20, color: UI.text2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20,
    paddingVertical: 14, minHeight: 56, borderBottomWidth: 1, borderBottomColor: UI.fg(0.08) },
  marker: { minWidth: 46, maxWidth: '30%', fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  line: { fontSize: 17, fontWeight: '600', color: UI.text },
  detail: { marginTop: 4, fontSize: 14, color: UI.text2 },
}));
