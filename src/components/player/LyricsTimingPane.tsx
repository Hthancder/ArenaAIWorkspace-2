// The lyrics editor's sync tab: time your lyrics while the song plays, by line or word by word.
//
//  top    transport (±3 s, play, slow-down 1× / 0.75× / 0.5×, undo / redo, tools) + a seek bar
//         marked with every timed line
//  Lines  every line with its time; the selected one opens its tools (nudge, hear, clear, voice,
//         edit, insert, merge, delete, split repeats, → words); a big button stamps the selected
//         line as it starts and moves on
//  Words  word-by-word timing of one line (LyricsWordPane)
//  tools  move every time at once, word timing for every line in one go, clean up, copy as LRC,
//         finger lag — tucked behind ⋯ so the screen stays calm

import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {AppActivity,useOnScreen} from '../../services/appActivity';
import {editorTimeline, editorTickPaths, nextEditorIssue, type EditorTimeline} from '../../services/lyrics/editorTimeline';
import {indexEditorTimes,editorRowSignal} from '../../services/lyrics/editorPlayhead';
import { markVocalEnd } from '../../services/lyrics/vocalMarker';
import { fileOffsetSec } from '../../services/lyrics/lyricWords';
import { TapFlush } from '../../services/lyrics/tapBatch';
import { FlatList, LayoutChangeEvent, Platform, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Svg, {Path} from 'react-native-svg';
import { useHolySic } from '../../context/HolySicContext';
import { audioEngine } from '../../services/audio/audioEngine';
import { PlaybackClock, usePositionSec } from '../../services/audio/playbackClock';
import {
  deleteLine,
  batchWordTiming,
  editWords,
  fmtLrcTime,
  insertLine,
  lineEndOf,
  LrcRow,
  LrcVoice,
  lrcIssues,
  lrcRowAt,
  lrcRows,
  mergeWithNext,
  nextUntimedRow,
  parseLrcLine,
  setLineVoice,
  setLrcTime,
  shiftAllTimes,
  shiftLrcTimes,
  splitRepeats,
  splitEveryRepeat,
} from '../../services/lyrics/lrcEdit';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { LyricsDraftPreview } from './LyricsDraftPreview';
import { LyricsWordPane } from './LyricsWordPane';
import { TapPad } from './TapPad';
import { setLineText } from '../../services/lyrics/lyricsTextView';
import { useLitWords, useLyricNow } from './useLyricNow';
import { ScrubBar } from './ScrubBar';

const mmss = (s: number) => {
  const c = Math.max(0, Math.floor(s));
  return `${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`;
};

type Level = 'lines' | 'words';
/** lyrics time now; `tap` takes off the finger lag (and `ageSec`, how late the touch arrived) */
export type NowLyr = (tap?: boolean, ageSec?: number) => number;
// remembered while the app runs
let lastLevel: Level = 'lines';
let lastPreview = true;
// the selected line's less-used tools shown (remembered while the app runs)
let lastMoreTools = false;
const SPEEDS = [1, 0.75, 0.5] as const;
const LEADS = [0, 0.03, 0.05, 0.08, 0.12, 0.16] as const;

export const LyricsTimingPane: React.FC<{
  rangeTool: React.ReactNode;
  text: string;
  /** a change the user made (the editor keeps the undo history) */
  onChange: (next: string) => void;
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;
  durationSec: number;
}> = ({ rangeTool, text, onChange, canUndo, onUndo, canRedo, onRedo, durationSec }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const {
    palette,
    prefs,
    updatePrefs,
    haptic,
    isPlaying,
    togglePlay,
    seekTo,
    lyricsOffsetSec: playbackOffsetSec,
    queuePlaybackToken,
    isBuffering,
    showToast,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const songToken=queuePlaybackToken();
  const {width:windowWidth}=useWindowDimensions();
  const [narrow,setNarrow]=useState(()=>windowWidth-32<414);
  const [largeType, setLargeType] = useState(false);
  const [lineSpace, setLineSpace] = useState(0);
  const [peek, setPeek] = useState(false);
  // Nothing here follows the clock: the parts that move with the music (seek bar, clock, the
  // singing line, chips, playhead) each redraw on their own, so this pane — and the lines list or
  // the word editor in it — renders only when something really changes.
  const rows = useMemo(() => lrcRows(text), [text]);
  // the "out of order" check can wait until the tapping settles
  const settledText = useDeferredValue(text);
  const issues = useMemo(() => lrcIssues(settledText), [settledText]);
  const [untimed,wordTimed]=useMemo(()=>{let untimed=0,words=0;for(const row of rows){if(row.time===null)untimed++;if(row.wordTimed)words++;}return [untimed,words];},[rows]);
  const lead = typeof prefs.lyricsTapLead === 'number' ? prefs.lyricsTapLead : 0.05;

  const [level, setLevelRaw] = useState<Level>(lastLevel);
  const setLevel = useCallback((l: Level) => {
    lastLevel = l;
    setLevelRaw(l);
  }, []);
  const [tools, setTools] = useState(false);
  const [reviewTiming,setReviewTiming]=useState(false);
  const reviewTrigger=useRef<View>(null),reviewClose=useRef<View>(null);
  const [preview, setPreviewRaw] = useState(lastPreview);
  const setPreview = useCallback((v: boolean) => {
    lastPreview = v;
    setPreviewRaw(v);
  }, []);
  // A live preview and a two-line editor cannot share a very short viewport.
  // Keep the user's preference; in that case the same eye opens a full preview.
  const tight = level === 'lines' && lineSpace > 0 && lineSpace < (largeType ? 350 : 268);
  const previewVisible = preview && (!tight || peek);
  const hidePreview = useCallback(() => {
    if (tight) setPeek(false);
    else setPreview(false);
  }, [tight, setPreview]);

  // ── playback speed (only while the editor is open) ──
  const [speed, setSpeed] = useState(1);
  useEffect(() => () => audioEngine.setTempRate(null), []);
  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length];
    haptic('selection');
    setSpeed(next);
    audioEngine.setTempRate(next === 1 ? null : next);
  };

  // ── time ──
  // Editing uses original LRC time. A rendered preview has already applied [offset].
  const fileOffset = useMemo(() => fileOffsetSec(text), [text]);
  const lyricsOffsetSec = playbackOffsetSec - fileOffset;
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const offRef = useRef(lyricsOffsetSec);
  offRef.current = lyricsOffsetSec;
  const leadRef = useRef(lead);
  leadRef.current = lead;
  /** lyrics time now; for a tap the finger's lag (in song time at this speed) comes off */
  //  `ageSec`: how long ago the finger really landed (the app may have been busy a moment) —
  //  the song kept playing meanwhile, so that much song time comes off too
  const nowLyr = useCallback<NowLyr>((tap?: boolean, ageSec = 0) => {
    const p = audioEngine.positionNow() ?? PlaybackClock.now(playingRef.current);
    const lag =
      tap && playingRef.current
        ? (leadRef.current + Math.max(0, ageSec)) * PlaybackClock.rate()
        : 0;
    return p - offRef.current - lag;
  }, []);
  const dur = durationSec > 0 ? durationSec : 0;
  const rawDuration = dur ? Math.max(0, dur - lyricsOffsetSec) : 0;
  const stopAt = useRef<{ to: number; at: number; started:boolean } | null>(null);
  const [rangeArmed,setRangeArmed]=useState(false);
  const cancelAudition = useCallback(() => {
    if (!stopAt.current) return;
    stopAt.current = null;
    setRangeArmed(false);
  }, []);
  const seek = useCallback(
    (sec: number, play = false) => {
      // A new seek is a new listener intent. Don't pause it at an old audition's end.
      cancelAudition();
      seekTo(Math.max(0, dur ? Math.min(dur - 0.3, sec) : sec));
      if (play && !playingRef.current) togglePlay();
    },
    [dur, seekTo, togglePlay, cancelAudition]
  );
  const seekLyr = useCallback((t: number, play = false) => seek(t + offRef.current, play), [seek]);

  // hear just a piece (a word, a line) and stop by itself at its end
  const seekPreview = useCallback((t: number) => seek(t + playbackOffsetSec), [seek, playbackOffsetSec]);
  const playRange = useCallback(
    (from: number, to: number) => {
      seekLyr(from, true);
      stopAt.current = { to: to + offRef.current, at: Date.now(), started:playingRef.current };
      setRangeArmed(true);
    },
    [seekLyr]
  );
  useEffect(() => {
    if(!rangeArmed)return; // ordinary playback must not poll for an audition nobody requested
    if(!isPlaying){
      if(stopAt.current?.started){stopAt.current=null;setRangeArmed(false);return;}
      const stale=setTimeout(()=>{stopAt.current=null;setRangeArmed(false);},1500);
      return ()=>clearTimeout(stale);
    }
    if(stopAt.current)stopAt.current.started=true;
    const id=setInterval(()=>{
      const r=stopAt.current;if(!r||Date.now()-r.at<250)return;
      if((audioEngine.positionNow() ?? PlaybackClock.now(true))>=r.to){stopAt.current=null;setRangeArmed(false);togglePlay();}
    },40);
    return ()=>clearInterval(id);
  },[rangeArmed,isPlaying,togglePlay]);

  // The playback owner already holds this track at its natural end during editing.
  // Merely keeping Sync open must not seek or pause the song early.
  // the line being worked on: the first one without a time, to start with
  const [cursor, setCursor] = useState(() => {
    const active = lrcRowAt(rows, PlaybackClock.now(isPlaying) - lyricsOffsetSec);
    const next = nextUntimedRow(rows, active);
    return next >= 0 ? next : Math.max(0, active);
  });
  const at = Math.min(cursor, Math.max(0, rows.length - 1));

  const timingMap=useMemo(()=>editorTimeline(rows,text,lyricsOffsetSec,dur),[rows,text,lyricsOffsetSec,dur]);
  const ordering=useMemo(()=>[...new Set(issues.filter(issue=>issue.kind!=='untimed').map(issue=>issue.row))],
    [issues]);
  const canReview=!!(timingMap.missing.length||timingMap.outside.length||ordering.length);
  const goIssue=(kind:'missing'|'order'|'outside')=>{
    const candidates=kind==='order'
      ?(settledText===text?ordering:[...new Set(lrcIssues(text).filter(issue=>issue.kind!=='untimed').map(issue=>issue.row))])
      :timingMap[kind];
    const next=nextEditorIssue(candidates,at);
    if(next===undefined)return;
    haptic('selection');
    setLevel('lines');setTools(false);setReviewTiming(false);setPeek(false);setCursor(next);
  };
  const reviewLabel=vi?'Kiểm tra mốc lời':'Review lyric timings';
  const closeReview=()=>{
    setReviewTiming(false);
    if(Platform.OS==='web')reviewTrigger.current?.focus();
  };
  useEffect(()=>{
    if(!reviewTiming||Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>reviewClose.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[reviewTiming]);
  const reviewKeys=Platform.OS==='web'?{onKeyUp:(e:React.KeyboardEvent)=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeReview()}
  }}:{};
  const reviewProgress=<View style={{flex:1,minWidth:0}}>
    <Text style={s.count} numberOfLines={1}>
      {vi?`${rows.length-untimed}/${rows.length} có giờ`:`${rows.length-untimed}/${rows.length} lines timed`}
    </Text>
    <Text style={s.countDim} numberOfLines={1}>
      {vi?`${wordTimed} nhảy chữ`:`${wordTimed} word-synced`}
      {canReview?' · '+(vi?'Rà lại':'Review'):''}
    </Text>
  </View>;

  // the live preview card (made once per change, so the panes under it can skip re-rendering)
  const compactPreview = level !== 'words';
  const previewCard = useMemo(
    () =>
      previewVisible ? (
        <LyricsDraftPreview
          compact={compactPreview}
          text={text}
          rows={rows}
          cursor={at}
          durationSec={dur}
          offset={playbackOffsetSec}
          isPlaying={isPlaying}
          onSeek={seekPreview}
          onHide={hidePreview}
        />
      ) : null,
    [previewVisible, compactPreview, text, rows, at, dur, playbackOffsetSec, isPlaying, seekPreview, hidePreview]
  );

  // ── tools ──
  const shiftAll = (d: number) => {
    haptic('selection');
    onChange(shiftAllTimes(text, d));
  };
  const wordsForAll = () => {
    const { text: t, count: made } = batchWordTiming(text, rawDuration, 'estimate');
    haptic('light');
    if (made) onChange(t);
    showToast(
      made
        ? vi
          ? `Đã ước lượng giờ chữ cho ${made} dòng — chỉnh lại ở “Theo chữ”`
          : `Estimated word timing on ${made} lines — refine in “Words”`
        : vi
          ? 'Không còn dòng nào cần ước lượng'
          : 'No lines left to estimate'
    );
  };
  const clearAllWords = () => {
    const { text: t } = batchWordTiming(text, rawDuration, 'clear');
    haptic('light');
    onChange(t);
  };
  const splitAllRepeats=()=>{
    const draft=splitEveryRepeat(text);
    if(draft===text)return;
    haptic('light');onChange(draft);
  };

  if (!rows.length) {
    return (
      <View style={s.empty}>
        <Ionicons name="create-outline" size={24} color={c.text3} />
        <Text style={s.emptyText}>
          {vi
            ? 'Chưa có lời. Gõ hoặc dán lời ở tab “Soạn lời” trước, mỗi câu một dòng.'
            : 'No lyrics yet. Type or paste them in “Write” first, one line each.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={{flex:1}} onLayout={e=>setNarrow(e.nativeEvent.layout.width<414)}>
      {/* transport */}
      <View style={[s.transport, narrow && {gap: 2}]}>
        <Tap
          feedback="opacity"
          onPress={() => seek(PlaybackClock.now(isPlaying) - 3)}
          style={s.tBtn}
          accessibilityLabel={vi ? 'Lùi 3 giây' : 'Back 3 seconds'}
        >
          <Ionicons name="play-back" size={15} color={c.text} />
        </Tap>
        <Tap
          onPress={() => {
            haptic('selection');
            cancelAudition();
            togglePlay();
          }}
          style={[s.playBtn, { backgroundColor: palette.accent }]}
          accessibilityLabel={isPlaying ? (vi ? 'Tạm dừng' : 'Pause') : vi ? 'Phát' : 'Play'}
        >
          <Ionicons name={isPlaying ? 'pause' : 'play'} size={20} color={palette.onAccent} />
        </Tap>
        <Tap
          feedback="opacity"
          onPress={() => seek(PlaybackClock.now(isPlaying) + 3)}
          style={s.tBtn}
          accessibilityLabel={vi ? 'Tới 3 giây' : 'Forward 3 seconds'}
        >
          <Ionicons name="play-forward" size={15} color={c.text} />
        </Tap>
        <Tap
          feedback="opacity"
          onPress={cycleSpeed}
          style={[s.tBtn, speed !== 1 && { backgroundColor: palette.accent + '26' }]}
          accessibilityLabel={vi ? `Tốc độ ${speed}×` : `Speed ${speed}×`}
          accessibilityHint={
            vi ? 'Phát chậm để gắn chữ nhanh dễ hơn' : 'Slow down to time fast words'
          }
        >
          <Ionicons
            name="speedometer-outline"
            size={14}
            color={speed !== 1 ? palette.accent : c.text}
          />
          <Text maxFontSizeMultiplier={1.24} style={[s.tBtnText,speed!==1&&{color:palette.accent}]}>{speed}×</Text>
        </Tap>
        {/* the playing time, in lyrics time (where a tap would land) */}
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          {!narrow && <LiveClock offset={lyricsOffsetSec} isPlaying={isPlaying} />}
        </View>
        <UndoBtn canUndo={canUndo} onUndo={onUndo} vi={vi} />
        {!narrow&&<Tap
          feedback="opacity" onPress={()=>{haptic('selection');onRedo();}}
          disabled={!canRedo}
          style={[s.iBtn,!canRedo&&{opacity:.3}]}
          accessibilityRole="button" accessibilityLabel={vi?'Làm lại':'Redo'}>
          <Ionicons name="arrow-redo" size={16} color={c.text}/>
        </Tap>}
        <Tap
          feedback="opacity"
          onPress={() => {
            haptic('selection');
            TapFlush.run();
            setReviewTiming(false);
            setReviewTiming(false);setTools((v) => !v);
          }}
          style={[s.iBtn, tools && { backgroundColor: palette.accent + '26' }]}
          accessibilityLabel={vi ? 'Công cụ' : 'Tools'}
          accessibilityState={{ expanded: tools }}
        >
          <Ionicons name="ellipsis-horizontal" size={17} color={tools ? palette.accent : c.text} />
        </Tap>
      </View>

      {/* seek bar: tap anywhere to jump; ticks = timed lines (taller = word-timed) */}
      <View style={s.barRow}>
        {narrow && <View style={{width: largeType ? 106 : 72}}><LiveClock offset={lyricsOffsetSec} isPlaying={isPlaying} /></View>}
        <View style={{ flex: 1 }}>
          <SeekBar dur={dur} marks={timingMap.marks} token={songToken} seek={seek} />
        </View>
        <Text style={s.clockDim}>{dur ? mmss(dur) : ''}</Text>
      </View>

      {/* level + progress */}
      <View style={s.levelRow}>
        <View style={s.levelSeg} accessibilityRole="tablist">
          {(
            [
              ['lines', 'list', vi ? 'Theo dòng' : 'Lines'],
              ['words', 'text', vi ? 'Theo chữ' : 'Words'],
            ] as const
          ).map(([id, icon, label]) => {
            const on = level === id;
            return (
              <Tap
                key={id}
                feedback="opacity"
                onPress={() => {
                  haptic('selection');
                  TapFlush.run();
                  setReviewTiming(false);
                  setLevel(id);
                }}
                style={[s.levelBtn, on && { backgroundColor: c.sheet }]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                aria-selected={on}
                accessibilityLabel={label}
              >
                {!largeType && <Ionicons name={icon} size={13} color={on ? palette.accent : c.text2} />}
                <Text numberOfLines={1} onLayout={e => setLargeType(e.nativeEvent.layout.height > 22)}
                  style={[s.levelText, { color: on ? c.text : c.text2 }]}>
                  {largeType && narrow && vi ? id === 'lines' ? 'Dòng' : 'Chữ' : label}
                </Text>
              </Tap>
            );
          })}
        </View>
        {!previewVisible && (
          <Tap
            feedback="opacity"
            onPress={() => {
              haptic('selection');
              setReviewTiming(false);
              if(tight)setPeek(true);
              setPreview(true);
            }}
            style={s.iBtn}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Hiện xem thật' : 'Show the live preview'}
          >
            <Ionicons name="eye-outline" size={17} color={palette.accent} />
          </Tap>
        )}
        {canReview?<Tap ref={reviewTrigger} testID="lyrics-timing-review" accessibilityRole="button"
          accessibilityLabel={reviewLabel}
          accessibilityHint={vi?'Đọc các dòng chưa khớp mà không tua':'Inspect lines without seeking'}
          accessibilityState={{expanded:reviewTiming}}
          feedback="opacity" style={s.reviewProgress}
          onPress={()=>{
            TapFlush.run();haptic('selection');setTools(false);setReviewTiming(v=>!v);
          }}>
          {reviewProgress}
          <Ionicons name={reviewTiming?'chevron-up':'chevron-down'} size={13} color={c.text2}/>
        </Tap>:<View style={s.reviewProgress}>{reviewProgress}</View>}
      </View>

      {reviewTiming?<ScrollView {...reviewKeys} testID="timing-checks" keyboardShouldPersistTaps="handled"
        style={s.checkReview} contentContainerStyle={s.checkBody}>
        <View style={s.checkHead}>
          <Text accessibilityRole="header" style={s.checkTitle}>{reviewLabel}</Text>
          <Tap ref={reviewClose} accessibilityRole="button" accessibilityLabel={vi?'Đóng kiểm tra':'Close timing review'}
            style={s.checkClose} onPress={closeReview}>
            <Ionicons name="close" size={19} color={c.text}/>
          </Tap>
        </View>
        <Text style={s.toolNote}>{vi?'Chọn để đến dòng cần xem. Nhạc và mốc hiện có không đổi.':
          'Jump to a line that needs attention. Playback and existing times stay as they are.'}</Text>
        {([
          ['missing',timingMap.missing.length,vi?'Chưa có mốc':'No timestamp','ellipsis-horizontal-circle-outline'],
          ['order',ordering.length,vi?'Thứ tự cần xem lại':'Timing out of order','swap-vertical-outline'],
          ['outside',timingMap.outside.length,vi?'Ngoài thời lượng bài':'Beyond the recording','time-outline'],
        ] as const).map(([key,count,label,icon])=>count>0&&<Tap key={key}
          testID={'timing-jump-'+key} accessibilityRole="button"
          accessibilityLabel={label+' · '+count} style={s.checkRow}
          onPress={()=>goIssue(key)}>
          <Ionicons name={icon} size={19} color={palette.accent}/>
          <Text style={s.checkRowName}>{label}</Text>
          <Text style={s.checkCount}>{count}</Text>
          <Ionicons name="chevron-forward" size={14} color={c.text2}/>
        </Tap>)}
        {!canReview&&<Text style={s.toolNote}>{vi?'Không thấy mục nào cần rà lại.':'No timing issues to review.'}</Text>}
      </ScrollView>:tools ? (
        <ScrollView style={s.tools} contentContainerStyle={{ padding: 12, gap: 14 }}>
          {narrow&&canRedo&&<ToolRow icon="arrow-redo-outline" label={vi?'Làm lại':'Redo'}
            onPress={()=>{haptic('selection');onRedo();setTools(false)}}/>}
          {rangeTool}
          <ToolGroup title={vi ? 'Dời toàn bộ lời' : 'Move all lyrics'}>
            <Text style={s.toolNote}>
              {vi
                ? 'Lời cả bài sớm / trễ đều nhau? Dời mọi dòng và mọi chữ cùng lúc.'
                : 'Whole song early / late? Moves every line and word at once.'}
            </Text>
            <View style={s.toolBtns}>
              {(
                [
                  [-0.5, '−0.5s'],
                  [-0.1, '−0.1s'],
                  [0.1, '+0.1s'],
                  [0.5, '+0.5s'],
                ] as const
              ).map(([d, l]) => (
                <Tap key={l} feedback="opacity" onPress={() => shiftAll(d)} style={s.toolBtn}>
                  <Text style={s.toolBtnText}>{l}</Text>
                </Tap>
              ))}
            </View>
          </ToolGroup>
          <ToolGroup title={vi ? 'Sau câu cuối' : 'After vocals'}>
            <ToolRow
              icon="musical-note-outline"
              label={vi ? 'Đánh dấu hết lời tại đây' : 'Mark the vocal end here'}
              note={vi ? 'Khi giọng cuối vừa dứt, thêm ♪ vào bản nháp nếu lời chưa có mốc kết.' :
                'Add ♪ to the draft when the last voice ends, only if no end is marked.'}
              onPress={() => {
                if (queuePlaybackToken()!==songToken || isBuffering) {
                  showToast(vi?'Chờ nhạc sẵn sàng rồi thử lại.':'Wait for playback to be ready.');
                  return;
                }
                const position=audioEngine.positionNow() ?? PlaybackClock.now(playingRef.current);
                const marked=markVocalEnd(text,position,playbackOffsetSec,dur);
                if (!marked) {
                  showToast(vi ? 'Kiểm tra giờ các câu và mốc kết đã có. Lời vẫn giữ nguyên.' :
                    'Check the line timings and existing end marks. Lyrics unchanged.');
                  return;
                }
                onChange(marked);
                haptic('selection');
                showToast((vi?'Đã đánh dấu hết lời · ':'Vocal end marked · ')+fmtLrcTime(position));
              }}
            />
          </ToolGroup>
          <ToolGroup title={vi ? 'Nhảy chữ' : 'Word timing'}>
            <ToolRow
              icon="sparkles-outline"
              label={vi ? 'Ước lượng giờ chữ cho mọi dòng' : 'Estimate words on every line'}
              note={
                vi
                  ? 'Rải theo độ dài chữ — làm nền rồi chỉnh tay'
                  : 'Spread by word length — a base to refine'
              }
              onPress={wordsForAll}
            />
            <ToolRow
              icon="copy-outline"
              label={vi ? 'Tách các dòng hát lặp lại' : 'Split repeated lines'}
              note={
                vi
                  ? 'Một dòng nhiều giờ → mỗi lần một dòng'
                  : 'One line, many times → one line each'
              }
              onPress={splitAllRepeats}
            />
            <ToolRow
              icon="close-circle-outline"
              label={vi ? 'Bỏ giờ chữ ở mọi dòng' : 'Clear word timing everywhere'}
              onPress={clearAllWords}
            />
          </ToolGroup>
          <ToolGroup title={vi ? 'Độ trễ ngón tay' : 'Finger lag'}>
            <Text style={s.toolNote}>
              {vi
                ? 'Ngón tay luôn chạm chậm hơn tiếng một chút. Mỗi lần chạm sẽ lùi lại đúng chừng này.'
                : 'Fingers land a little after the sound. Every tap is moved back by this much.'}
            </Text>
            <View style={s.toolBtns}>
              {LEADS.map((l) => {
                const on = Math.abs(lead - l) < 0.001;
                return (
                  <Tap
                    key={l}
                    feedback="opacity"
                    onPress={() => {
                      haptic('selection');
                      updatePrefs({ lyricsTapLead: l });
                    }}
                    style={[s.toolBtn, on && { backgroundColor: palette.accent }]}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[s.toolBtnText, on && { color: palette.onAccent }]}>
                      {l === 0 ? (vi ? 'Tắt' : 'Off') : `${Math.round(l * 1000)}ms`}
                    </Text>
                  </Tap>
                );
              })}
            </View>
          </ToolGroup>
          <ToolGroup title={vi ? 'Khác' : 'More'}>
            <ToolRow
              icon="clipboard-outline"
              label={vi ? 'Sao chép dạng LRC' : 'Copy as LRC'}
              onPress={async () => {
                if (!await Clipboard.setStringAsync(text).catch(() => false)) {
                  showToast(vi ? 'Không sao chép được lời' : 'Could not copy lyrics');
                  return;
                }
                haptic('light');
                showToast(vi ? 'Đã sao chép lời (LRC)' : 'Lyrics copied (LRC)');
              }}
            />
          </ToolGroup>
          <Tap
            feedback="opacity"
            onPress={() => setTools(false)}
            style={[s.toolDone, { backgroundColor: palette.accent }]}
          >
            <Text style={[s.toolBtnText, { color: palette.onAccent }]}>{vi ? 'Xong' : 'Done'}</Text>
          </Tap>
        </ScrollView>
      ) : level === 'words' ? (
        <LyricsWordPane
          text={text}
          onChange={onChange}
          rows={rows}
          cursor={at}
          setCursor={setCursor}
          durationSec={rawDuration}
          nowLyr={nowLyr}
          seekLyr={seekLyr}
          playRange={playRange}
          isPlaying={isPlaying}
          offset={lyricsOffsetSec}
          preview={previewCard}
        />
      ) : (
        <LinesList
          peek={tight && peek}
          onSpace={setLineSpace}
          text={text}
          onChange={onChange}
          rows={rows}
          at={at}
          setCursor={setCursor}
          issues={issues}
          dur={rawDuration}
          nowLyr={nowLyr}
          seekLyr={seekLyr}
          playRange={playRange}
          isPlaying={isPlaying}
          offset={lyricsOffsetSec}
          preview={previewCard}
        />
      )}
    </View>
  );
};

/** undo — also lit while word taps wait to be written (only this button follows them) */
const UndoBtn: React.FC<{ canUndo: boolean; onUndo: () => void; vi: boolean }> = ({
  canUndo,
  onUndo,
  vi,
}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { haptic } = useHolySic();
  const pending = useSyncExternalStore(TapFlush.subscribe, TapFlush.hasPending);
  const on = canUndo || pending;
  return (
    <Tap
      feedback="opacity"
      onPress={() => {
        haptic('selection');
        onUndo();
      }}
      disabled={!on}
      style={[s.iBtn, !on && { opacity: 0.3 }]}
      accessibilityLabel={vi ? 'Hoàn tác' : 'Undo'}
    >
      <Ionicons name="arrow-undo" size={16} color={c.text} />
    </Tap>
  );
};

// ───────────────────────────── lines ─────────────────────────────

const VOICES: { id: LrcVoice; vi: string; en: string }[] = [
  { id: 'main', vi: 'Giọng chính', en: 'Main voice' },
  { id: 'v2', vi: 'Giọng 2', en: 'Voice 2' },
  { id: 'bg', vi: 'Bè / nền', en: 'Backing' },
];

const LinesList = React.memo<{
  peek: boolean;
  onSpace: (height: number) => void;
  text: string;
  onChange: (next: string, kind?: string) => void;
  rows: ReturnType<typeof lrcRows>;
  at: number;
  setCursor: (i: number) => void;
  issues: ReturnType<typeof lrcIssues>;
  dur: number;
  nowLyr: NowLyr;
  seekLyr: (t: number, play?: boolean) => void;
  playRange: (from: number, to: number) => void;
  isPlaying: boolean;
  offset: number;
  preview: React.ReactNode;
}>(function LinesList({
  peek,
  onSpace,
  text,
  onChange,
  rows,
  at,
  setCursor,
  issues,
  dur,
  nowLyr,
  seekLyr,
  playRange,
  isPlaying,
  offset,
  preview,
}) {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette, prefs, haptic, showToast, ambient } = useHolySic();
  const vi = prefs.language === 'vi';
  const row = rows[at];
  const singingRows = useSingingRows(rows, offset, isPlaying);
  const lines = useMemo(() => text.split('\n'), [text]);
  const [ripple, setRipple] = useState(false);
  // Keep keystrokes local. A line edit commits once on Done or blur.
  type LineEdit = { line: number; value: string };
  const [editing, showEditing] = useState<LineEdit | null>(null);
  const draft = useRef<LineEdit | null>(null);
  const setEditing = (next: LineEdit | null) => {
    draft.current = next;
    showEditing(next);
  };
  const [moreTools, setMoreToolsRaw] = useState(lastMoreTools);
  const setMoreTools = (v: boolean) => {
    lastMoreTools = v;
    setMoreToolsRaw(v);
  };
  // "Cancel" is pressed while the field still has focus: its blur must not save
  const cancelEdit = useRef(false);
  const bad = useMemo(
    () => new Set(issues.filter((x) => x.kind !== 'untimed').map((x) => x.row)),
    [issues]
  );

  // A row already shows at most two lines. Reserve those two lines and
  // measure just the one open tool tray. Random jumps remain exact, even
  // before any distant cells have mounted or when the keyboard resizes us.
  const scroll = useRef<FlatList<LrcRow>>(null);
  const {fontScale} = useWindowDimensions();
  const [viewH, setViewH] = useState(0);
  const [trayH, setTrayH] = useState(0);
  const [smallList, setSmallList] = useState(false);
  const [timeHeight, setTimeHeight] = useState(0);
  const measureTime = useCallback((e: LayoutChangeEvent) => {
    setTimeHeight(e.nativeEvent.layout.height);
  }, []);
  const rowHeight = 13 + Math.ceil(42 * Math.max(1, fontScale, timeHeight / 15));
  const lastAt = useRef<number | null>(null);
  useEffect(() => {
    if (!viewH || !rows.length) return;
    const gap = Math.max(0, Math.min(viewH * 0.3, viewH - rowHeight - trayH - 8));
    const offset = Math.max(0, at * rowHeight - gap);
    const animate = !ambient.reduceMotion && lastAt.current !== null && Math.abs(lastAt.current - at) === 1;
    const frame = requestAnimationFrame(() => {
      scroll.current?.scrollToOffset({ offset, animated: animate });
      lastAt.current = at;
    });
    return () => cancelAnimationFrame(frame);
  }, [at, rowHeight, trayH, viewH, rows.length, ambient.reduceMotion, peek]);

  // Stamping is read from refs, not from this render: two fast taps (a quick line after a short
  // one) each stamp their own line even if the screen hasn't caught up in between.
  const live = useRef({ text, at, rows });
  const seen = useRef({ text, at, rows });
  if (seen.current.text !== text || seen.current.at !== at || seen.current.rows !== rows) {
    seen.current = { text, at, rows };
    live.current = { text, at, rows };
  }
  const stampNow = (ageSec = 0) => {
    const L = live.current;
    const r = L.rows[Math.min(L.at, L.rows.length - 1)];
    if (!r) return;
    const t = Math.max(0, Math.round(nowLyr(true, ageSec) * 100) / 100);
    const next = setLrcTime(L.text, r.line, t);
    const nextAt = Math.min(L.at + 1, L.rows.length - 1);
    live.current = { text: next, at: nextAt, rows: L.rows };
    haptic('light');
    onChange(next, 'stamp');
    setEditing(null);
    setCursor(nextAt);
  };
  const nudge = (d: number) => {
    if (!row || row.time === null) return;
    haptic('selection');
    onChange(shiftLrcTimes(text, row.line, d, ripple));
  };
  const replay = (i: number) => {
    const r = rows[i];
    if (!r || r.time === null) return;
    haptic('selection');
    seekLyr(r.time - 1, true);
  };
  /** hear just this line, then stop */
  const hearLine = (i: number) => {
    const r = rows[i];
    if (!r || r.time === null) return;
    haptic('selection');
    playRange(r.time - 0.5, lineEndOf(rows, i, dur) + 0.25);
  };
  const saved = useRef<object | null>(null);
  const saveEdit = () => {
    // (the field's blur and the Done button can both arrive for one edit: once is enough)
    if (!editing || saved.current === editing) return;
    saved.current = editing;
    if (cancelEdit.current) {
      cancelEdit.current = false;
      setEditing(null);
      return;
    }
    const v = (draft.current?.value ?? editing.value).trim();
    if (!v) onChange(deleteLine(text, editing.line));
    else {
      // the line keeps its time; word timing follows the words (a new word gets an estimate)
      const r = setLineText(text, editing.line, v);
      if (r.text !== text) onChange(r.text);
      if (r.guessed)
        showToast(
          vi
            ? `${r.guessed} chữ mới có giờ ước tính — chỉnh ở “Theo chữ”`
            : `${r.guessed} new word(s) got an estimated time — fine-tune in “Words”`
        );
    }
    setEditing(null);
  };
  // the rows' actions, the same functions every render (rows are memoised: a change redraws only
  // the rows it touches — the stamped one, the newly selected one, the singing one)
  const actNow = useRef({
    select: (_i: number) => {},
    replay,
    setValue: (_v: string) => {},
    saveEdit,
  });
  actNow.current = {
    select: (i: number) => {
      haptic('selection');
      if (i !== at) {
        // another line picked while typing: what was typed is kept
        if (editing) saveEdit();
        setEditing(null);
      }
      setCursor(i);
    },
    replay,
    setValue: (v: string) => {
      if (draft.current) draft.current = { line: draft.current.line, value: v };
    },
    saveEdit,
  };
  // Save synchronously even when the tab switch beats the delayed blur.
  useEffect(() => TapFlush.register(() => {
    if (draft.current) actNow.current.saveEdit();
  }), []);
  const rowAct = useMemo<RowActions>(
    () => ({
      select: (i) => actNow.current.select(i),
      replay: (i) => actNow.current.replay(i),
      setValue: (v) => actNow.current.setValue(v),
      saveEdit: () => actNow.current.saveEdit(),
      // leaving the field saves too — a moment later, so a "Cancel" pressed right then wins
      blurSave: () => {
        const pending = draft.current;
        setTimeout(() => {
          if (pending && draft.current === pending) actNow.current.saveEdit();
        }, 160);
      },
    }),
    []
  );

  return (
    <View style={{ flex: 1 }} onLayout={e => {
      const height = Math.round(e.nativeEvent.layout.height);
      setSmallList(height < 385);
      onSpace(height);
    }}>
      {peek && preview && !editing ? <View style={{flex:1}}>{preview}</View> : <>
      {/* a fixed height: the list below gets the rest (the card never gets squeezed) */}
      {preview && !editing ? (
        <View style={{ height: smallList ? 84 : 92, flexShrink: 0, marginBottom: 8 }}>{preview}</View>
      ) : null}
      <FlatList
        ref={scroll}
        testID="lyrics-timing-list"
        style={s.list}
        data={rows}
        keyExtractor={r => String(r.line)}
        contentContainerStyle={{paddingBottom:10}}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={false}
        onLayout={e => setViewH(Math.round(e.nativeEvent.layout.height))}
        getItemLayout={(_, index) => ({
          index,
          length: rowHeight + (index === at ? trayH : 0),
          offset: index * rowHeight + (index > at ? trayH : 0),
        })}
        renderItem={({item:r, index:i}) => {
          const sel = i === at;
          const isEditing = editing?.line === r.line;
          return (
            <View>
              <LineRow
                height={rowHeight}
                measureTime={sel ? measureTime : undefined}
                r={r}
                i={i}
                sel={sel}
                singingRows={singingRows}
                outOfOrder={bad.has(i)}
                editValue={isEditing ? (draft.current?.value ?? editing.value) : null}
                liveRaw={r.wordTimed ? (lines[r.line] ?? '') : null}
                offset={offset}
                isPlaying={isPlaying}
                act={rowAct}
              />
              {sel && <View onLayout={e => setTrayH(e.nativeEvent.layout.height)}>
              {isEditing && (
                <View style={s.editBar}>
                  <Text style={s.editHint} numberOfLines={2}>
                    {vi ? 'Đổi chữ, giữ nguyên giờ của dòng' : 'The line keeps its time'}
                  </Text>
                  <Tap
                    feedback="opacity"
                    onPressIn={() => (cancelEdit.current = true)}
                    onPress={() => {
                      cancelEdit.current = false;
                      setEditing(null);
                    }}
                    style={s.editCancel}
                    accessibilityLabel={vi ? 'Huỷ sửa dòng' : 'Cancel editing'}
                  >
                    <Text style={s.editCancelText}>{vi ? 'Huỷ' : 'Cancel'}</Text>
                  </Tap>
                  <Tap
                    feedback="opacity"
                    onPress={saveEdit}
                    style={[s.editDone, { backgroundColor: palette.accent }]}
                    accessibilityLabel={vi ? 'Xong sửa dòng' : 'Done editing'}
                  >
                    <Ionicons name="checkmark" size={15} color={palette.onAccent} />
                    <Text style={[s.editDoneText, { color: palette.onAccent }]}>
                      {vi ? 'Xong' : 'Done'}
                    </Text>
                  </Tap>
                </View>
              )}
              {!isEditing && (
                <View style={s.rowTools}>
                  {r.time !== null && (
                    <View style={s.nudges}>
                      {(
                        [
                          [-0.5, '−0.5'],
                          [-0.1, '−0.1'],
                          [0.1, '+0.1'],
                          [0.5, '+0.5'],
                        ] as const
                      ).map(([d, label]) => (
                        <Tap
                          key={label}
                          feedback="opacity"
                          onPress={() => nudge(d)}
                          style={s.mini}
                          accessibilityLabel={
                            vi
                              ? `${d < 0 ? 'Sớm' : 'Trễ'} ${Math.abs(d)} giây`
                              : `${Math.abs(d)} s ${d < 0 ? 'earlier' : 'later'}`
                          }
                        >
                          <Text style={s.miniText}>{label}</Text>
                        </Tap>
                      ))}
                      <Tap
                        feedback="opacity"
                        onPress={() => {
                          haptic('selection');
                          setRipple((v) => !v);
                        }}
                        style={[s.mini, ripple && { backgroundColor: palette.accent + '26' }]}
                        accessibilityRole="switch"
                        aria-checked={ripple}
                        accessibilityState={{ checked: ripple }}
                        accessibilityLabel={vi ? 'Dời cả các dòng sau' : 'Move the lines after too'}
                      >
                        <Ionicons
                          name="git-commit-outline"
                          size={13}
                          color={ripple ? palette.accent : c.text}
                        />
                        <Text
                          style={[
                            s.miniText,
                            { fontSize: 11 },
                            ripple && { color: palette.accent },
                          ]}
                        >
                          {vi ? 'kéo theo' : 'ripple'}
                        </Text>
                      </Tap>
                    </View>
                  )}
                  {/* the everyday tools; the rest one tap away (nothing scrolls out of sight) */}
                  <View style={s.toolWrap}>

                    {r.time !== null && (
                      <MiniTool
                        icon="play"
                        label={vi ? 'Nghe dòng' : 'Hear line'}
                        onPress={() => hearLine(i)}
                      />
                    )}
                    <MiniTool
                      icon="pencil"
                      label={vi ? 'Sửa chữ' : 'Edit text'}
                      onPress={() => {
                        cancelEdit.current = false;
                        setEditing({ line: r.line, value: r.body });
                      }}
                    />
                    <MiniTool
                      icon={moreTools ? 'chevron-up' : 'ellipsis-horizontal'}
                      label={moreTools ? (vi ? 'Ẩn bớt' : 'Less') : vi ? 'Thêm' : 'More'}
                      onPress={() => {
                        haptic('selection');
                        setMoreTools(!moreTools);
                      }}
                    />
                  </View>
                  {moreTools && (
                    <View style={[s.toolWrap, s.toolMore]}>
                      <MiniTool
                        icon={
                          r.voice === 'main'
                            ? 'person-outline'
                            : r.voice === 'v2'
                              ? 'people-outline'
                              : 'musical-note-outline'
                        }
                        label={
                          vi
                            ? VOICES.find((v) => v.id === r.voice)!.vi
                            : VOICES.find((v) => v.id === r.voice)!.en
                        }
                        onPress={() => {
                          haptic('selection');
                          const k = VOICES.findIndex((v) => v.id === r.voice);
                          onChange(setLineVoice(text, r.line, VOICES[(k + 1) % VOICES.length].id));
                        }}
                      />
                      <MiniTool
                        icon="add"
                        label={vi ? 'Thêm dòng dưới' : 'Line below'}
                        onPress={() => {
                          haptic('selection');
                          const res = insertLine(text, r.line, '');
                          // an empty line isn't a row yet: give it a placeholder note to edit
                          const withNote = res.text.split('\n');
                          withNote[res.line] = '♪';
                          onChange(withNote.join('\n'));
                          setCursor(i + 1);
                          cancelEdit.current = false;
                          setEditing({ line: res.line, value: '' });
                        }}
                      />
                      {i < rows.length - 1 && (
                        <MiniTool
                          icon="git-merge-outline"
                          label={vi ? 'Gộp dòng dưới' : 'Merge below'}
                          onPress={() => {
                            haptic('selection');
                            onChange(mergeWithNext(text, r.line));
                          }}
                        />
                      )}
                      {r.stamps > 1 && (
                        <MiniTool
                          icon="copy-outline"
                          label={vi ? 'Tách lần lặp' : 'Split repeats'}
                          onPress={() => {
                            haptic('selection');
                            onChange(splitRepeats(text, r.line));
                          }}
                        />
                      )}
                      {r.time !== null && (
                        <MiniTool
                          icon="close"
                          label={vi ? 'Bỏ giờ' : 'Clear time'}
                          onPress={() => {
                            haptic('selection');
                            onChange(setLrcTime(text, r.line, null));
                          }}
                        />
                      )}
                      <MiniTool
                        icon="trash-outline"
                        label={vi ? 'Xoá dòng' : 'Delete'}
                        danger
                        onPress={() => {
                          haptic('selection');
                          onChange(deleteLine(text, r.line));
                        }}
                      />
                    </View>
                  )}
                </View>
              )}
              </View>}
            </View>
          );
        }}
      />

      {/* the big button: press as the selected line starts (press-in, no waiting for the lift) */}
      {!editing && <TapPad
        onDown={(t) => stampNow(t.ageSec)}
        style={[s.stamp, { backgroundColor: palette.accent }]}
        accessibilityLabel={vi ? 'Gắn giờ cho dòng đang chọn' : 'Time the selected line'}
        accessibilityHint={
          vi ? 'Dùng thời điểm đang phát rồi chuyển sang dòng kế' : 'Uses the playing time'
        }
      >
        <Ionicons name="timer" size={20} color={palette.onAccent} />
        <View style={{ flex: 1 }}>
          <Text style={[s.stampTitle, { color: palette.onAccent }]}>
            {timeHeight > 21 ? (vi ? 'Gắn giờ' : 'Stamp') : vi ? 'CHẠM khi câu bắt đầu' : 'TAP as the line starts'}
          </Text>
          <Text style={[s.stampLine, { color: palette.onAccent }]} numberOfLines={1}>
            {row?.body || '♪'}
          </Text>
        </View>
        <Text style={[s.stampCount, { color: palette.onAccent }]}>
          {at + 1}/{rows.length}
        </Text>
      </TapPad>}
      </>}
    </View>
  );
});

interface RowActions {
  select: (i: number) => void;
  replay: (i: number) => void;
  setValue: (v: string) => void;
  saveEdit: () => void;
  blurSave: () => void;
}

/** Keep the audio clock out of the list's render path. The next boundary timer handles
 * smooth playback; real clock announcements correct it immediately on seek, drift or speed changes. */
function useSingingRows(rows:LrcRow[],offset:number,isPlaying:boolean){
  const signal=useMemo(editorRowSignal,[]);
  const at=useMemo(()=>indexEditorTimes(rows),[rows]);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const update=()=>{
      if(timer!==undefined){clearTimeout(timer);timer=undefined;}
      if(!AppActivity.isActive())return;
      const pos=PlaybackClock.now(isPlaying)-offset+0.15;
      const {row,next}=at(pos);signal.set(row);
      if(isPlaying&&next!==undefined)
        timer=setTimeout(update,Math.max(12,Math.min(60000,(next-pos)*1000/Math.max(0.1,PlaybackClock.rate())+2)));
    };
    update();const stopClock=PlaybackClock.subscribe(update),stopActivity=AppActivity.subscribe(update);
    return ()=>{if(timer!==undefined)clearTimeout(timer);stopClock();stopActivity();};
  },[signal,at,offset,isPlaying]);
  return signal;
}

