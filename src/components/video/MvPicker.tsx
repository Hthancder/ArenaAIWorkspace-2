// "Wrong video? Pick another": the songs' music video chooser, a page of the MV options sheet.
// It lists what YouTube has for the song (best match first, weak matches too — the right one
// may score low), takes a search of its own or a pasted YouTube link, and offers "this song has
// no video" and "let the app search again". A pick is remembered for the song and beats the
// automatic search from then on; a toast offers to undo it.

import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { MvCache } from '../../services/video/mvCache';
import {
  MvCandidate,
  MvPick,
  mvChoiceOf,
  parseYouTubeId,
  peekMusicVideo,
  searchMvCandidates,
  setMvChoice,
} from '../../services/video/videoService';
import { VideoStore, useVideoState } from '../../services/video/videoStore';
import { ToastStore } from '../../services/ui/toastStore';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Track } from '../../types/music';
import { Tap } from '../ui/Tap';

const thumbOf = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const views = (n: number | undefined, vi: boolean) => {
  if (!n) return '';
  const f = (x: number) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
  const num = (x: number) => (vi ? String(f(x)).replace('.', ',') : String(f(x)));
  const t =
    n >= 1e9
      ? `${num(n / 1e9)}${vi ? ' tỷ' : 'B'}`
      : n >= 1e6
        ? `${num(n / 1e6)}${vi ? ' Tr' : 'M'}`
        : n >= 1e3
          ? `${num(n / 1e3)}${vi ? ' N' : 'K'}`
          : String(n);
  return vi ? `${t} lượt xem` : `${t} views`;
};

