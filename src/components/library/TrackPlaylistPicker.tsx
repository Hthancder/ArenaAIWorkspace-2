// One picker for a single recording and for a selection. In the song menu this lives
// INSIDE its existing Modal: presenting another controller during dismissal fails on iOS.
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable,
  StyleSheet, Text, TextInput, View, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import {
  existingPlaylistTarget, newPlaylistTarget, type PlaylistAddTarget,
} from '../../services/library/playlistSingleAdd';
import { foldDeviceText } from '../../services/search/deviceSearch';
import {recordingYear} from '../../services/playback/recordingTime';
import {playlistTitleQualifiers} from '../../services/library/playlistNames';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { T as UI, themedSheet } from '../../theme/ui';
import type { Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { GlassSurface } from '../GlassSurface';
import { ToastHere } from '../overlay/ToastPill';
import { Tap } from '../ui/Tap';

interface Props {
  sheetFrame?:import('../../services/ui/iosViewport').LocalFrame;
  tracks: readonly Track[];
  single?: boolean;
  excludeId?: string;
  initialName?: string;
  createOnly?: boolean;
  description?: string;
  focusName?: boolean;
  onClose: () => void;
  /** Nested song menu only. A completed add still dismisses the whole sheet. */
  onBack?: () => void;
  onAdded?: () => void;
  canAdd?: () => boolean;
}

export const TrackPlaylistModal: React.FC<Props> = props => (
  <Modal visible transparent animationType="slide" supportedOrientations={ANY_ORIENTATION}
    onRequestClose={props.onClose}>
    <TrackPlaylistPicker {...props} />
    <ToastHere visible />
  </Modal>
);

export const TrackPlaylistPicker: React.FC<Props> = ({
  tracks, sheetFrame, single, excludeId, focusName, initialName, createOnly, description, onClose, onAdded, canAdd, onBack,
}) => {
  const { palette, prefs, playlists, addTrackToPlaylist } = useHolySic();
  const vi = prefs.language === 'vi';
  const parentInsets = useSafeAreaInsets();
  const insets=sheetFrame??parentInsets;
  const bounds=useWindowDimensions();
  const height=sheetFrame?.height??bounds.height;
  const [available, setAvailable] = useState(height);
  const [keyboardGap, setKeyboardGap] = useState(0);
  const [name, setName] = useState(initialName ?? '');
  const [pending, setPending] = useState<PlaylistAddTarget | null>(null);
  const request = useRef<PlaylistAddTarget | null>(null);
  const draft = useRef<ReturnType<typeof newPlaylistTarget> | null>(null);
  useEffect(() => () => { request.current = null; }, []);
  useEffect(() => {
    // Mobile browsers often shrink only the visual viewport, not the layout viewport.
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => setKeyboardGap(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
    };
  }, []);

  // Never retarget a visible row to a replacement playlist, even if the title (or id) is
  // reused. Keep genuine renames, counts and membership live for the original identities.
  const [opened] = useState(() => new Map(playlists
    .filter(p => !createOnly && !p.isSystem && p.id !== excludeId).map(p => [p.id, p.createdAt])));
  const choices = useMemo(() => playlists.filter(p => p.id !== excludeId && !p.isSystem &&
    opened.get(p.id) === p.createdAt), [playlists, opened, excludeId]);
  // In a large library the same field filters destinations; Return then completes the
  // search, never creates a playlist. Only the labelled Create button can do that.
  // Keep Return semantics fixed throughout the session, even if another tab deletes a row.
  const canFilter = opened.size > 8;
  const query = canFilter && name !== initialName ? foldDeviceText(name) : '';
  const rows = useMemo(() => query ? choices.filter(p => foldDeviceText(p.name).includes(query)) : choices,
    [choices, query]);
  const ids = useMemo(() => [...new Set(tracks.map(t => t.id))], [tracks]);
  const track = single ? tracks[0] : undefined;
  const title = track?.title ?? (vi ? `Thêm ${ids.length} bài vào playlist` : `Add ${ids.length} to a playlist`);
  const subtitle = track && [track.isLive?'Live':undefined,recordingYear(track),track.album,track.artist]
    .filter(Boolean).join(' · ');
  const compact = available < 420;
  const width=bounds.width-insets.left-insets.right;
  const inline=compact&&width>=512&&bounds.fontScale<=1.2;
  const qualifiers=useMemo(()=>compact||width<390?playlistTitleQualifiers(choices):undefined,[compact,width,choices]);
  const placeholder = canFilter ? (vi ? 'Tìm hoặc tạo…' : 'Find or create…')
    : single ? (vi ? 'Tên playlist mới…' : 'New playlist name…')
      : (vi ? 'Playlist mới…' : 'New playlist…');

  const close = () => {
    request.current = null;
    onClose();
  };
  const add = async (target: PlaylistAddTarget) => {
    if (request.current || canAdd && !canAdd()) return;
    request.current = target;
    setPending(target);
    const result = await addTrackToPlaylist(target, tracks, description ? { description } : undefined);
    // A slow completion must not close another song's picker or clear a later selection.
    if (request.current !== target) return;
    request.current = null;
    setPending(null);
    if (result.kind === 'added' || (target.kind === 'new' && result.kind === 'duplicate')) {
      onAdded?.();
      onClose();
    }
  };
  const create = () => {
    if (!name.trim() || request.current) return;
    if (draft.current?.name !== name.trim()) draft.current = newPlaylistTarget(name);
    void add(draft.current);
  };
  const createEnabled = !!name.trim() && !pending;
  const dismiss=<Tap accessibilityRole="button" accessibilityLabel={vi?'Đóng':'Close'} style={s.close} onPress={close}>
    <Ionicons name="close" size={21} color={UI.text2}/>
  </Tap>;
  return (
    <KeyboardAvoidingView enabled={!sheetFrame} behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, marginBottom: sheetFrame?.keyboard??keyboardGap, paddingLeft:insets.left, paddingRight:insets.right }}>
      <View style={s.backdrop} onLayout={e => setAvailable(e.nativeEvent.layout.height)}>
        <Pressable accessible={false} focusable={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[s.wrap, { paddingTop: Math.max(8, insets.top), paddingBottom: available<height-60 ? 8 : Math.max(compact?8:16,insets.bottom) }]}
          pointerEvents="box-none">
          <GlassSurface intensity={75} tintColor={UI.shade(18, 18, 26, 0.94)} style={[s.sheet,compact&&{paddingVertical:5}]}>
            <View style={inline&&s.compactShelf}>
            <View style={[s.header,compact&&{marginBottom:3},inline&&s.inlineHeader]}>
              {onBack && <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Về bài hát' : 'Back to track'}
                style={[s.close, {marginLeft: -8}]} onPress={onBack}>
                <Ionicons name="chevron-back" size={21} color={UI.text2}/>
              </Tap>}
              {track && !compact && <ArtworkImage recording={track} trackId={track.id} source={{ uri: track.artworkUrl }} style={s.art} />}
              <View style={s.copy} accessible accessibilityLabel={[title, subtitle].filter(Boolean).join(', ')}>
                <Text style={s.title} numberOfLines={compact ? 1 : 2}>{title}</Text>
                {!!subtitle && <Text testID="playlist-add-track-facts" style={s.meta} numberOfLines={compact?1:2}>{subtitle}</Text>}
              </View>
              {!inline&&dismiss}
            </View>
            <View style={[s.create,inline&&s.inlineField]}>
              <TextInput testID="playlist-add-name" accessibilityLabel={placeholder} autoFocus={focusName || !choices.length}
                autoCorrect={false} selectTextOnFocus={!!initialName && name === initialName} value={name} onChangeText={setName} placeholder={placeholder}
                placeholderTextColor={UI.text3} style={s.input} editable={!pending}
                returnKeyType={canFilter ? 'search' : 'done'} clearButtonMode="while-editing"
                onSubmitEditing={canFilter ? undefined : create} />
              <Tap testID="playlist-add-create" accessibilityRole="button"
                accessibilityLabel={vi ? 'Tạo playlist và thêm bài' : 'Create playlist and add songs'}
                disabled={!createEnabled} onPress={create}
                style={[s.createBtn, { backgroundColor: createEnabled ? palette.accent : UI.fg(0.08) }]}>
                {pending?.kind === 'new' ? <ActivityIndicator color={palette.accent} /> :
                  <Text style={[s.createText, { color: createEnabled ? palette.onAccent : UI.text2 }]}>{vi ? 'Tạo' : 'Create'}</Text>}
              </Tap>
            </View>
            {inline&&dismiss}
            </View>
            {choices.length > 0 && <FlatList
              testID="playlist-add-list" style={s.list} data={rows}
              initialNumToRender={9} windowSize={5} maxToRenderPerBatch={8} removeClippedSubviews={false}
              keyExtractor={p => p.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
              ListEmptyComponent={<Text style={s.empty}>{vi ? 'Không tìm thấy playlist' : 'No matching playlist'}</Text>}
              renderItem={({ item: pl }) => {
                const parts=qualifiers?.get(pl.id);
                const existing = ids.length > 1 ? new Set(pl.trackIds) : undefined;
                const included = ids.every(id => existing ? existing.has(id) : pl.trackIds.includes(id));
                const count = vi ? `${pl.tracks.length} bài` : `${pl.tracks.length} ${pl.tracks.length === 1 ? 'song' : 'songs'}`;
                const detail = included ? (ids.length === 1 ? (vi ? 'Đã có bài này' : 'Already added')
                  : (vi ? 'Đã có đủ các bài' : 'All already added'))
                  : pl.chartSource ? (vi ? 'Thêm sẽ dừng tự cập nhật' : 'Adding stops chart updates') : count;
                return (
                  <Tap testID={`playlist-add-row-${pl.id}`} accessibilityRole="button"
                    accessibilityLabel={`${pl.name}, ${count}${detail === count ? '' : ', ' + detail}`} disabled={!!pending}
                    style={[s.row,inline&&s.shortRow]} onPress={() => void add(existingPlaylistTarget(pl))}>
                    <Ionicons name={pl.chartSource ? 'stats-chart-outline' : 'musical-notes-outline'} size={20} color={UI.text2} />
                    <View style={s.copy}>
                      <Text style={s.label} numberOfLines={parts?1:2}>{parts?.prefix??pl.name}</Text>
                      <Text style={[s.meta,included&&{color:palette.accent}]}>
                        {parts&&<Text testID={'playlist-add-qualifier-'+pl.id} style={s.qualifier}>{parts.tail+' · '}</Text>}
                        {detail}
                      </Text>
                    </View>
                    {pending?.id === pl.id ? <ActivityIndicator color={palette.accent} />
                      : included ? <Ionicons name="checkmark" size={22} color={palette.accent} /> : null}
                  </Tap>
                );
              }} />}
          </GlassSurface>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
};

const s = themedSheet(() => ({
  backdrop: { flex: 1, backgroundColor: UI.shade(0, 0, 0, 0.62), justifyContent: 'flex-end' },
  wrap: { flexShrink: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 10 },
  sheet: { flexShrink: 1, borderRadius: 26, paddingHorizontal: 16, paddingVertical: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
  art: { width: 48, height: 48, borderRadius: 10 },
  copy: { flex: 1, minWidth: 0 },
  title: { color: UI.text, fontSize: 16, fontWeight: '700' },
  meta: { color: UI.text2, fontSize: 13, marginTop: 3 },
  compactShelf:{flexDirection:'row',alignItems:'center',gap:8},
  inlineHeader:{flex:1,minWidth:0,marginBottom:0,gap:6},
  inlineField:{flex:1.26,minWidth:0},
  create: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: 12, paddingHorizontal: 12,
    paddingVertical: 9, fontSize: 16, color: UI.text, backgroundColor: UI.fg(0.08) },
  createBtn: { minHeight: 44, minWidth: 60, maxWidth: '46%', borderRadius: 12, paddingHorizontal: 12,
    alignItems: 'center', justifyContent: 'center' },
  createText: { fontWeight: '700', fontSize: 14 },
  list: { maxHeight: 400, flexShrink: 1, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 4, paddingVertical: 9 },
  shortRow:{minHeight:52,paddingVertical:6},
  label: { color: UI.text, fontSize: 15, fontWeight: '600' },
  qualifier:{fontWeight:'700',color:UI.text},
  empty: { color: UI.text2, fontSize: 14, paddingVertical: 12 },
}));