/** one line of the list */
const LineRow = React.memo<{
  r: LrcRow;
  height: number;
  measureTime?: (e: LayoutChangeEvent) => void;
  i: number;
  sel: boolean;
  singingRows: ReturnType<typeof editorRowSignal>;
  outOfOrder: boolean;
  /** the text being typed into it (null = not editing) */
  editValue: string | null;
  /** the raw line while it's sung with word timing (its words light up) */
  liveRaw: string | null;
  offset: number;
  isPlaying: boolean;
  act: RowActions;
}>(function LineRow({
  r,
  height,
  measureTime,
  i,
  sel,
  singingRows,
  outOfOrder,
  editValue,
  liveRaw,
  offset,
  isPlaying,
  act,
}) {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette, prefs } = useHolySic();
  const vi = prefs.language === 'vi';
  const listen=useCallback((cb:()=>void)=>singingRows.watch(i,cb),[singingRows,i]);
  const snapshot=useCallback(()=>singingRows.has(i),[singingRows,i]);
  const singing=useSyncExternalStore(listen,snapshot,snapshot);
  const isEditing = editValue !== null;
  return (
    <Tap
      feedback="opacity"
      onPress={() => act.select(i)}
      style={[
        s.row, {height:height - 4},
        singing && { backgroundColor: palette.accent + '1F' },
        sel && { borderColor: palette.accent },
      ]}
      accessibilityLabel={`${r.body}${r.time === null ? (vi ? ', chưa có giờ' : ', not timed') : `, ${fmtLrcTime(r.time)}`}`}
      testID={sel ? 'lyrics-selected-line' : undefined}
      accessibilityState={{ selected: sel }}
    >
      <Tap
        feedback="opacity"
        disabled={r.time === null}
        onPress={() => act.replay(i)}
        style={[
          s.time,
          r.time === null && { borderColor: c.border, borderStyle: 'dashed' },
          outOfOrder && { borderColor: '#F87171' },
        ]}
        accessibilityLabel={vi ? 'Nghe lại từ dòng này' : 'Play from this line'}
      >
        <Text
          onLayout={measureTime}
          style={[
            s.timeText,
            r.time === null && { color: c.text3 },
            outOfOrder && { color: '#F87171' },
          ]}
        >
          {r.time === null ? '–:––.––' : fmtLrcTime(r.time)}
        </Text>
      </Tap>
      <View style={{ flex: 1 }}>
        {isEditing ? (
          <TextInput
            defaultValue={editValue ?? undefined}
            onChangeText={act.setValue}
            autoFocus
            autoCorrect={false}
            onSubmitEditing={act.saveEdit}
            onBlur={act.blurSave}
            returnKeyType="done"
            style={s.lineInput}
            placeholder={vi ? 'Lời của dòng…' : 'Line text…'}
            placeholderTextColor={c.text3}
            accessibilityLabel={vi ? 'Sửa dòng' : 'Edit line'}
          />
        ) : singing && liveRaw !== null ? (
          <LiveLine raw={liveRaw} offset={offset} isPlaying={isPlaying} />
        ) : (
          <Text
            style={[
              s.body,
              singing && { color: c.text, fontWeight: '800' },
              r.voice === 'v2' && { textAlign: 'right' },
              r.voice === 'bg' && { fontStyle: 'italic', opacity: 0.8 },
            ]}
            numberOfLines={2}
          >
            {r.body || '♪'}
          </Text>
        )}
      </View>
      {(r.wordTimed || r.voice !== 'main' || r.stamps > 1) && !isEditing && (
        <View style={s.badges}>
          {r.wordTimed && (
            <View style={[s.badge, { backgroundColor: palette.accent + '26' }]}>
              <Text style={[s.badgeText, { color: palette.accent }]}>{vi ? 'chữ' : 'word'}</Text>
            </View>
          )}
          {r.voice !== 'main' && (
            <View style={s.badge}>
              <Text style={s.badgeText}>{r.voice === 'bg' ? (vi ? 'bè' : 'bg') : 'v2'}</Text>
            </View>
          )}
          {r.stamps > 1 && (
            <View style={s.badge}>
              <Text style={s.badgeText}>×{r.stamps}</Text>
            </View>
          )}
        </View>
      )}
    </Tap>
  );
});

