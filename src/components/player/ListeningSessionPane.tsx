import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { deviceArtwork, devicePlaybackOnly, privateDeviceTrack } from '../../services/audio/devicePlayback';
import { compareRecordings } from '../../services/playback/recordingComparison';
import { mixSampleAudio } from '../../services/audio/mixSampleAudio';
import { previewUrl } from '../../services/ai-dj/mixRecipeEngine';
import {
  buildListeningSession,
  parseSessionEdit,
  draftReplacement,
  measuredSeconds,
  sessionCandidates,
  type SessionGoal,
  type SessionRow,
  type SessionStyle,
} from '../../services/playback/listeningSession';
import type { Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';

const clock = (seconds: number) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
const sampleUrl = (t: Track) => (t.source === 'itunes' ? previewUrl(t.streamUrl) : undefined);

export function ListeningSessionPane({ back, openQueue, initialGoal, review }: {
  back: () => void;
  openQueue: () => void;
  initialGoal: SessionGoal;
  review?: boolean;
}) {
  const {
    queue,
    queueIndex,
    likedTracks,
    isBlocked,
    currentTrack,
    queuePlaybackToken,
    queueListeningSession,
    repeatMode,
    cycleRepeat,
    shuffle,
    toggleShuffle,
    isOnline,
    downloads,
    isPlaying,
    togglePlay,
    prefs,
    showToast,
    saveAiDjPlaylistChecked,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const [goal, setGoal] = useState(initialGoal);
  const [style, setStyle] = useState<SessionStyle>('variety');
  const [omitted, setOmitted] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saved, setSaved] = useState('');
  const [pending, setPending] = useState<Track[]>();
  const applying = useRef(false);
  const sample = useRef<AbortController | null>(null);
  const [sampleId, setSampleId] = useState('');
  const token = queuePlaybackToken();
  const [base, setBase] = useState({ queue, index: queueIndex, token });
  const queueChanged = base.queue !== queue || base.index !== queueIndex || base.token !== token;
  const pool = useMemo(
    () =>
      sessionCandidates(
        queue.slice(queueIndex + 1),
        likedTracks,
        currentTrack?.id ?? '',
        (t) =>
          !isBlocked(t) &&
          (isOnline || privateDeviceTrack(t) || !!downloads[t.id] || t.source === 'synth' || !!t.synthPreset)
      ),
    [queue, queueIndex, likedTracks, currentTrack?.id, isBlocked, isOnline, downloads]
  );
  const planned = useMemo(() => buildListeningSession(pool, style, goal, omitted), [pool, style, goal, omitted]);
  const [edit, setEdit] = useState<{ plan: SessionRow[]; rows: SessionRow[]; previous?: SessionRow[]; excluded?: ReadonlySet<string> }>();
  const [compare, setCompare] = useState<{ rows: SessionRow[]; index: number; candidate?: SessionRow }>();
  const rowButtons = useRef(new Map<string, View>());
  const comparisonHeading = useRef<View>(null);
  function focusControl(view: View | null | undefined) {
    if (!view) return;
    if (Platform.OS === 'web') (view as unknown as HTMLElement).focus();
    else { const node = findNodeHandle(view); if (node) AccessibilityInfo.setAccessibilityFocus(node); }
  }
  function closeComparison(trackId: string) {
    setCompare(undefined);
    requestAnimationFrame(() => focusControl(rowButtons.current.get(trackId)));
  }
  const activeEdit = edit?.plan === planned ? edit : undefined;
  const stale = queueChanged || !!edit && !activeEdit;
  const rows = activeEdit?.rows ?? planned;
  const excluded = activeEdit?.excluded ?? omitted;
  const [command, setCommand] = useState<{text:string; rows:SessionRow[]}>();
  const request = command && parseSessionEdit(command.text);
  const target = request && rows[request.index];
  const changedTarget = !!command && command.rows !== rows;
  function reviewCommand() {
    if (!command || locked || stale) return;
    if (!request || !target) {
      setNotice(!request ? (vi ? 'Thử “đổi bài thứ hai”, hoặc thêm “ngắn hơn”.' : 'Try “replace track 2”, or add “with a shorter song”.')
        : (vi ? 'Bản nháp chưa có dòng này.' : 'This row is outside the draft.'));
      return;
    }
    if (changedTarget) return;
    const replacement = draftReplacement(request, rows, pool, goal, excluded);
    if (!replacement) {
      setNotice(vi ? 'Chưa có bài thay phù hợp trong hàng chờ hoặc Yêu thích.' : 'No matching replacement in the queue or favourites.');
      return;
    }
    setCompare({rows, index:request.index, candidate:replacement});
    setCommand(undefined);
  }
  const seconds = rows.reduce((sum, r) => sum + measuredSeconds(r.track), 0);
  const unknown = rows.filter((r) => !measuredSeconds(r.track)).length;
  const comparing = !stale && compare?.rows === rows ? compare : undefined;
  const original = comparing && rows[comparing.index];
  const room = original && goal !== 'five' ? goal * 60 - seconds + measuredSeconds(original.track) : undefined;
  const alternatives = useMemo(() => {
    if (!comparing || !original) return [];
    const used = new Set(rows.map(r => r.track.id));
    const remaining = pool.filter(row => !used.has(row.track.id) && !excluded.has(row.track.id));
    const fit = (row: SessionRow) => room === undefined ||
      (measuredSeconds(row.track) > 0 && measuredSeconds(row.track) <= room);
    // Keep three ready-to-use alternatives visible and a few other choices for inspection.
    return [...remaining.filter(fit).slice(0, 3), ...remaining.filter(row => !fit(row)).slice(0, 3)];
  }, [comparing, original, rows, pool, excluded, room]);
  const candidate = comparing?.candidate;
  const comparison = original && candidate && compareRecordings(original.track, candidate.track, room);
  useEffect(() => {
    if (!candidate) return;
    const frame = requestAnimationFrame(() => focusControl(comparisonHeading.current));
    return () => cancelAnimationFrame(frame);
  }, [candidate]);
  const styleName =
    style === 'variety'
      ? vi
        ? 'Xen kẽ nghệ sĩ'
        : 'Artist rotation'
      : vi
        ? 'Ưu tiên bài thích'
        : 'Favourites first';
  const goalName = goal === 'five' ? (vi ? '5 bài' : '5 songs') : goal + (vi ? ' phút' : ' min');
  const playlistName = styleName + ' · ' + goalName;
  const signature = JSON.stringify([playlistName, rows.map((r) => r.track.id)]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sample.current?.abort();
    };
  }, []);
  useEffect(() => {
    sample.current?.abort();
    setSampleId('');
    setNotice('');
  }, [rows, stale, isOnline, isPlaying, comparing]);
  const sampleState = useRef({ rows, stale, isOnline, isPlaying, candidate });
  sampleState.current = { rows, stale, isOnline, isPlaying, candidate };

  useEffect(() => {
    if (!pending) return;
    setPending(undefined);
    applying.current = false;
    if (queue === pending) {
      showToast(vi ? 'Đã xếp phiên nghe ngay sau bài hiện tại' : 'Session queued after this song');
      openQueue();
    } else
      setNotice(
        vi ? 'Hàng chờ vừa đổi. Hãy xem lại danh sách.' : 'The queue changed. Review the list again.'
      );
  }, [pending, queue, openQueue, showToast, vi]);

  async function audition(track: Track) {
    sample.current?.abort();
    if (sampleId === track.id) {
      setSampleId('');
      return;
    }
    const url = sampleUrl(track);
    if (!url) return;
    const owner = new AbortController();
    sample.current = owner;
    setSampleId(track.id);
    setNotice('');
    const failed = () => {
      if (alive.current && !owner.signal.aborted)
        setNotice(vi ? 'Không mở được đoạn nghe thử.' : 'This sample could not be played.');
    };
    const recheck = async () => {
      const live = sampleState.current;
      if (
        owner.signal.aborted ||
        live.stale ||
        !live.isOnline ||
        live.isPlaying ||
        (!live.rows.some((r) => r.track === track) && live.candidate?.track !== track) ||
        sampleUrl(track) !== url
      )
        throw Error('Sample changed');
    };
    try {
      await mixSampleAudio.play(
        url,
        (reason) => {
          if (reason === 'failed') failed();
          if (alive.current && sample.current === owner) setSampleId('');
        },
        { signal: owner.signal, recheck }
      );
    } catch {
      failed();
      if (alive.current && sample.current === owner) setSampleId('');
    }
  }
  async function save() {
    if (savingRef.current || saved === signature || stale || !rows.length) return;
    savingRef.current = true;
    setSaving(true);
    setNotice('');
    try {
      const ok = await saveAiDjPlaylistChecked(
        playlistName,
        rows.map((r) => r.track),
        ''
      );
      if (alive.current) {
        if (ok) setSaved(signature);
        setNotice(
          ok
            ? vi
              ? 'Đã lưu playlist vào Thư viện.'
              : 'Playlist saved to Library.'
            : vi
              ? 'Chưa lưu được playlist.'
              : 'Could not save the playlist.'
        );
      }
    } catch {
      if (alive.current) setNotice(vi ? 'Chưa lưu được playlist.' : 'Could not save the playlist.');
    } finally {
      savingRef.current = false;
      if (alive.current) setSaving(false);
    }
  }
  function apply() {
    if (stale || !rows.length || applying.current || savingRef.current) return;
    const next = queueListeningSession(
      base.queue,
      base.index,
      base.token,
      rows.map((r) => r.track)
    );
    if (next) {
      applying.current = true;
      setPending(next);
    } else
      setNotice(
        vi ? 'Hàng chờ vừa đổi. Hãy xem lại trước khi xếp.' : 'Queue changed. Review before applying.'
      );
  }
  const cover = (t: Track) =>
    devicePlaybackOnly(t, isOnline) ? deviceArtwork(t, downloads[t.id]?.artworkLocalUri) : t.artworkUrl;
  const locked = saving || !!pending;
  const modeTitle = (mode: SessionStyle) =>
    mode === 'variety'
      ? vi
        ? 'Xen kẽ nghệ sĩ'
        : 'Artist rotation'
      : vi
        ? 'Ưu tiên bài thích'
        : 'Favourites first';
  const goalTitle = (g: SessionGoal) =>
    g === 'five' ? (vi ? '5 bài' : '5 songs') : g + (vi ? ' phút' : ' min');
  const sampleHint = isPlaying && isOnline && (rows.some((r) => !!sampleUrl(r.track)) || !!(candidate && sampleUrl(candidate.track)));
  return (
    <View style={s.screen} testID="session-studio">
      <View style={s.header}>
        <Tap
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel={vi ? 'Về trình phát' : 'Back to player'}
          style={s.icon}
        >
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Tap>
        <Text style={s.headerText}>{review ? (vi?'So sánh bản thu':'Compare recordings') : (vi?'Phiên nghe':'Listening session')}</Text>
      </View>
      <ScrollView contentContainerStyle={s.content}>
        {review && <Text style={s.linkText}>{vi?'Chọn bài cần đổi trong bản nháp để xem các bản thay.'
          :'Choose a draft track to review its replacements.'}</Text>}
        <View style={s.hero}>
          <View style={s.heroText}>
            <Text style={s.heroCaption} numberOfLines={1}>
              {(vi ? 'Sau bài: ' : 'After: ') + (currentTrack?.title ?? '')}
            </Text>
            <Text style={s.heroTitle}>{styleName}</Text>
            <Text style={s.heroMeta}>
              {rows.length} {vi ? 'bài' : 'songs'} ·{' '}
              {unknown
                ? seconds
                  ? clock(seconds) + ' + ?'
                  : vi
                    ? 'Chưa rõ thời lượng'
                    : 'Duration unknown'
                : clock(seconds)}
            </Text>
          </View>
          {!!rows.length && (
            <View style={s.sleeves}>
              {rows
                .slice(0, 3)
                .reverse()
                .map((row, i, a) => (
                  <ArtworkImage
                    key={row.track.id}
                    source={{ uri: cover(row.track) }}
                    fallbackSeed={row.track.id}
                    style={[
                      s.sleeve,
                      {
                        right: (a.length - 1 - i) * 10,
                        top: (a.length - 1 - i) * 6,
                        transform: [{ rotate: i === a.length - 1 ? '0deg' : '-8deg' }],
                      },
                    ]}
                  />
                ))}
            </View>
          )}
        </View>
        <Text style={s.heading}>{vi ? 'Bạn muốn nghe bao lâu?' : 'How long do you have?'}</Text>
        <View style={s.options}>
          {(['five', 15, 30] as const).map((g) => (
            <Tap
              key={g}
              accessibilityRole="button"
              accessibilityState={{ selected: goal === g }}
              disabled={locked}
              style={[s.chip, goal === g && s.active]}
              onPress={() => { if (g !== goal) { setEdit(undefined); setCompare(undefined); setGoal(g); } }}
            >
              <Text style={[s.chipText, goal === g && s.activeText]}>{goalTitle(g)}</Text>
            </Tap>
          ))}
        </View>
        <View style={s.options}>
          {(['variety', 'favourites'] as const).map((mode) => (
            <Tap
              key={mode}
              accessibilityRole="button"
              accessibilityLabel={modeTitle(mode)}
              accessibilityState={{ selected: style === mode }}
              disabled={locked}
              style={[s.mode, style === mode && s.modeOn]}
              onPress={() => { if (mode !== style) { setEdit(undefined); setCompare(undefined); setStyle(mode); } }}
            >
              <Ionicons
                name={mode === 'variety' ? 'git-branch-outline' : 'heart-outline'}
                size={17}
                color={style === mode ? '#ffd78b' : '#c0baba'}
              />
              <Text style={s.modeText}>{modeTitle(mode)}</Text>
            </Tap>
          ))}
        </View>
        <Text style={s.heading}>{vi ? 'Thứ tự phát' : 'Running order'}</Text>
        <Text style={s.hint}>
          {goal === 'five'
            ? vi
              ? 'Chọn từ hàng chờ và bài đã thích.'
              : 'From your queue and liked songs.'
            : vi
              ? 'Chỉ chọn bài có thời lượng xác định, vừa với thời gian bạn chọn.'
              : 'Only songs with known durations that fit your time.'}
        </Text>
        {(!!rows.length || !!command) && <View style={s.command}>
          <TextInput accessibilityLabel={vi ? 'Chỉnh phiên nghe bằng lời' : 'Edit session by request'}
            placeholder={vi ? 'Đổi bài thứ hai ngắn hơn' : 'Replace track 2 with a shorter song'}
            placeholderTextColor="#b7aeb4" maxLength={160} style={s.commandInput} value={command?.text ?? ''}
            editable={!locked} onChangeText={text => {setNotice(''); setCommand(old => text ? {text, rows:old?.rows ?? rows} : undefined);}}
            onSubmitEditing={reviewCommand} returnKeyType="go"/>
          {!!command && <Tap accessibilityRole="button" disabled={stale || locked} style={s.link}
            onPress={() => {
              if (changedTarget && target) { setCommand({...command,rows}); setNotice(''); }
              else reviewCommand();
            }}><Text style={s.linkText}>{changedTarget && target
              ? (vi ? 'Danh sách đã đổi · Chọn lại ' : 'List changed · Select ') + target.track.title
              : (vi ? 'Xem bài thay' : 'Review replacement')}</Text></Tap>}
        </View>}
        {sampleHint && (
          <Tap accessibilityRole="button" style={s.link} onPress={togglePlay}>
            <Text style={s.linkText}>
              {vi ? 'Tạm dừng bài hiện tại để nghe thử' : 'Pause current song to audition samples'}
            </Text>
          </Tap>
        )}
        {!rows.length && (
          <Text style={s.empty}>
            {vi
              ? 'Chưa có bài phù hợp. Thử đổi thời lượng hoặc thêm bài vào Yêu thích.'
              : 'No songs fit. Try another duration or like more songs.'}
          </Text>
        )}
        {rows.map(({ track, liked, queued }, i) => (
          <React.Fragment key={track.id}>
          <View style={s.row} testID="session-track">
            <Text style={s.rank}>{String(i + 1).padStart(2, '0')}</Text>
            <ArtworkImage source={{ uri: cover(track) }} fallbackSeed={track.id} style={s.art} />
            <View style={s.rowText}>
              <Text numberOfLines={1} style={s.song}>
                {track.title}
              </Text>
              <Text numberOfLines={1} style={s.hint}>
                {track.artist} · {measuredSeconds(track) ? clock(measuredSeconds(track)) : '?'}
                {liked ? ' ♥' : ''}
              </Text>
              {!queued && <Text style={s.newTrack}>{vi ? 'Từ bài đã thích' : 'From liked songs'}</Text>}
            </View>
            {isOnline && sampleUrl(track) && !(comparing?.index === i && candidate) && (
              <Tap
                disabled={stale || isPlaying || locked}
                accessibilityRole="button"
                accessibilityLabel={
                  (sampleId === track.id
                    ? vi
                      ? 'Dừng nghe thử '
                      : 'Stop sample '
                    : vi
                      ? 'Nghe thử '
                      : 'Sample ') + track.title
                }
                onPress={() => void audition(track)}
                style={[s.icon, (isPlaying || stale) && s.dim]}
              >
                <Ionicons
                  name={sampleId === track.id ? 'stop' : 'headset-outline'}
                  size={17}
                  color="#ffd78b"
                />
              </Tap>
            )}
            <Tap accessibilityRole="button" disabled={stale || locked}
              ref={button => { if (button) rowButtons.current.set(track.id, button); else rowButtons.current.delete(track.id); }}
              accessibilityLabel={(vi ? 'Chọn bài thay cho ' : 'Find a replacement for ') + track.title}
              onPress={() => setCompare({rows, index:i})} style={s.icon}>
              <Ionicons name="swap-horizontal" size={18} color="#ffd78b"/>
            </Tap>
            <Tap
              accessibilityRole="button"
              accessibilityLabel={(vi ? 'Bỏ khỏi phiên: ' : 'Skip in session: ') + track.title}
              disabled={locked || stale}
              onPress={() => {
                setCompare(undefined);
                if (activeEdit) {
                  const afterRemoval = rows.filter(row => row.track !== track);
                  setEdit({plan:planned, rows:afterRemoval, excluded:new Set([...excluded, track.id])});
                } else setOmitted(old => new Set([...old, track.id]));
              }}
              style={s.icon}
            >
              <Ionicons name="remove-circle-outline" size={19} color="#b4adb4" />
            </Tap>
          </View>
          {comparing?.index === i && <View style={s.compareCard} testID="session-replacements">
            <Text style={s.song}>{vi ? 'Chọn bài thay cho' : 'Replace'} · {track.title}</Text>
            {room !== undefined && <Text style={s.hint}>{vi ? 'Quỹ cho bài thay' : 'Time available'} · {clock(room)}</Text>}
            {candidate && comparison ? <>
              <View ref={comparisonHeading} accessible accessibilityRole="header" tabIndex={Platform.OS === 'web' ? -1 : undefined}>
                <Text style={s.song}>{vi ? 'So sánh hai bản' : 'Compare recordings'}</Text>
              </View>
              {[track, candidate.track].map((version, index) => {
                const duration = index === 0 ? comparison.leftSeconds : comparison.rightSeconds;
                const sampleAvailable = isOnline && !!sampleUrl(version);
                return <View key={version.id} style={s.comparisonItem}>
                  <Text style={s.hint}>{index === 0 ? (vi ? 'Đang chọn' : 'Current choice') : (vi ? 'Bản thay' : 'Replacement')}</Text>
                  <Text style={s.song}>{version.title}</Text>
                  <Text style={s.hint}>{version.artist}{version.album ? ' · ' + version.album : ''}</Text>
                  <Text style={s.hint}>{duration ? clock(duration) :
                    version.durationEstimated && Number.isFinite(version.durationSec) && version.durationSec > 0
                      ? (vi ? 'Khoảng ' : 'About ') + clock(Math.ceil(version.durationSec))
                      : (vi ? 'Chưa rõ thời lượng' : 'Unknown duration')}</Text>
                  <Text style={s.hint}>{downloads[version.id] ? (vi ? 'Đã tải về' : 'Downloaded') : sampleAvailable
                    ? (vi ? 'Có đoạn mẫu' : 'Sample available') : (vi ? 'Chưa có đoạn mẫu' : 'Sample unavailable')}</Text>
                  {sampleAvailable && <Tap accessibilityRole="button" disabled={locked || isPlaying}
                    onPress={() => void audition(version)} style={s.link}>
                    <Text style={s.linkText}>{sampleId === version.id ? (vi ? 'Dừng nghe thử' : 'Stop sample') : (vi ? 'Nghe thử' : 'Play sample')} · {version.title}</Text>
                  </Tap>}
                </View>;
              })}
              <Text style={s.hint}>{comparison.relationship === 'same_recording' ? (vi ? 'Cùng bản thu' : 'Same recording') :
                comparison.relationship === 'different_recordings' ? (vi ? 'Hai bản thu khác nhau' : 'Different recordings') :
                (vi ? 'Chưa xác minh hai phiên bản có cùng bản thu' : 'Recording relationship unverified')}</Text>
              {room !== undefined && <Text style={s.song} accessibilityLiveRegion="polite">
                {comparison.difference === undefined ? (vi ? 'Chưa xác minh vừa quỹ thời gian' : 'Time fit unverified')
                  : comparison.difference < 0 ? (vi ? 'Vượt quỹ ' : 'Over by ') + clock(-comparison.difference)
                  : (vi ? 'Vừa quỹ · còn ' : 'Fits · spare ') + clock(comparison.difference)}
              </Text>}
              {room !== undefined && comparison.rightSeconds > 0 && <Text style={s.hint}>
                {vi ? 'Tổng sau khi thay' : 'Total after replacement'} · {clock(seconds - comparison.leftSeconds + comparison.rightSeconds)}
              </Text>}
              <Tap accessibilityRole="button" disabled={locked || !comparison.canReplace}
                style={[s.primary, s.compareUse, !comparison.canReplace && s.dim]} onPress={() => {
                  const live = sampleState.current;
                  if (live.stale || live.rows !== rows || live.candidate !== candidate || !comparison.canReplace) return;
                  setEdit({plan:planned, excluded, previous:rows, rows:rows.map((item, index) => index === i ? candidate : item)});
                  closeComparison(candidate.track.id);
                }}>
                <Text style={s.primaryText}>{vi ? 'Dùng bản này' : 'Use this recording'}</Text>
              </Tap>
              <Tap accessibilityRole="button" style={s.link}
                onPress={() => setCompare({rows, index:i})}><Text style={s.linkText}>{vi ? 'Chọn bản khác' : 'Choose another recording'}</Text></Tap>
            </> : <>
              {alternatives.length === 0 && <Text style={s.hint}>{vi ? 'Không còn bài thay trong nguồn đang dùng.' : 'No alternatives in the current sources.'}</Text>}
              {alternatives.map(row => <Tap key={row.track.id} disabled={locked} accessibilityRole="button"
                accessibilityLabel={(vi ? 'So sánh với ' : 'Compare with ') + row.track.title}
                style={s.alternative} onPress={() => setCompare({rows, index:i, candidate:row})}>
                <View style={s.rowText}>
                  <Text style={s.song}>{row.track.title}</Text>
                  <Text style={s.hint}>{row.track.artist} · {measuredSeconds(row.track) ? clock(measuredSeconds(row.track)) : '?'}</Text>
                </View>
                <Ionicons name="swap-horizontal" size={21} color="#ffd78b"/>
              </Tap>)}
            </>}
            <Tap accessibilityRole="button" style={s.link} onPress={() => closeComparison(track.id)}><Text style={s.linkText}>{vi ? 'Giữ bài cũ' : 'Keep this song'}</Text></Tap>
          </View>}
          </React.Fragment>
        ))}
        {activeEdit?.previous && <Tap disabled={locked || stale} accessibilityRole="button" style={s.link} onPress={() => {
          const previous = activeEdit.previous;
          setEdit(!previous || previous === planned ? undefined : {plan:planned, excluded, rows:previous});
          setCompare(undefined);
        }}><Text style={s.linkText}>{vi?'Hoàn tác đổi bài':'Undo replacement'}</Text></Tap>}
        {!!excluded.size && (
          <Tap
            disabled={locked}
            accessibilityRole="button"
            style={s.link}
            onPress={() => { setEdit(undefined); setCompare(undefined); setOmitted(new Set()); }}
          >
            <Text style={s.linkText}>
              {activeEdit ? (vi ? 'Khôi phục bản nháp ban đầu' : 'Restore original draft') : (vi ? 'Khôi phục bài đã bỏ' : 'Restore omitted songs')} ({excluded.size})
            </Text>
          </Tap>
        )}
      </ScrollView>
      <View style={s.footer}>
        {!!notice && (
          <Text style={s.hint} accessibilityLiveRegion="polite">
            {notice}
          </Text>
        )}
        {stale ? (
          <Tap
            accessibilityRole="button"
            style={s.primary}
            onPress={() => {
              setBase({ queue, index: queueIndex, token });
              setEdit(undefined);
              setCompare(undefined);
              setNotice('');
            }}
          >
            <Text style={s.primaryText}>{vi ? 'Danh sách đã đổi · Làm mới' : 'List changed · Refresh'}</Text>
          </Tap>
        ) : (
          <View style={s.actions}>
            <Tap
              accessibilityRole="button"
              accessibilityLabel={
                saved === signature ? (vi ? 'Đã lưu' : 'Saved') : vi ? 'Lưu playlist' : 'Save playlist'
              }
              disabled={locked || !!comparing || !rows.length || saved === signature}
              onPress={() => void save()}
              style={[s.secondary, (!rows.length || saved === signature) && s.dim]}
            >
              <Ionicons
                name={saved === signature ? 'checkmark' : 'bookmark-outline'}
                size={17}
                color="white"
              />
              <Text style={s.modeText}>
                {saving
                  ? vi
                    ? 'Đang lưu…'
                    : 'Saving…'
                  : saved === signature
                    ? vi
                      ? 'Đã lưu'
                      : 'Saved'
                    : vi
                      ? 'Lưu playlist'
                      : 'Save playlist'}
              </Text>
            </Tap>
            <Tap
              accessibilityRole="button"
              disabled={locked || !!comparing || !rows.length}
              onPress={shuffle ? toggleShuffle : repeatMode === 'ONE' ? cycleRepeat : apply}
              style={[s.primary, !rows.length && s.dim]}
            >
              <Text style={s.primaryText}>
                {shuffle
                  ? vi
                    ? 'Tắt trộn bài'
                    : 'Turn off shuffle'
                  : repeatMode === 'ONE'
                    ? vi
                      ? 'Tắt lặp một bài'
                      : 'Leave repeat-one'
                    : vi
                      ? 'Xếp phát tiếp'
                      : 'Queue session next'}
              </Text>
            </Tap>
          </View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#191619',
    borderRadius: 22,
    overflow: 'hidden',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 760,
  },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, minHeight: 48 },
  headerText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  content: { paddingHorizontal: 16, paddingBottom: 20, gap: 10 },
  hero: {
    minHeight: 115,
    borderRadius: 19,
    padding: 16,
    backgroundColor: '#48382d',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroText: { flex: 1, gap: 4 },
  heroCaption: { fontSize: 12, color: '#edd4ad' },
  heroTitle: { fontSize: 26, color: '#fff6e8', fontWeight: '800' },
  heroMeta: { color: '#ffe4ba', fontSize: 15, fontVariant: ['tabular-nums'] },
  sleeves: { width: 88, height: 78 },
  sleeve: {
    position: 'absolute',
    width: 65,
    height: 65,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#8b756c',
  },
  command: {gap:2},
  commandInput: {color:"#fff",backgroundColor:"#302b30",borderRadius:10,paddingHorizontal:12,minHeight:44},
  heading: { fontSize: 17, fontWeight: '700', color: '#fff', marginTop: 8 },
  options: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  chip: {
    minHeight: 42,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#302b30',
  },
  active: { backgroundColor: '#f5cc88' },
  chipText: { fontWeight: '700', color: '#ddd5da' },
  activeText: { color: '#21180d' },
  mode: {
    minHeight: 44,
    flexGrow: 1,
    paddingHorizontal: 8,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#474047',
    borderRadius: 10,
  },
  modeOn: { borderColor: '#bb945c', backgroundColor: '#382e26' },
  modeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  hint: { fontSize: 12, color: '#c4bdc4', lineHeight: 17 },
  empty: { paddingVertical: 16, color: '#ddd5da' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 50,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#494249',
  },
  rank: { width: 21, color: '#c4a673', fontVariant: ['tabular-nums'], fontSize: 12 },
  art: { width: 38, height: 38, borderRadius: 7 },
  rowText: { flex: 1 },
  song: { color: '#fff', fontWeight: '700', fontSize: 14 },
  newTrack: { fontSize: 11, color: '#f5cc88' },
  icon: { minWidth: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.45 },
  link: { paddingVertical: 10 },
  linkText: { color: '#ffd78b' },
  compareCard: {padding:12, gap:5, borderRadius:14, borderWidth:1, borderColor:'#65504e', backgroundColor:'#2d2428'},
  comparisonItem: {padding:10, gap:3, borderRadius:9, backgroundColor:'#3d3034'},
  compareUse: {marginTop:5},
  alternative: {flexDirection:'row', alignItems:'center', gap:10, minHeight:54, paddingVertical:7, borderBottomWidth:StyleSheet.hairlineWidth, borderColor:'#67515b'},
  footer: { padding: 12, gap: 6, borderTopWidth: 1, borderColor: '#393239', backgroundColor: '#211d20' },
  actions: { flexDirection: 'row', gap: 8 },
  primary: {
    flexGrow: 1,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: '#f5cc88',
    paddingHorizontal: 10,
  },
  primaryText: { color: '#23190e', fontWeight: '800', fontSize: 14 },
  secondary: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#383238',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 5,
  },
});
