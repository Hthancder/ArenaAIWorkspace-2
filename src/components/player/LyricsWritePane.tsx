// The lyrics editor's "write" tab: the words of the song, as anyone would type them.
//
//  • words view (default): just the lyrics, one sung line per line — no codes. Times, voices and
//    word timing stay attached to their lines while you edit (lyricsTextView)
//  • LRC view (for those who know it): the raw text with every [00:12.50] / <00:12.80>, from ⋯
//  • empty: a three-step guide (paste or type → sync → save) with the two ways to start
//  • the bottom bar always says where you are and offers the next step (Sync → / Save)
//  • core actions in sight (paste, undo, redo); the rest (time the cursor's line, tidy, copy,
//    remove times, clear, the LRC view) in one ⋯ menu

import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { PlaybackClock } from '../../services/audio/playbackClock';
import { fileOffsetSec } from '../../services/lyrics/lyricWords';
import { audioEngine } from '../../services/audio/audioEngine';
import { cleanLrcText, isMetaLine, setLrcTime, stripAllTimes } from '../../services/lyrics/lrcEdit';
import {
  lrcLineOfTextLine,
  lyricsTextOnly,
  mergeTextEdit,
} from '../../services/lyrics/lyricsTextView';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Tap } from '../ui/Tap';

type WriteView = 'words' | 'lrc';
// remembered while the app runs
let lastView: WriteView = 'words';

export interface WriteStats {
  lines: number;
  synced: boolean;
  /** lines without a time (in synced lyrics) */
  untimed: number;
  wordLines: number;
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const LyricsWritePane: React.FC<{
  /** the LRC text (the source of truth) */
  text: string;
  /** typing: a burst is one undo step */
  onType: (next: string) => void;
  /** a whole change (paste, tidy…): its own undo step */
  onChange: (next: string, kind?: string) => void;
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;
  /** the song is the one playing (timing uses its clock) */
  isCurrent: boolean;
  stats: WriteStats | null;
  dirty: boolean;
  onSave: () => void;
  onGoSync: () => void;
  onGoSearch: () => void;
  onCopyFrom: () => void;
}> = ({
  text,
  onType,
  onChange,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  isCurrent,
  stats,
  dirty,
  onSave,
  onGoSync,
  onGoSearch,
  onCopyFrom,
}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette, prefs, haptic, showToast, isPlaying, lyricsOffsetSec } = useHolySic();
  const vi = prefs.language === 'vi';

  const [view, setViewRaw] = useState<WriteView>(lastView);
  const setView = (v: WriteView) => {
    lastView = v;
    setViewRaw(v);
  };
  const [menu, setMenu] = useState(false);
  const [paneH, setPaneH] = useState(0);
  const [focused, setFocused] = useState(false);
  // new words in word-timed lines got an estimated time: say so until dismissed
  const [wordNote, setWordNote] = useState(0);

  // The words view shows exactly what was typed (spaces and all) while the LRC is the one it
  // wrote; any other change (undo, the sync tab, paste…) shows the LRC's words afresh.
  const [typed, setTyped] = useState<{ plain: string; forLrc: string } | null>(null);
  // Raw LRC editing must not strip/reparse the whole song for a words view that is not shown.
  // A words-view keystroke already produced the exact plain text in typeWords below.
  const plain=useMemo(()=>view!=='words'?'':typed?.forLrc===text?typed.plain:lyricsTextOnly(text),[view,typed,text]);

  const typeWords = (v: string) => {
    const r = mergeTextEdit(text, v);
    setTyped({ plain: v, forLrc: r.text });
    if (r.guessed || r.lost) setWordNote((n) => n + r.guessed + r.lost);
    if (r.text !== text) onType(r.text);
  };

  // the cursor, per view (to time "the line at the cursor" and to move on after it)
  const sel = useRef({ start: 0, end: 0 });
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>();
  const shownValue = view === 'words' ? plain : text;