/** the singing line's words lighting up, right in the list */
const LiveLine: React.FC<{ raw: string; offset: number; isPlaying: boolean }> = ({
  raw,
  offset,
  isPlaying,
}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const words = useMemo(() => editWords(parseLrcLine(raw)), [raw]);
  const lit = useLitWords(words, offset, isPlaying);
  return (
    <Text style={[s.body, { fontWeight: '800' }]} numberOfLines={2}>
      {words.map((w, i) => (
        <Text key={i} style={{ color: i < lit ? palette.accent : c.text }}>
          {w.text}
          {i < words.length - 1 && !w.joined ? ' ' : ''}
        </Text>
      ))}
    </Text>
  );
};

// Same native-aligned gesture, ownership and keyboard handling as the
// listening rail. Only this component observes the playback clock.
const SeekBar=React.memo(function SeekBar({dur,marks,token,seek}:{
  dur:number;marks:EditorTimeline['marks'];token:number;seek:(seconds:number)=>void;
}){
  const c=useUi();
  const {palette,prefs,haptic,queuePlaybackToken}=useHolySic();
  const vi=prefs.language==='vi';
  const seen=useOnScreen();
  const pos=usePositionSec();
  const [preview,setPreview]=useState<number|null>(null);
  const decorate=useCallback((width:number)=><EditorMarks marks={marks} dur={dur} width={width}
    ink={c.text3} accent={palette.accent}/>,[marks,dur,c.text3,palette.accent]);
  const value=dur>0?Math.min(1,Math.max(0,pos/dur)):0;
  return <ScrubBar value={value} thickness={4} trackColor={c.field} color={palette.accent}
    gestureOwner={token+':'+dur} decorate={decorate}
    disabled={!dur||!seen} step={dur?Math.min(1,10/dur):0.05}
    accessibilityLabel={vi?'Thanh tua':'Seek bar'}
    accessibilityValueText={fmtLrcTime(preview??pos)+' / '+fmtLrcTime(dur)}
    onChange={v=>setPreview(v*dur)}
    onScrubCancel={()=>setPreview(null)}
    onScrubEnd={()=>setPreview(null)}
    onCommit={v=>{
      setPreview(null);
      if(!seen||queuePlaybackToken()!==token||!dur)return;
      haptic('selection');seek(v*dur);
    }}/>;
});

