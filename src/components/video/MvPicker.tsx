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
import {MvCache} from '../../services/video/mvCache';
import {privateDeviceTrack} from '../../services/audio/devicePlayback';
import {suitable} from '../../services/video/mvDiscovery';
import {
  MvCandidate,
  MvPick,
  mvChoiceOf,
  parseYouTubeId,
  peekMusicVideo,
  searchMvCandidates,
  setMvChoice,
} from '../../services/video/videoService';
import { VideoHidden, VideoStore, useVideoState } from '../../services/video/videoStore';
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
  const { prefs, palette, haptic, isOnline } = useHolySic();
  const vi = prefs.language === 'vi';
  // small phones: a smaller picture leaves the title room for two readable lines
  const {width,height,fontScale}=useWindowDimensions();
  const short=height<440;
  const narrow=width<360||fontScale>1.25;
  const thumbSize=short?{width:88,height:50}:narrow?{width:96,height:54}:null;
  const video = useVideoState();
  const isThis = video.trackId === track.id;
  // the video on screen now (or the one the song would get)
  const pick = mvChoiceOf(track);
  const nowId = pick ? pick.id : (isThis ? video.videoId : null) ?? peekMusicVideo(track)
    ?? MvCache.byTrack(track.id)?.videoId ?? null;
  const privateFile = privateDeviceTrack(track);
  const input=useRef<TextInput>(null);

  const [query, setQuery] = useState('');
  const [asked, setAsked] = useState(''); // the search the list shows ('' = automatic)
  const [list, setList] = useState<MvCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const token = useRef(0);
  const applying = useRef(false);
  const run = useCallback(
    (q: string,fresh=false) => {
      const my = ++token.current;
      setAsked(q);
      if(!isOnline){setList([]);setBusy(false);return;}
      setBusy(true);
      searchMvCandidates(track, q || undefined,fresh)
        .catch(() => [] as MvCandidate[])
        .then((r) => {
          if (my !== token.current) return;
          setList(r);
          setBusy(false);
        });
    },
    [track,isOnline]
  );
  useEffect(() => {
    run('');
    return ()=>{token.current++};
  }, [run]);

  const linkId = parseYouTubeId(query);

  /** remember the choice, reload the video, and offer an undo */
  const choose = async (
    next: { id: string; title?: string; channel?: string } | null | 'auto',
    said: string
  ) => {
    if(applying.current)return;
    applying.current=true;
    haptic(next === null ? 'medium' : 'light');
    const prev: MvPick | undefined = mvChoiceOf(track);
    const reload = (reveal:boolean) => {
      const current=VideoStore.get();
      // The song can advance while the picker or a disk write is pending.
      // Do not restart the next recording or change its cover preference.
      if (current.trackId!==track.id || current.status==='off') return;
      if (reveal) VideoHidden.set(false);
      VideoStore.retry(track.id);
    };
    const failed=()=>ToastStore.show(vi?'Chưa lưu được lựa chọn MV. Hãy thử lại.':'Could not save your choice. Try again.');
    try { await setMvChoice(track,next); }
    catch { failed();return; }
    finally { applying.current=false; }
    const applied=mvChoiceOf(track);
    reload(!!next && next!=='auto');
    onClose();
    ToastStore.show(said, undefined, {
      label: vi ? 'Hoàn tác' : 'Undo',
      onPress: () => {
        if(mvChoiceOf(track)!==applied)return;
        setMvChoice(track,
          prev ? prev.id ? {id:prev.id,title:prev.title,channel:prev.channel} : null : 'auto'
        ).then(()=>reload(false),failed);
      },
    });
  };

  const row = (cand: MvCandidate, i: number) => {
    const v = cand.hit;
    const selected = v.videoId === nowId;
    const best = !asked && i === 0 && suitable(cand);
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
        testID={'mv-result-'+v.videoId}
        feedback="opacity"
        onPress={() =>
          selected && pick?.id === v.videoId && isThis && video.status==='ready'
            ? onClose()
            : choose(
                { id: v.videoId, title: v.title, channel: v.channel },
                vi ? `Đã đổi MV: ${v.title}` : `Video changed: ${v.title}`
              )
        }
        style={[s.item, selected && { backgroundColor: palette.accent + '1F' }]}
        accessibilityRole="button"
        accessibilityLabel={
          `${v.title}, ${v.channel}, ${clock(v.durationSec)}` +
          (selected ? (vi ? ', đã chọn' : ', selected') : '')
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
          {(selected || best) && (
            <View style={s.tags}>
              {selected && (
                <View style={[s.tag, { backgroundColor: palette.accent }]}>
                  <Ionicons name="checkmark" size={10} color={palette.onAccent} />
                  <Text style={[s.tagText, { color: palette.onAccent }]}>
                    {vi ? 'Đã chọn' : 'Selected'}
                  </Text>
                </View>
              )}
              {best && !selected && (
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
            onPress={onBack}
            style={s.back}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Quay lại tuỳ chọn MV' : 'Back to video options'}
          >
            <Ionicons name="chevron-back" size={22} color={palette.accent} />
          </Tap>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" style={s.title}
            accessibilityLabel={(vi?'Chọn MV cho bài: ':'Choose the video: ')+track.title+' · '+track.artist}>
            {vi ? 'Chọn MV cho bài' : 'Choose the video'}
          </Text>
          <Text style={s.sub} numberOfLines={1}>
            {track.title} · {track.artist}
          </Text>
        </View>
        <Tap feedback="opacity" style={s.doneButton} onPress={onClose} accessibilityRole="button">
          <Text style={[s.done, { color: palette.accent }]}>{vi ? 'Xong' : 'Done'}</Text>
        </Tap>
      </View>

      <View style={[s.searchBox,short&&s.shortSearch]}>
        <Ionicons name={linkId ? 'link' : 'search'} size={16} color={c.text3} />
        <TextInput
          ref={input} testID="mv-picker-query"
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
            style={s.clearButton}
            onPress={() => {
              setQuery('');
              if (asked) run('');
              input.current?.focus();
            }}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Xoá ô tìm' : 'Clear the search'}
          >
            <Ionicons name="close-circle" size={17} color={c.text3} />
          </Tap>
        )}
      </View>
      {!!query.trim() && !linkId && query.trim() !== asked && (!short||!!pick) && (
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
        testID="mv-picker-results"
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
              {isOnline&&<Image source={{ uri: thumbOf(linkId) }} style={s.thumb} resizeMode="cover" />}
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
            {(!short||(!nowMissing&&!shown.length))&&<Text style={s.section}>
              {!isOnline ? (vi?'Chọn video':'Choose video')
                : !asked && privateFile ? (vi?'Tìm bằng tên hoặc liên kết':'Search by name or link')
                : asked
                ? vi
                  ? `Kết quả cho “${asked}”`
                  : `Results for “${asked}”`
                : vi
                  ? 'Gợi ý từ YouTube · chạm để dùng'
                  : 'From YouTube · tap one to use it'}
            </Text>}
            {nowMissing && (
              <View style={[s.item, { backgroundColor: palette.accent + '1F' }]}>
                <View style={[s.thumbBox, thumbSize]}>
                  {isOnline&&<Image source={{ uri: thumbOf(nowId!) }} style={s.thumb} resizeMode="cover" />}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.itemTitle} numberOfLines={2}>
                    {pick?.title || (vi ? 'Video đã chọn' : 'Selected video')}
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
                      <Ionicons name="checkmark" size={10} color={palette.onAccent} />
                      <Text style={[s.tagText, { color: palette.onAccent }]}>
                        {vi ? 'Đã chọn' : 'Selected'}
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
                  {!isOnline ? (vi?'Kết nối mạng để tìm MV.':'Connect to search for videos.')
                    : !asked && privateDeviceTrack(track)
                      ? (vi?'Gõ tên bài hoặc dán liên kết. Tên tệp không tự gửi đi.':'Type a song or paste a link. File names stay private.')
                      : vi ? 'Thử gõ tên khác, dán liên kết hoặc kiểm tra mạng.'
                        : 'Try another name, paste a link or check the connection.'}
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
          accessibilityLabel={vi?'Tắt MV cho bài này':'Turn off this video'}
          accessibilityState={{selected:!!pick&&!pick.id}}
          disabled={!!pick&&!pick.id}
          onPress={() => choose(null, vi ? 'Đã tắt MV cho bài này' : 'Video off for this song')}
          style={[s.action, pick && !pick.id && { borderColor: palette.accent }]}
          accessibilityRole="button"
          accessibilityHint={
            vi ? 'Bài này sẽ hiện ảnh bìa thay vì MV' : 'The song shows its cover instead'
          }
        >
          <Ionicons name="videocam-off-outline" size={16} color={c.text} />
          <Text style={s.actionText} numberOfLines={2}>
            {vi ? 'Tắt MV' : 'Turn off MV'}
          </Text>
        </Tap>
        <Tap
          feedback="opacity"
          testID="mv-picker-alternative"
          disabled={!pick&&(!isOnline||busy)}
          onPress={() => {
            if(pick) {
              void choose('auto',vi?'Đã bỏ lựa chọn riêng':'Custom choice cleared');
              return;
            }
            if(linkId || (privateFile&&!query.trim())) {
              input.current?.focus();
              return;
            }
            run(query.trim(),true);
          }}
          style={[s.action,!pick&&(!isOnline||busy)&&{opacity:.5}]}
          accessibilityRole="button"
        >
          <Ionicons name={pick?'arrow-undo-outline':'search'} size={16} color={c.text} />
          <Text style={s.actionText} numberOfLines={2}>
            {pick ? (privateFile?(vi?'Bỏ chọn':'Reset'):(vi?'Tự tìm MV':'Auto-select')) :
              linkId || (privateFile&&!query.trim()) ? (vi?'Nhập tên':'Edit search') :
              query.trim()!==asked ? (vi?'Tìm MV':'Search') : (vi?'Tìm lại':'Search again')}
          </Text>
        </Tap>
      </View>
      {!short&&<Text style={s.foot}>
        {pick
          ? pick.id
            ? vi
              ? 'Bài này đang dùng MV bạn chọn — app nhớ lựa chọn này.'
              : 'This song uses the video you chose — it’s remembered.'
            : vi
              ? 'Chọn một video để bật lại MV cho bài này.'
              : 'Choose a video to turn it back on.'
          : vi
            ? 'Lựa chọn của bạn được nhớ cho bài này.'
            : 'Your choice is remembered for this song.'}
      </Text>}
    </View>
  );
};

const makeStyles = (c: UiColors) => ({
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginLeft: -6,
  },
  title: { color: c.text, fontSize: 17, fontWeight: '800' as const },
  sub: { color: c.text2, fontSize: 13, marginTop: 2 },
  doneButton:{minWidth:44,minHeight:44,alignItems:'center' as const,justifyContent:'center' as const},
  done: { fontSize: 16, fontWeight: '700' as const },
  searchBox: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: c.field,
  },
  shortSearch:{marginTop:6},
  clearButton:{width:44,height:44,marginRight:-8,alignItems:'center' as const,justifyContent:'center' as const},
  input: { flex: 1, minWidth: 0, color: c.text, fontSize: 14.5, paddingVertical: 5 },
  searchGo: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    minHeight:44,
    marginTop: 3,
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
  itemMeta: { color: c.text2, fontSize: 11.5, marginTop: 2 },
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
    minHeight:44,
    paddingVertical:4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
    paddingHorizontal: 8,
  },
  actionText: { color: c.text, fontSize: 13, fontWeight: '700' as const, flexShrink: 1 },
  foot: { color: c.text3, fontSize: 11.5, textAlign: 'center' as const, marginTop: 8 },
});