  const timeCursorLine = () => {
    if (!isCurrent) return;
    const v = shownValue;
    const at = Math.min(sel.current.start, v.length);
    const k = v.slice(0, at).split('\n').length - 1;
    const raw = view === 'words' ? lrcLineOfTextLine(text, k) : k;
    const rawLine = text.split('\n')[raw];
    if (raw < 0 || rawLine === undefined || isMetaLine(rawLine)) {
      showToast(
        vi ? 'Đặt con trỏ vào một dòng lời trước' : 'Put the cursor on a lyrics line first'
      );
      return;
    }
    const position = audioEngine.positionNow() ?? PlaybackClock.now(isPlaying);
    const t = Math.max(0, Math.round((position - lyricsOffsetSec + fileOffsetSec(text)) * 100) / 100);
    haptic('light');
    const next = setLrcTime(text, raw, t);
    onChange(next);
    // on to the next line
    const after = view === 'words' ? lyricsTextOnly(next) : next;
    const ls = after.split('\n');
    let pos = 0;
    for (let i = 0; i <= k && i < ls.length; i++) pos += ls[i].length + 1;
    pos = Math.min(pos, after.length);
    sel.current = { start: pos, end: pos };
    setSelection({ start: pos, end: pos });
  };

  // The platform may present its own paste permission dialog. A late approval
  // must not replace newer typing, another paste or a newly opened editor.
  const pasteSequence = useRef(0);
  const latestText = useRef(text);
  latestText.current = text;
  React.useEffect(() => () => { pasteSequence.current++; }, []);
  const paste = async () => {
    const request = ++pasteSequence.current;
    const clip = await Clipboard.getStringAsync().catch(() => null);
    if (request !== pasteSequence.current) return;
    if (latestText.current !== text) {
      showToast(vi ? 'Lời đã đổi · Dán lại nếu cần' : 'Lyrics changed · Paste again if needed');
      return;
    }
    if (clip === null) {
      showToast(vi ? 'Không đọc được bộ nhớ tạm' : 'Could not read the clipboard');
      return;
    }
    if (!clip.trim()) {
      showToast(vi ? 'Bộ nhớ tạm đang trống' : 'Clipboard is empty');
      return;
    }
    haptic('selection');
    const clean = clip.replace(/\r\n?/g, '\n');
    if (clean === text) return;
    const had = !!text.trim();
    onChange(clean);
    setTyped(null);
    // (the keyboard's own paste puts text at the cursor; this button swaps the whole lyrics)
    if (had)
      showToast(
        vi
          ? 'Đã thay bằng lời vừa dán · Hoàn tác để lấy lại'
          : 'Replaced with the pasted lyrics · Undo to go back'
      );
  };

  const fullyTimed = !!stats?.synced && stats.untimed === 0;
  const status = !stats
    ? vi
      ? 'Lời được nhớ cho bài này, kể cả khi offline.'
      : 'Remembered for this song, offline too.'
    : !stats.synced
      ? vi
        ? `${stats.lines} dòng · chưa có giờ`
        : `${stats.lines} lines · not timed yet`
      : stats.untimed
        ? vi
          ? `${stats.lines} dòng · ${stats.lines - stats.untimed} có giờ, ${stats.untimed} chưa`
          : `${stats.lines} lines · ${stats.lines - stats.untimed} timed, ${stats.untimed} not yet`
        : vi
          ? `${stats.lines} dòng · đã đồng bộ${stats.wordLines ? ` · ${stats.wordLines} dòng nhảy chữ` : ''}`
          : `${stats.lines} lines · synced${stats.wordLines ? ` · ${stats.wordLines} word-synced` : ''}`;
  const statusSub = !stats
    ? null
    : !fullyTimed
      ? vi
        ? 'Bước tiếp: gắn giờ cho từng câu'
        : 'Next: time each line'
      : dirty
        ? vi
          ? 'Xong rồi — lưu để dùng'
          : 'All done — save to use it'
        : vi
          ? 'Đã lưu'
          : 'Saved';

  const empty = !text.trim();