const EditorMarks=React.memo(function EditorMarks({marks,dur,width,ink,accent}:{
  marks:EditorTimeline['marks'];dur:number;width:number;ink:string;accent:string;
}){
  const paths=useMemo(()=>editorTickPaths(marks,dur,width),[marks,dur,width]);
  if(!paths.line&&!paths.words)return null;
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" style={{position:'absolute',left:0,top:14,width,height:16}}>
    <Svg width={width} height={16}>
      {!!paths.line&&<Path d={paths.line} stroke={ink} opacity={.72} strokeWidth={1.35} strokeLinecap="round"/>}
      {!!paths.words&&<Path d={paths.words} stroke={accent} opacity={.88} strokeWidth={1.7} strokeLinecap="round"/>}
    </Svg>
  </View>;
});

const LiveClock: React.FC<{ offset: number; isPlaying: boolean }> = ({ offset, isPlaying }) => {
  const s = useThemedStyles(makeStyles);
  const now = useLyricNow(offset, isPlaying, 10);
  return (
    <Text style={s.clock} numberOfLines={1}>
      {fmtLrcTime(Math.max(0, now))}
    </Text>
  );
};

const MiniTool: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  accent?: boolean;
  danger?: boolean;
}> = ({ icon, label, onPress, accent, danger }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const col = danger ? '#F87171' : accent ? palette.accent : c.text;
  return (
    <Tap
      feedback="opacity"
      onPress={onPress}
      style={[s.mTool, accent && { backgroundColor: palette.accent + '22' }]}
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={13} color={col} />
      <Text style={[s.mToolText, { color: col }]}>{label}</Text>
    </Tap>
  );
};

const ToolGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const s = useThemedStyles(makeStyles);
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.toolTitle}>{title}</Text>
      {children}
    </View>
  );
};

const ToolRow: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  note?: string;
  onPress: () => void;
}> = ({ icon, label, note, onPress }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  return (
    <Tap feedback="opacity" onPress={onPress} style={s.toolRowBtn} accessibilityLabel={label}>
      <Ionicons name={icon} size={16} color={c.icon} />
      <View style={{ flex: 1 }}>
        <Text style={s.toolRowText}>{label}</Text>
        {note ? <Text style={s.toolNote}>{note}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={14} color={c.text3} />
    </Tap>
  );
};

const makeStyles = (c: UiColors) => ({
  empty: { alignItems: 'center' as const, gap: 10, paddingVertical: 30, paddingHorizontal: 16 },
  emptyText: { color: c.text2, fontSize: 13, textAlign: 'center' as const, lineHeight: 18 },
  transport: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 5 },
  reviewProgress:{flex:1,minWidth:0,minHeight:44,flexDirection:'row' as const,
    alignItems:'center' as const,justifyContent:'space-between' as const,gap:4},
  checkReview:{flex:1},
  checkBody:{padding:12,gap:8},
  checkHead:{minHeight:44,flexDirection:'row' as const,alignItems:'center' as const,gap:6},
  checkTitle:{flex:1,fontSize:17,fontWeight:'800' as const,color:c.text},
  checkClose:{minWidth:44,minHeight:44,alignItems:'center' as const,justifyContent:'center' as const},
  checkRow:{minHeight:49,flexDirection:'row' as const,borderRadius:12,alignItems:'center' as const,
    gap:10,paddingVertical:7,paddingHorizontal:10,backgroundColor:c.field},
  checkRowName:{flex:1,fontSize:14,fontWeight:'700' as const,color:c.text},
  checkCount:{color:c.text2,fontSize:14,fontVariant:['tabular-nums' as const]},
  barRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginBottom: 4,
  },
  tBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 3,
    minWidth:44,
    paddingHorizontal:5,
    height:44,
    borderRadius: 11,
    backgroundColor: c.field,
  },
  tBtnText: {
    color: c.text,
    fontSize: 12,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  iBtn: {
    width:44,
    height:44,
    borderRadius:12,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  playBtn: {
    width:44,
    height:44,
    borderRadius:22,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  clock: {
    color: c.text,
    fontSize: 13,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  clockDim: {
    color: c.text3,
    fontWeight: '600' as const,
    fontSize: 12,
    fontVariant: ['tabular-nums' as const],
  },
  levelRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginBottom: 8,
  },
  levelSeg: {
    flexDirection: 'row' as const,
    padding: 3,
    gap: 3,
    borderRadius: 12,
    backgroundColor: c.field,
  },
  levelBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 28,
    borderRadius: 9,
  },
  levelText: { fontSize: 12.5, fontWeight: '800' as const },
  count: {
    color: c.text2,
    fontSize: 11.5,
    fontWeight: '700' as const,
    textAlign: 'right' as const,
  },
  countDim: {
    color: c.text3,
    fontSize: 11,
    fontWeight: '600' as const,
    textAlign: 'right' as const,
  },
  list: { flex: 1, borderRadius: 14, backgroundColor: c.field },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderRadius: 12,
    marginHorizontal: 4,
    marginTop: 4,
  },
  time: {
    minWidth: 74,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.border,
    alignItems: 'center' as const,
  },
  timeText: {
    color: c.text,
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '700' as const,
    fontVariant: ['tabular-nums' as const],
  },
  body: { color: c.text2, fontSize: 14, lineHeight: 19, fontWeight: '600' as const },
  lineInput: {
    color: c.text,
    fontSize: 14,
    fontWeight: '600' as const,
    backgroundColor: c.sheet,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  badges: { gap: 3, alignItems: 'flex-end' as const },
  badge: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5, backgroundColor: c.sheet },
  badgeText: { color: c.text2, fontSize: 9.5, fontWeight: '800' as const },
  rowTools: { gap: 6, paddingTop: 6, paddingBottom: 4 },
  nudges: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 6, paddingHorizontal: 8 },
  toolWrap: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: 6,
    paddingHorizontal: 8,
  },
  toolMore: {
    marginHorizontal: 8,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: c.field,
  },
  editBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 4,
  },
  editHint: { flex: 1, color: c.text3, fontSize: 11.5, lineHeight: 15 },
  editCancel: { paddingHorizontal: 12, height: 32, justifyContent: 'center' as const },
  editCancelText: { color: c.text2, fontSize: 13, fontWeight: '700' as const },
  editDone: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
  },
  editDoneText: { fontSize: 13, fontWeight: '800' as const },
  mini: {
    flexDirection: 'row' as const,
    gap: 3,
    minWidth: 43,
    minHeight: 32,
    paddingHorizontal: 6,
    borderRadius: 9,
    backgroundColor: c.sheet,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  miniText: {
    color: c.text,
    fontSize: 12,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  mTool: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 99,
    backgroundColor: c.sheet,
  },
  mToolText: { fontSize: 12, fontWeight: '700' as const },
  stamp: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    borderRadius: 18,
    paddingHorizontal: 16,
    minHeight: 62,
    marginTop: 10,
  },
  stampTitle: { fontSize: 13, fontWeight: '900' as const, letterSpacing: 0.3 },
  stampLine: { fontSize: 13, fontWeight: '600' as const, opacity: 0.85, marginTop: 1 },
  stampCount: {
    fontSize: 13,
    fontWeight: '800' as const,
    opacity: 0.85,
    fontVariant: ['tabular-nums' as const],
  },
  tools: { flex: 1, borderRadius: 14, backgroundColor: c.field },
  toolTitle: {
    color: c.text2,
    fontSize: 11.5,
    fontWeight: '800' as const,
    letterSpacing: 0.5,
    textTransform: 'uppercase' as const,
  },
  toolNote: { color: c.text3, fontSize: 11.5, lineHeight: 16 },
  toolBtns: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 6 },
  toolBtn: {
    minWidth: 58,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: c.sheet,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  toolBtnText: {
    color: c.text,
    fontSize: 12.5,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  toolRowBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: c.sheet,
  },
  toolRowText: { color: c.text, fontSize: 13.5, fontWeight: '700' as const },
  toolDone: {
    height: 40,
    borderRadius: 12,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
});