export const MvPicker: React.FC<{
  track: Track;
  /** back to the options page */
  onBack?: () => void;
  /** closes the whole sheet (after a pick: the video is what the user wants to see) */
  onClose: () => void;
}> = ({ track, onBack, onClose }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { prefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  // small phones: a smaller picture leaves the title room for two readable lines
  const narrow = useWindowDimensions().width < 360;
  const thumbSize = narrow ? { width: 96, height: 54 } : null;
  const video = useVideoState();
  const isThis = video.trackId === track.id;
  // the video on screen now (or the one the song would get)
  const nowId = (isThis ? video.videoId : null) ?? peekMusicVideo(track) ?? null;
  const pick = mvChoiceOf(track);

  const [query, setQuery] = useState('');
  const [asked, setAsked] = useState(''); // the search the list shows ('' = automatic)
  const [list, setList] = useState<MvCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const token = useRef(0);
  const run = useCallback(
    (q: string) => {
      const my = ++token.current;
      setAsked(q);
      setBusy(true);
      searchMvCandidates(track, q || undefined)
        .catch(() => [] as MvCandidate[])
        .then((r) => {
          if (my !== token.current) return;
          setList(r);
          setBusy(false);
        });
    },
    [track]
  );
  useEffect(() => {
    run('');
  }, [run]);

  const linkId = parseYouTubeId(query);

  /** remember the choice, reload the video, and offer an undo */
  const choose = async (
    next: { id: string; title?: string; channel?: string } | null | 'auto',
    said: string
  ) => {
    haptic(next === null ? 'medium' : 'light');
    const prev: MvPick | undefined = pick;
    await setMvChoice(track, next);
    // a copy saved for this song of the old (wrong) video would otherwise keep playing
    const saved = MvCache.byTrack(track.id);
    let note = '';
    if (saved && next !== 'auto' && saved.videoId !== (next ? next.id : '')) {
      MvCache.remove([saved.videoId]);
      note = vi ? ' · đã xoá bản lưu của MV cũ' : ' · removed the old video’s saved copy';
    }
    VideoStore.retry(track.id);
    onClose();
    ToastStore.show(said + note, undefined, {
      label: vi ? 'Hoàn tác' : 'Undo',
      onPress: () => {
        setMvChoice(
          track,
          prev
            ? prev.id
              ? { id: prev.id, title: prev.title, channel: prev.channel }
              : null
            : 'auto'
        ).then(() => VideoStore.retry(track.id));
      },
    });
  };

  const row = (cand: MvCandidate, i: number) => {
    const v = cand.hit;
    const playing = v.videoId === nowId;
    const best = !asked && i === 0 && cand.score >= 0.6;
    const diff = track.durationSec ? v.durationSec - track.durationSec : 0;
    const meta = [
      v.channel,
      views(v.views, vi),
      Math.abs(diff) >= 25
        ? vi
          ? `${diff > 0 ? 'dài' : 'ngắn'} hơn bài ${clock(Math.abs(diff))}`
          : `${clock(Math.abs(diff))} ${diff > 0 ? 'longer' : 'shorter'} than the song`
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <Tap
        key={v.videoId}
        feedback="opacity"
        onPress={() =>
          playing && pick?.id === v.videoId
            ? onClose()
            : choose(
                { id: v.videoId, title: v.title, channel: v.channel },
                vi ? `Đã đổi MV: ${v.title}` : `Video changed: ${v.title}`
              )
        }
        style={[s.item, playing && { backgroundColor: palette.accent + '1F' }]}
        accessibilityRole="button"
        accessibilityLabel={
          `${v.title}, ${v.channel}, ${clock(v.durationSec)}` +
          (playing ? (vi ? ', đang phát' : ', playing') : '')
        }
        accessibilityHint={vi ? 'Dùng video này làm MV của bài' : 'Use this as the song’s video'}
      >
        <View style={[s.thumbBox, thumbSize]}>
          <Image source={{ uri: thumbOf(v.videoId) }} style={s.thumb} resizeMode="cover" />
          <View style={s.dur}>
            <Text style={s.durText}>{clock(v.durationSec)}</Text>
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.itemTitle} numberOfLines={2}>
            {v.title}
          </Text>
          <Text style={s.itemMeta} numberOfLines={1}>
            {meta}
          </Text>
          {(playing || best) && (
            <View style={s.tags}>
              {playing && (
                <View style={[s.tag, { backgroundColor: palette.accent }]}>
                  <Ionicons name="play" size={9} color={palette.onAccent} />
                  <Text style={[s.tagText, { color: palette.onAccent }]}>
                    {vi ? 'Đang dùng' : 'In use'}
                  </Text>
                </View>
              )}
              {best && (
                <View style={[s.tag, { backgroundColor: c.field }]}>
                  <Text style={[s.tagText, { color: c.text2 }]}>
                    {vi ? 'Khớp nhất' : 'Best match'}
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>
      </Tap>
    );
  };

  const shown = list || [];
  // the playing video first when the search left it out (so "in use" is always visible)
  const nowMissing =
    !asked && nowId && !busy && list && !shown.some((x) => x.hit.videoId === nowId);

  return (
    <View style={{ flex: 1 }}>
      <View style={s.head}>
        {onBack ? (
          <Tap
            feedback="opacity"
            hitSlop={10}
            onPress={onBack}
            style={s.back}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Quay lại tuỳ chọn MV' : 'Back to video options'}
          >
            <Ionicons name="chevron-back" size={22} color={palette.accent} />
          </Tap>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>{vi ? 'Chọn MV cho bài' : 'Choose the video'}</Text>
          <Text style={s.sub} numberOfLines={1}>
            {track.title} · {track.artist}
          </Text>
        </View>
        <Tap feedback="opacity" hitSlop={10} onPress={onClose} accessibilityRole="button">
          <Text style={[s.done, { color: palette.accent }]}>{vi ? 'Xong' : 'Done'}</Text>
        </Tap>
      </View>

      <View style={s.searchBox}>
        <Ionicons name={linkId ? 'link' : 'search'} size={16} color={c.text3} />
        <TextInput
          value={query}
          onChangeText={(t) => {
            setQuery(t);
            if (!t.trim() && asked) run('');
          }}
          onSubmitEditing={() => {
            const q = query.trim();
            if (!parseYouTubeId(q)) run(q);
          }}
          placeholder={vi ? 'Tìm hoặc dán link YouTube' : 'Search YouTube or paste a link'}
          placeholderTextColor={c.text3}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          style={s.input}
          accessibilityLabel={vi ? 'Tìm MV' : 'Search videos'}
        />
        {!!query && (
          <Tap
            feedback="opacity"
            hitSlop={10}
            onPress={() => {
              setQuery('');
              if (asked) run('');
            }}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Xoá ô tìm' : 'Clear the search'}
          >
            <Ionicons name="close-circle" size={17} color={c.text3} />
          </Tap>
        )}
      </View>
      {!!query.trim() && !linkId && query.trim() !== asked && (
        <Tap
          feedback="opacity"
          onPress={() => run(query.trim())}
          style={s.searchGo}
          accessibilityRole="button"
        >
          <Ionicons name="search" size={14} color={palette.accent} />
          <Text style={[s.searchGoText, { color: palette.accent }]} numberOfLines={1}>
            {vi ? `Tìm “${query.trim()}”` : `Search “${query.trim()}”`}
          </Text>
        </Tap>
      )}

      <ScrollView
        style={s.list}
        contentContainerStyle={{ paddingBottom: 6 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {linkId && (
          <Tap
            feedback="opacity"
            onPress={() =>
              choose(
                { id: linkId },
                vi ? 'Đã đổi MV theo link bạn dán' : 'Video changed to your link'
              )
            }
            style={[s.item, { backgroundColor: palette.accent + '1F' }]}
            accessibilityRole="button"
          >
            <View style={[s.thumbBox, thumbSize]}>
              <Image source={{ uri: thumbOf(linkId) }} style={s.thumb} resizeMode="cover" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.itemTitle}>{vi ? 'Dùng video từ link' : 'Use the linked video'}</Text>
              <Text style={s.itemMeta} numberOfLines={1}>
                youtube.com/watch?v={linkId}
              </Text>
            </View>
            <Ionicons name="checkmark-circle" size={22} color={palette.accent} />
          </Tap>
        )}
        {!linkId && (
          <>
            <Text style={s.section}>
              {asked
                ? vi
                  ? `Kết quả cho “${asked}”`
                  : `Results for “${asked}”`
                : vi
                  ? 'Gợi ý từ YouTube · chạm để dùng'
                  : 'From YouTube · tap one to use it'}
            </Text>
            {nowMissing && (
              <View style={[s.item, { backgroundColor: palette.accent + '1F' }]}>
                <View style={[s.thumbBox, thumbSize]}>
                  <Image source={{ uri: thumbOf(nowId!) }} style={s.thumb} resizeMode="cover" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.itemTitle} numberOfLines={2}>
                    {pick?.title || (vi ? 'Video đang dùng' : 'The video in use')}
                  </Text>
                  <Text style={s.itemMeta} numberOfLines={1}>
                    {pick?.channel ||
                      (pick
                        ? vi
                          ? 'Bạn đã chọn'
                          : 'Your pick'
                        : vi
                          ? 'Tự tìm'
                          : 'Found by itself')}
                  </Text>
                  <View style={s.tags}>
                    <View style={[s.tag, { backgroundColor: palette.accent }]}>
                      <Ionicons name="play" size={9} color={palette.onAccent} />
                      <Text style={[s.tagText, { color: palette.onAccent }]}>
                        {vi ? 'Đang dùng' : 'In use'}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>
            )}
            {busy && !shown.length ? (
              <View style={s.empty}>
                <ActivityIndicator color={palette.accent} />
                <Text style={s.emptyText}>{vi ? 'Đang tìm video…' : 'Searching…'}</Text>
              </View>
            ) : !shown.length ? (
              <View style={s.empty}>
                <Ionicons name="videocam-off-outline" size={22} color={c.text3} />
                <Text style={s.emptyText}>
                  {vi
                    ? 'Không tìm được video nào. Thử gõ tên khác, dán link, hoặc kiểm tra mạng.'
                    : 'No videos found. Try other words, paste a link, or check the connection.'}
                </Text>
              </View>
            ) : (
              <View style={{ opacity: busy ? 0.5 : 1 }}>{shown.map(row)}</View>
            )}
          </>
        )}
      </ScrollView>

      <View style={s.actions}>
        <Tap
          feedback="opacity"
          onPress={() =>
            choose(null, vi ? 'Đã tắt MV cho bài này' : 'No video for this song from now on')
          }
          style={[s.action, pick && !pick.id && { borderColor: palette.accent }]}
          accessibilityRole="button"
          accessibilityHint={
            vi ? 'Bài này sẽ hiện ảnh bìa thay vì MV' : 'The song shows its cover instead'
          }
        >
          <Ionicons name="videocam-off-outline" size={16} color={c.text} />
          <Text style={s.actionText} numberOfLines={1}>
            {vi ? 'Không có MV' : 'No video'}
          </Text>
        </Tap>
        <Tap
          feedback="opacity"
          onPress={() =>
            choose(
              'auto',
              pick
                ? vi
                  ? 'Đã bỏ lựa chọn, app tự tìm MV lại'
                  : 'Choice cleared, searching by itself again'
                : vi
                  ? 'Đang tìm MV lại từ đầu'
                  : 'Searching for the video again'
            )
          }
          style={s.action}
          accessibilityRole="button"
        >
          <Ionicons name="refresh" size={16} color={c.text} />
          <Text style={s.actionText} numberOfLines={1}>
            {pick ? (vi ? 'Để app tự tìm' : 'Let the app pick') : vi ? 'Tìm lại' : 'Search again'}
          </Text>
        </Tap>
      </View>
      <Text style={s.foot}>
        {pick
          ? pick.id
            ? vi
              ? 'Bài này đang dùng MV bạn chọn — app nhớ lựa chọn này.'
              : 'This song uses the video you chose — it’s remembered.'
            : vi
              ? 'Bạn đã đặt bài này không có MV.'
              : 'You set this song to have no video.'
          : vi
            ? 'Lựa chọn của bạn được nhớ cho bài này.'
            : 'Your choice is remembered for this song.'}
      </Text>
    </View>
  );
};

const makeStyles = (c: UiColors) => ({
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  back: {
    width: 32,
    height: 40,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginLeft: -6,
  },
  title: { color: c.text, fontSize: 17, fontWeight: '800' as const },
  sub: { color: c.text2, fontSize: 13, marginTop: 2 },
  done: { fontSize: 16, fontWeight: '700' as const },
  searchBox: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 12,
    backgroundColor: c.field,
  },
  input: { flex: 1, minWidth: 0, color: c.text, fontSize: 14.5, paddingVertical: 0 },
  searchGo: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    marginTop: 8,
    paddingVertical: 4,
  },
  searchGoText: { fontSize: 13.5, fontWeight: '700' as const, flexShrink: 1 },
  list: { flex: 1, marginTop: 4 },
  section: {
    color: c.text3,
    fontSize: 12,
    fontWeight: '700' as const,
    marginTop: 10,
    marginBottom: 4,
  },
  item: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingVertical: 7,
    paddingHorizontal: 6,
    marginHorizontal: -6,
    borderRadius: 12,
  },
  thumbBox: {
    width: 112,
    height: 63,
    borderRadius: 8,
    overflow: 'hidden' as const,
    backgroundColor: c.field,
  },
  thumb: { width: '100%' as const, height: '100%' as const },
  dur: {
    position: 'absolute' as const,
    right: 4,
    bottom: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.78)',
  },
  durText: { color: '#fff', fontSize: 10.5, fontWeight: '700' as const },
  itemTitle: { color: c.text, fontSize: 13.5, fontWeight: '600' as const, lineHeight: 17 },
  itemMeta: { color: c.text3, fontSize: 11.5, marginTop: 2 },
  tags: { flexDirection: 'row' as const, gap: 5, marginTop: 4 },
  tag: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 3,
    paddingHorizontal: 6,
    height: 17,
    borderRadius: 9,
  },
  tagText: { fontSize: 10.5, fontWeight: '800' as const },
  empty: { alignItems: 'center' as const, gap: 8, paddingVertical: 26, paddingHorizontal: 20 },
  emptyText: { color: c.text2, fontSize: 12.5, textAlign: 'center' as const, lineHeight: 17 },
  actions: { flexDirection: 'row' as const, gap: 8, marginTop: 8 },
  action: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
    paddingHorizontal: 8,
  },
  actionText: { color: c.text, fontSize: 13, fontWeight: '700' as const, flexShrink: 1 },
  foot: { color: c.text3, fontSize: 11.5, textAlign: 'center' as const, marginTop: 8 },
});