  const menuItems: {
    id: string;
    icon: IconName;
    label: string;
    note: string;
    onPress: () => void;
    danger?: boolean;
    on?: boolean;
  }[] = [];
  menuItems.push({
    id: 'fromSong',
    icon: 'copy-outline',
    label: vi ? 'Lấy lời từ bài khác' : 'Copy from another song',
    note: vi ? 'Chọn bài trên máy và xem trước lời' : 'Choose a song and preview its lyrics',
    onPress: onCopyFrom,
  });
  menuItems.push({
    id: 'view',
    icon: 'code-slash',
    label: vi ? 'Hiện mã thời gian (LRC)' : 'Show time codes (LRC)',
    note: vi
      ? 'Cho người rành: sửa trực tiếp [00:12.50]…'
      : 'For experts: edit [00:12.50]… directly',
    on: view === 'lrc',
    onPress: () => {
      haptic('selection');
      setView(view === 'lrc' ? 'words' : 'lrc');
      setSelection(undefined);
    },
  });
  if (isCurrent && !empty)
    menuItems.push({
      id: 'stamp',
      icon: 'timer-outline',
      label: vi ? 'Gắn giờ dòng có con trỏ' : 'Time the line at the cursor',
      note: vi
        ? 'Dùng thời điểm đang phát, rồi xuống dòng kế'
        : 'Uses the playing time, then moves on',
      onPress: timeCursorLine,
    });
  if (!empty)
    menuItems.push({
      id: 'tidy',
      icon: 'color-wand-outline',
      label: vi ? 'Dọn gọn' : 'Tidy up',
      note: vi ? 'Bỏ khoảng trắng và dòng trống thừa' : 'Extra spaces and blank lines go',
      onPress: () => {
        haptic('selection');
        const next = cleanLrcText(text);
        if (next === text) showToast(vi ? 'Lời đã gọn gàng' : 'Already tidy');
        else onChange(next);
      },
    });
  if (!empty)
    menuItems.push({
      id: 'copy',
      icon: 'copy-outline',
      label: vi ? 'Sao chép lời' : 'Copy lyrics',
      note: vi ? 'Dạng LRC, kèm giờ — dán sang app khác' : 'As LRC, with times',
      onPress: async () => {
        if (!await Clipboard.setStringAsync(text).catch(() => false)) {
          showToast(vi ? 'Không sao chép được lời' : 'Could not copy lyrics');
          return;
        }
        haptic('light');
        showToast(vi ? 'Đã sao chép lời (LRC)' : 'Lyrics copied (LRC)');
      },
    });
  if (stats?.synced)
    menuItems.push({
      id: 'strip',
      icon: 'timer-outline',
      label: vi ? 'Bỏ hết giờ' : 'Remove all times',
      note: vi ? 'Giữ lời, xoá mọi mốc thời gian' : 'Keeps the words',
      onPress: () => {
        haptic('selection');
        onChange(stripAllTimes(text));
        showToast(
          vi ? 'Đã bỏ hết giờ · Hoàn tác để lấy lại' : 'Times removed · Undo to bring back'
        );
      },
    });
  if (!empty)
    menuItems.push({
      id: 'clear',
      icon: 'trash-outline',
      label: vi ? 'Xoá hết lời' : 'Clear everything',
      note: vi ? 'Hoàn tác được' : 'Can be undone',
      danger: true,
      onPress: () => {
        haptic('selection');
        onChange('');
        showToast(vi ? 'Đã xoá · Hoàn tác để lấy lại' : 'Cleared · Undo to bring back');
      },
    });

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setPaneH(e.nativeEvent.layout.height)}>
      {/* core actions in sight; the rest behind ⋯ */}
      <View style={s.bar}>
        <Tap
          onPress={paste}
          style={s.chip}
          accessibilityLabel={vi ? 'Dán lời từ bộ nhớ tạm' : 'Paste lyrics'}
        >
          <Ionicons name="clipboard-outline" size={15} color={c.icon} />
          <Text style={s.chipText}>{vi ? 'Dán' : 'Paste'}</Text>
        </Tap>
        <Tap
          onPress={() => {
            haptic('selection');
            onUndo();
          }}
          disabled={!canUndo}
          style={[s.iconBtn, !canUndo && s.off]}
          accessibilityLabel={vi ? 'Hoàn tác' : 'Undo'}
        >
          <Ionicons name="arrow-undo" size={16} color={c.icon} />
        </Tap>
        <Tap
          onPress={() => {
            haptic('selection');
            onRedo();
          }}
          disabled={!canRedo}
          style={[s.iconBtn, !canRedo && s.off]}
          accessibilityLabel={vi ? 'Làm lại' : 'Redo'}
        >
          <Ionicons name="arrow-redo" size={16} color={c.icon} />
        </Tap>
        <View style={{ flex: 1 }} />
        {view === 'lrc' && (
          <Tap
            onPress={() => {
              haptic('selection');
              setView('words');
              setSelection(undefined);
            }}
            style={[s.chip, { backgroundColor: palette.accent + '22' }]}
            accessibilityLabel={vi ? 'Tắt mã thời gian' : 'Hide time codes'}
          >
            <Ionicons name="code-slash" size={14} color={palette.accent} />
            <Text style={[s.chipText, { color: palette.accent }]}>LRC</Text>
            <Ionicons name="close" size={13} color={palette.accent} />
          </Tap>
        )}
        <Tap
          onPress={() => {
            haptic('selection');
            // the whole pane for the menu (the keyboard would leave it no room)
            if (!menu) Keyboard.dismiss();
            setMenu((v) => !v);
          }}
          style={[
            view === 'lrc' ? s.iconBtn : s.chip,
            { borderWidth: 1, borderColor: menu ? palette.accent + '88' : 'transparent' },
          ]}
          accessibilityLabel={vi ? 'Thêm công cụ soạn lời' : 'More writing tools'}
        >
          <Ionicons name="ellipsis-horizontal" size={15} color={c.icon} />
          {/* (with the LRC chip beside it, the icon alone keeps the row on one line) */}
          {view !== 'lrc' && <Text style={s.chipText}>{vi ? 'Thêm' : 'More'}</Text>}
        </Tap>
      </View>

      {view === 'lrc' && (
        <Text style={s.legend} numberOfLines={2}>
          {vi
            ? '[phút:giây] = lúc câu bắt đầu · <phút:giây> = lúc từng chữ sáng'
            : '[min:sec] = when a line starts · <min:sec> = when a word lights up'}
        </Text>
      )}

      {/* empty: how it works, and the two ways to start */}
      {empty && !focused && (
        <View style={s.guide}>
          <Text style={s.guideTitle}>
            {vi ? 'Tự soạn lời cho bài này' : 'Write your own lyrics'}
          </Text>
          {(vi
            ? [
                'Dán hoặc gõ lời — mỗi câu hát một dòng',
                'Sang “Đồng bộ”, phát nhạc và chạm khi mỗi câu bắt đầu',
                'Bấm “Lưu” — lời sẽ chạy theo nhạc',
              ]
            : [
                'Paste or type the lyrics — one sung line per line',
                'Open “Sync”, play and tap as each line starts',
                'Tap “Save” — the lyrics follow the music',
              ]
          ).map((t, i) => (
            <View key={i} style={s.step}>
              <View style={[s.stepNum, { backgroundColor: palette.accent + '26' }]}>
                <Text style={[s.stepNumText, { color: palette.accent }]}>{i + 1}</Text>
              </View>
              <Text style={s.stepText}>{t}</Text>
            </View>
          ))}
          <View style={s.guideBtns}>
            <Tap onPress={paste} style={[s.bigBtn, { backgroundColor: palette.accent }]}>
              <Ionicons name="clipboard-outline" size={16} color={palette.onAccent} />
              <Text style={[s.bigBtnText, { color: palette.onAccent }]}>
                {vi ? 'Dán lời' : 'Paste lyrics'}
              </Text>
            </Tap>
            <Tap onPress={onGoSearch} style={[s.bigBtn, s.bigBtnGhost]}>
              <Ionicons name="search" size={16} color={c.text} />
              <Text style={[s.bigBtnText, { color: c.text }]}>
                {vi ? 'Tìm lời' : 'Find lyrics'}
              </Text>
            </Tap>
          </View>
        </View>
      )}

      <TextInput
        // a fresh input per view: each keeps its own cursor
        key={view}
        value={shownValue}
        onChangeText={view === 'words' ? typeWords : onType}
        selection={selection}
        onSelectionChange={(e) => {
          sel.current = e.nativeEvent.selection;
          if (selection) setSelection(undefined);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        multiline
        autoCorrect={false}
        autoCapitalize={view === 'words' ? 'sentences' : 'none'}
        placeholder={
          view === 'words'
            ? vi
              ? 'Gõ hoặc dán lời ở đây — mỗi câu hát một dòng'
              : 'Type or paste the lyrics here — one line each'
            : vi
              ? '[00:12.50]Câu hát… — mỗi dòng một câu'
              : '[00:12.50]A line… — one per line'
        }
        placeholderTextColor={c.text3}
        style={[s.editor, view === 'lrc' && s.editorCode, empty && !focused && s.editorEmpty]}
        scrollEnabled
        accessibilityLabel={
          view === 'words'
            ? vi
              ? 'Lời bài hát'
              : 'Lyrics text'
            : vi
              ? 'Lời bài hát dạng LRC'
              : 'Lyrics as LRC'
        }
      />

      {wordNote > 0 && (
        <View style={s.note}>
          <Ionicons name="information-circle" size={15} color="#FBBF24" />
          <Text style={s.noteText}>
            {vi
              ? `${wordNote} chữ mới trong dòng nhảy chữ có giờ ước tính — kiểm tra ở Đồng bộ › Theo chữ`
              : `${wordNote} new word(s) in word-synced lines got an estimated time — check in Sync › Words`}
          </Text>
          <Tap
            feedback="opacity"
            hitSlop={8}
            onPress={() => setWordNote(0)}
            accessibilityLabel={vi ? 'Ẩn ghi chú' : 'Dismiss'}
          >
            <Ionicons name="close" size={15} color={c.text3} />
          </Tap>
        </View>
      )}

      {/* where you are + the next step */}
      <View style={s.foot}>
        <View style={{ flex: 1 }}>
          <Text style={s.footText} numberOfLines={1}>
            {status}
          </Text>
          {statusSub ? (
            <Text style={s.footSub} numberOfLines={1}>
              {statusSub}
            </Text>
          ) : null}
        </View>
        {!empty &&
          (fullyTimed && dirty ? (
            <Tap
              onPress={onSave}
              style={[s.nextBtn, { backgroundColor: palette.accent }]}
              accessibilityLabel={vi ? 'Lưu lời của bạn' : 'Save your lyrics'}
            >
              <Ionicons name="checkmark" size={16} color={palette.onAccent} />
              <Text style={[s.nextText, { color: palette.onAccent }]}>{vi ? 'Lưu' : 'Save'}</Text>
            </Tap>
          ) : (
            <Tap
              onPress={onGoSync}
              style={[s.nextBtn, fullyTimed ? s.nextGhost : { backgroundColor: palette.accent }]}
              accessibilityLabel={vi ? 'Tiếp: đồng bộ với nhạc' : 'Next: sync with the music'}
            >
              <Ionicons name="pulse" size={15} color={fullyTimed ? c.text : palette.onAccent} />
              <Text style={[s.nextText, { color: fullyTimed ? c.text : palette.onAccent }]}>
                {vi ? 'Đồng bộ' : 'Sync'}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={14}
                color={fullyTimed ? c.text : palette.onAccent}
              />
            </Tap>
          ))}
      </View>

      {/* the ⋯ menu */}
      {menu && (
        <>
          <Pressable
            style={s.menuScrim}
            onPress={() => setMenu(false)}
            accessibilityLabel={vi ? 'Đóng menu' : 'Close menu'}
          />
          <View style={[s.menu, paneH > 0 && { maxHeight: paneH - 44 }]}>
            <ScrollView bounces={false} keyboardShouldPersistTaps="handled">
              {menuItems.map((m) => (
                <Tap
                  key={m.id}
                  feedback="opacity"
                  onPress={() => {
                    setMenu(false);
                    m.onPress();
                  }}
                  style={s.menuRow}
                  accessibilityLabel={m.label}
                  accessibilityState={m.on !== undefined ? { checked: m.on } : undefined}
                >
                  <Ionicons
                    name={m.icon}
                    size={17}
                    color={m.danger ? '#F87171' : m.on ? palette.accent : c.icon}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.menuText, m.danger && { color: '#F87171' }]}>{m.label}</Text>
                    <Text style={s.menuNote}>{m.note}</Text>
                  </View>
                  {m.on !== undefined && (
                    <View style={[s.switch, m.on && { backgroundColor: palette.accent }]}>
                      <View style={[s.knob, m.on && { alignSelf: 'flex-end' }]} />
                    </View>
                  )}
                </Tap>
              ))}
            </ScrollView>
          </View>
        </>
      )}
    </View>
  );
};

const makeStyles = (c: UiColors) => ({
  bar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginBottom: 8,
  },
  chip: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 99,
    backgroundColor: c.field,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  chipText: { color: c.text, fontSize: 13, fontWeight: '700' as const },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: c.field,
  },
  off: { opacity: 0.35 },
  legend: { color: c.text3, fontSize: 11.5, marginTop: -2, marginBottom: 6 },
  guide: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
    padding: 14,
    gap: 10,
    marginBottom: 10,
  },
  guideTitle: { color: c.text, fontSize: 15.5, fontWeight: '800' as const },
  step: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10 },
  stepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  stepNumText: { fontSize: 12, fontWeight: '900' as const },
  stepText: { flex: 1, color: c.text2, fontSize: 13.5, lineHeight: 18 },
  guideBtns: { flexDirection: 'row' as const, gap: 8, marginTop: 4 },
  bigBtn: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    height: 42,
    borderRadius: 12,
  },
  bigBtnGhost: { backgroundColor: c.field },
  bigBtnText: { fontSize: 14, fontWeight: '800' as const },
  editor: {
    flex: 1,
    color: c.text,
    fontSize: 16,
    lineHeight: 26,
    backgroundColor: c.field,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    textAlignVertical: 'top' as const,
  },
  editorCode: {
    fontSize: 13.5,
    lineHeight: 21,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  editorEmpty: { minHeight: 90 },
  note: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(251,191,36,0.10)',
  },
  noteText: { flex: 1, color: c.text2, fontSize: 12, lineHeight: 16 },
  foot: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    marginTop: 10,
  },
  footText: { color: c.text, fontSize: 13, fontWeight: '700' as const },
  footSub: { color: c.text3, fontSize: 11.5, marginTop: 1 },
  nextBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 20,
  },
  nextGhost: { backgroundColor: c.field },
  nextText: { fontSize: 14, fontWeight: '800' as const },
  menuScrim: {
    position: 'absolute' as const,
    top: -400,
    left: -40,
    right: -40,
    bottom: -100,
    zIndex: 20,
  },
  menu: {
    position: 'absolute' as const,
    top: 40,
    right: 0,
    width: 292,
    maxWidth: '100%' as const,
    zIndex: 21,
    borderRadius: 16,
    paddingVertical: 6,
    backgroundColor: c.sheet,
    borderWidth: 1,
    borderColor: c.borderStrong,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  menuRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  menuText: { color: c.text, fontSize: 14, fontWeight: '700' as const },
  menuNote: { color: c.text3, fontSize: 11.5, marginTop: 1 },
  switch: {
    width: 36,
    height: 21,
    borderRadius: 11,
    padding: 2,
    backgroundColor: c.borderStrong,
    justifyContent: 'center' as const,
  },
  knob: { width: 17, height: 17, borderRadius: 9, backgroundColor: '#FFF' },
});
