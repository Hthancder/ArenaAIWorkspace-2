// Lyrics for one song, your way: search every source and pick the right lyrics, paste / write
// your own (LRC or plain, with tap-to-time while the song plays), turn lyrics off, keep an
// offline copy, or go back to automatic. Choices are remembered for next time.

import { Ionicons } from '@expo/vector-icons';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { ScreenCover } from '../../services/appActivity';
import { withSearchDeadline } from '../../services/discovery/searchBroker';
import { deviceArtwork,privateDeviceTrack } from '../../services/audio/devicePlayback';
import { isLocalTrack } from '../../services/local/localLibrary';
import {confirmAsk} from '../library/confirmAsk';
import { lyricsFromText } from '../../services/lyrics/lyricsService';
import { lrcRows } from '../../services/lyrics/lrcEdit';
import {
  LYRICS_SOURCES,
  LyricsCandidate,
  queryOf,
  searchLyricsReport,
} from '../../services/lyrics/lyricsSources';
import {
  clearStoredLyrics,
  editorLyricsSnapshot,
  lyricsRevision,
  lyricsToLrc,
  markNoLyrics,
  saveLyricsOffline,
  setLyricsOverride,
  storedLyricsInfo,
  useStoredLyrics,
} from '../../services/lyrics/lyricsStore';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { LyricsData, Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';
import { TapFlush } from '../../services/lyrics/tapBatch';
import { MAX_DRAFT_CHARS, clearLyricsDraft, loadLyricsDraftSnapshot, saveLyricsDraft } from '../../services/lyrics/lyricsDrafts';
import { beginLyricsEditSession } from '../../services/lyrics/editingSession';
import {useSettledLyricText} from './useSettledLyricText';
import { LyricRangeTool } from './LyricRangeTool';
import { LyricsTimingPane } from './LyricsTimingPane';
import { LyricsCopyPane } from './LyricsCopyPane';
import { LyricsWritePane } from './LyricsWritePane';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { ToastHere } from '../overlay/ToastPill';

// ---------- open/close store ----------

let flushOwner: ((next:()=>void)=>void)|null=null;
let target: { track: Track; tab?: Tab; restoreFocus?:()=>void } | null = null;
const subs = new Set<() => void>();
export function openLyricsEditor(track: Track | null, tab?: Tab, restoreFocus?:()=>void) {
  const apply=()=>{
    const restore=!track?target?.restoreFocus:undefined;
    target=track?{track,tab,restoreFocus}:null;
    subs.forEach(f=>f());
    if(restore&&Platform.OS==='web')requestAnimationFrame(()=>{if(!target)restore();});
  };
  if (flushOwner && target && target.track.id!==track?.id) flushOwner(apply); else apply();
}
// A quick Back can reach the player while this modal is still animating in.
export function dismissLyricsEditorIfOpen() {
  if(!target)return false;
  openLyricsEditor(null);
  return true;
}
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
export const useLyricsEditorTarget = () =>
  useSyncExternalStore(
    subscribe,
    () => target,
    () => target
  );

type Tab = 'search' | 'write' | 'sync' | 'copy';

// Unsaved edits per song, kept while the app runs: closing the editor to find a spot in the
// player and coming back picks up exactly where you left off.


const sourceName = (id: string) => LYRICS_SOURCES.find((s) => s.id === id)?.name || id;

const fmtDur = (s?: number) =>
  s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '';

export function providerLabel(d: LyricsData, vi: boolean): string {
  if (d.provider === 'Local') return vi ? 'Tệp trên máy' : 'Local file';
  if (d.provider === 'Built-in') return 'HolySic';
  if (d.provider === 'User') return vi ? 'Lời của bạn' : 'Your lyrics';
  return d.provider;
}

// ---------- the sheet ----------

export const LyricsEditor: React.FC = () => {
  const tg = useLyricsEditorTarget();
  const shown = tg;
  const back=useRef<()=>void>(()=>openLyricsEditor(null));
  // the sheet hides the app: its moving decoration rests meanwhile (the editor gets the CPU)
  const open = !!tg;
  useEffect(() => (open ? ScreenCover.push() : undefined), [open]);
  if (!shown) return null;
  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={!!tg}
      transparent
      animationType="slide"
      onRequestClose={()=>back.current()}
    >
      <EditorBody key={shown.track.id} track={shown.track} startTab={shown.tab} back={back} />
      <ToastHere visible={!!tg} />
    </Modal>
  );
};

const EditorBody: React.FC<{track:Track;startTab?:Tab;back:React.RefObject<()=>void>}> = ({ track, startTab, back }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const {height,width,fontScale}=useWindowDimensions();
  const short=height<445;
  const inline=short&&width-insets.left-insets.right>=500&&fontScale<=1.2;
  const {
    palette,
    prefs,
    showToast,
    haptic,
    currentTrack,
    lyrics: playingLyrics,
    reloadLyrics,
    isOnline,
    downloads,
    playTrack,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  useStoredLyrics();
  const info = storedLyricsInfo(track);
  const isCurrent = currentTrack?.id === track.id;
  useEffect(() => beginLyricsEditSession(track.id), [track.id]);
  const offlineSong = isLocalTrack(track) || !!downloads[track.id];

  // what the song shows now
  const [current, setCurrent] = useState<LyricsData | null>(
    !privateDeviceTrack(track) && isCurrent && playingLyrics?.trackId === track.id ? playingLyrics : null
  );
  const owner=useRef(true), revision=useRef<string|undefined>(undefined);
  const [failure,setFailure]=useState('');
  const fail=(e:unknown)=>{if(owner.current)setFailure(e instanceof Error ? e.message : 'storage');};
  const [ready,setReady] = useState(false);
  const [tab, setTab] = useState<Tab>(startTab || 'search');
  const [largeHeader, setLargeHeader] = useState(false);
  const [manage,setManage]=useState(false);
  const manageDoor=useRef<View>(null);
  const modeDoors=useRef<Partial<Record<Tab,View>>>({});
  const close = () => openLyricsEditor(null);
  const closeManage=()=>{
    setManage(false);
    if(Platform.OS==='web')requestAnimationFrame(()=>manageDoor.current?.focus());
  };
  const chooseMode=(id:Tab,focus:boolean)=>{
    if(id===tab)return;
    haptic('selection');TapFlush.run();setManage(false);setTab(id);
    if(focus&&Platform.OS==='web')requestAnimationFrame(()=>modeDoors.current[id]?.focus());
  };
  back.current=tab==='copy'?()=>chooseMode('write',true):manage&&tab==='search'?closeManage:close;
  const applied = (msg:string) => {
    if (!owner.current)return;
    haptic('light');showToast(msg);if(isCurrent)reloadLyrics();close();
  };

  // ── search ──
  const q = useMemo(() => {
    const data=queryOf(track);
    // The editor never needs an imported file's album tag, path or source ID for remote search.
    return privateDeviceTrack(track)?{title:data.title,artist:data.artist,durationSec:data.durationSec}:data;
  }, [track]);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<LyricsCandidate[] | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<Record<string, LyricsData | null | 'loading'>>({});
  const searchSeq = useRef(0);
  const request = useRef<AbortController|null>(null);
  const [searchStatus,setSearchStatus]=useState<'idle'|'offline'|'ready'|'partial'|'unavailable'|'disabled'>('idle');
  const runSearch = async (free?:string) => {
    const seq=++searchSeq.current;request.current?.abort();setPreview({});setOpenKey(null);
    if(!isOnline){setSearchStatus('offline');setSearching(false);setResults(null);return;}
    const ac=new AbortController();request.current=ac;
    setSearching(true);setResults(null);
    try {
      const found=await searchLyricsReport(q,free?.trim()||undefined,prefs.lyricsSources,ac.signal);
      if(owner.current && searchSeq.current===seq){setResults(found.candidates);setSearchStatus(found.status);}
    }catch{if(owner.current&&searchSeq.current===seq)setSearchStatus('unavailable');}
    finally{if(owner.current&&searchSeq.current===seq)setSearching(false);}
  };
  useEffect(()=>{++searchSeq.current;request.current?.abort();setResults(null);setSearching(false);setSearchStatus('idle');setOpenKey(null);setPreview({});
    if(tab==='search' && isOnline && !privateDeviceTrack(track))void runSearch();
  },[tab,isOnline,prefs.lyricsSources]);
  const toggle = async (cand: LyricsCandidate) => {
    haptic('selection');
    if (openKey === cand.key) return setOpenKey(null);
    setOpenKey(cand.key);
    if (preview[cand.key] !== undefined && preview[cand.key] !== null) return;
    setPreview((p) => ({ ...p, [cand.key]: 'loading' }));
    if(!isOnline)return;
    const seq=searchSeq.current;
    const d = await withSearchDeadline(s=>cand.load(s),request.current?.signal,8000).catch(() => null);
    if(!owner.current||seq!==searchSeq.current)return;
    setPreview((p) => ({ ...p, [cand.key]: d && d.lines.length ? d : null }));
  };
  const pickCandidate = async (cand: LyricsCandidate, d: LyricsData) => {
    try {if(revision.current===undefined)throw Error('lyrics_unreadable');await setLyricsOverride(track, { ...d, trackId: track.id }, cand.source, revision.current);} catch(e){fail(e);return;}
    applied(
      vi
        ? `Đã dùng lời từ ${sourceName(cand.source)}`
        : `Using lyrics from ${sourceName(cand.source)}`
    );
  };

  // ── write ──
  const initialText = useMemo(
    () => (current && current.lines.length ? lyricsToLrc(current) : ''),
    [current]
  );
  // null = untouched; an unsaved draft from earlier in this session comes back
  const [text, setTextRaw] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const shownText = text ?? initialText;
  // undo / redo for every change — typing too (a burst of typing is one step)
  const history = useRef<string[]>([]);
  const future = useRef<string[]>([]);
  const lastType = useRef(0);
  const [, bumpHistory] = useState(0);
  // the latest text, for callbacks that stay the same between renders (the timing pane is
  // memoised: a tap re-renders only what changed)
  const textNow = useRef(shownText);
  // (written by every change below, never from a render: a tap's text arrives as a low-priority
  // update, and a render in between mustn't take this back to an older text; until the first
  // edit it follows the loaded lyrics)
  if (text === null && !history.current.length) textNow.current = initialText;

  const knownDraft=useRef<string|null|undefined>(undefined);
  const knownBase=useRef<string|null>(null), earlyDraftConflict=useRef(false);
  const hydration=useRef<Promise<void>>(Promise.resolve()), edited=useRef(false);
  const hydrate=()=>{
    const job=(async()=>{
      const [snapshot, draft]=await Promise.all([editorLyricsSnapshot(track,playingLyrics),loadLyricsDraftSnapshot(track.id)]);
      if(!owner.current)return;
      revision.current=draft?.base??snapshot.revision;knownDraft.current=draft?.text??null;knownBase.current=draft?.base??null;setCurrent(snapshot.data);setReady(true);
      if(draft?.base!==undefined && draft.base!==snapshot.revision)setFailure('lyrics_conflict');
      if(draft && edited.current && draft.text!==textNow.current){
        earlyDraftConflict.current=true;setFailure('lyrics_draft_conflict');
      }
      if(draft!==null&&!edited.current){textNow.current=draft.text;setRestored(true);setTextRaw(draft.text);}
    })();
    hydration.current=job;void job.catch(fail);return job;
  };
  useEffect(()=>{owner.current=true;void hydrate().catch(()=>{});
    return ()=>{owner.current=false;++searchSeq.current;request.current?.abort();};
  },[track.id]);
  // a run of the same kind of quick edit (tapping a line word by word, nudging) is one undo step
  const remember=(stack:string[],value:string)=>{
    stack.push(value);
    let size=stack.reduce((sum,item)=>sum+item.length,0);
    // A big pasted song must not keep 150 other full-size copies alive.
    while(stack.length>1 && (stack.length>150 || size>2_000_000))size-=stack.shift()!.length;
  };
  const lastKind = useRef<{ kind: string; at: number } | null>(null);
  const push = (prev: string) => {
    remember(history.current,prev);
    future.current = [];
  };
  const changeRef = useRef<(next: string, kind?: string) => void>(() => {});
  changeRef.current = (next: string, kind?: string) => {
    edited.current=true;
    const prev = textNow.current;
    if (next === prev) return;
    const now = Date.now();
    const lk = lastKind.current;
    const same = !!kind && !!lk && lk.kind === kind && now - lk.at < 1500;
    if (!same) push(prev);
    lastKind.current = kind ? { kind, at: now } : null;
    lastType.current = 0;
    textNow.current = next;
    bumpHistory((n) => n + 1);
    setTextRaw(next);
  };
  const change = useCallback((next: string, kind?: string) => changeRef.current(next, kind), []);
  const type = (next: string) => {
    edited.current=true;
    const now = Date.now();
    if (now - lastType.current > 1200) push(shownText);
    lastType.current = now;
    lastKind.current = null;
    textNow.current = next;
    bumpHistory((n) => n + 1);
    setTextRaw(next);
  };
  const undoRef = useRef(() => {});
  undoRef.current = () => {
    TapFlush.run(); // a run of taps still waiting is written — and so undone as one step
    const prev = history.current.pop();
    if (prev === undefined) return;
    remember(future.current,textNow.current);
    lastType.current = 0;
    lastKind.current = null;
    textNow.current = prev;
    bumpHistory((n) => n + 1);
    setTextRaw(prev);
  };
  const redoRef = useRef(() => {});
  redoRef.current = () => {
    TapFlush.run();
    const next = future.current.pop();
    if (next === undefined) return;
    remember(history.current,textNow.current);
    lastType.current = 0;
    lastKind.current = null;
    textNow.current = next;
    bumpHistory((n) => n + 1);
    setTextRaw(next);
  };
  const undo = useCallback(() => undoRef.current(), []);
  const redo = useCallback(() => redoRef.current(), []);
  // Reading the whole song through the real parser takes a while on a phone: it runs on the
  // settled text, after the screen has answered the finger (a tap never waits for it). Saving
  // reads the exact text again.
  const settledText = useSettledLyricText(tab==='write'?shownText:'');
  // lines without a time are kept (spread between their timed neighbours) — never dropped
  const parsed = useMemo(
    () =>
      settledText.trim()
        ? lyricsFromText(settledText, track.durationSec, { keepUntimed: true })
        : null,
    [settledText, track.durationSec]
  );
  const untimedCount = useMemo(
    () => (parsed?.synced ? parsed.lines.filter((l) => l.estimated).length : 0),
    [parsed]
  );
  const wordLines = useMemo(
    () => settledText ? lrcRows(settledText).filter((r) => r.wordTimed).length : 0,
    [settledText]
  );
  const dirty = text !== null && text !== initialText;
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined), chain=useRef<Promise<void>>(Promise.resolve());
  const original=useRef(initialText);original.current=initialText;
  const pendingSave=useRef<Promise<void>|null>(null);
  const flushDraft=(committedText?:string)=>{
    if(timer.current)clearTimeout(timer.current);
    const job=chain.current.catch(()=>{}).then(async()=>{
      if(!edited.current&&committedText===undefined)return;
      await hydration.current;
      if(knownDraft.current===undefined)throw Error('lyrics_unreadable');
      if(earlyDraftConflict.current)throw Error('lyrics_draft_conflict');
      // Do not let an in-flight Save A clear a later edit B or acknowledge a newer base
      // than the one actually written. A second flush can rebase B after A commits.
      const base=revision.current;
      const next=textNow.current===(committedText??original.current)?null:textNow.current;
      if(knownDraft.current===next && (next===null||knownBase.current===base))return;
      if(next===null)await clearLyricsDraft(track.id,knownDraft.current,knownBase.current);
      else await saveLyricsDraft(track.id,next,knownDraft.current,base,knownBase.current);
      knownDraft.current=next;knownBase.current=next===null?null:base??null;
    });
    chain.current=job;return job;
  };
  const persistRef=useRef(flushDraft);persistRef.current=flushDraft;
  const leaving=useRef(false);
  const [confirmLeave,setConfirmLeave]=useState(false);
  useEffect(()=>{
    const finish=(next:()=>void)=>{
      if(leaving.current)return;
      leaving.current=true;
      // Edits are still accepted while another tab holds the draft lock. Close only once
      // the stored value acknowledges the latest text, including taps queued during the wait.
      void (async()=>{
        while(owner.current){
          TapFlush.run();
          if(pendingSave.current){
            await pendingSave.current;
            continue;
          }
          const captured=textNow.current;
          await persistRef.current();
          TapFlush.run();
          if(!owner.current)return;
          const latest=textNow.current===original.current?null:textNow.current;
          if(pendingSave.current || captured!==textNow.current || (edited.current && knownDraft.current!==latest))continue;
          next();
          return;
        }
      })().catch(fail).finally(()=>{leaving.current=false;});
    };
    flushOwner=finish;
    return ()=>{if(flushOwner===finish)flushOwner=null;};
  },[track.id]);
  useEffect(()=>{
    if(!edited.current)return;
    timer.current=setTimeout(()=>{void persistRef.current().catch(fail);},500);
    return ()=>{clearTimeout(timer.current);};
  },[text,initialText]);
  const commitText = async () => {
    // word taps still waiting are written first; then the exact text as it is now (not the
    // settled copy used for the screen)
    TapFlush.run();
    const shownText = textNow.current;
    if(shownText.length>MAX_DRAFT_CHARS){fail(Error('lyrics_too_large'));return;}
    const parsed = shownText.trim()
      ? lyricsFromText(shownText, track.durationSec, { keepUntimed: true })
      : null;
    const untimedCount = parsed?.synced ? parsed.lines.filter((l) => l.estimated).length : 0;
    if (!parsed || !parsed.lines.length) {
      showToast(vi ? 'Chưa có lời để lưu' : 'Nothing to save yet');
      return;
    }
    const data: LyricsData = {
      ...parsed,
      trackId: track.id,
      provider: 'User',
      // the text exactly as written: reopening the editor shows the untimed lines again
      editText: shownText,
    };
    try {
      if(revision.current===undefined)throw Error('lyrics_unreadable');
      await flushDraft();
      const savedRevision=await setLyricsOverride(track,data,'user',revision.current);
      if(typeof savedRevision!=='string')throw Error('lyrics_unreadable');
      // Use the receipt from our transaction, never another editor’s latest published revision.
      revision.current=savedRevision;
      if(!owner.current)return;
      original.current=shownText;
      setCurrent({...data,origin:'override'});
      if (isCurrent) reloadLyrics();
      TapFlush.run();
      await flushDraft(shownText);
      if(!owner.current || textNow.current!==shownText)return;
      edited.current=false;setFailure('');
    }catch(e){fail(e);return;}
    haptic('light');
    showToast(
      untimedCount
        ? vi
          ? `Đã lưu · ${untimedCount} dòng chưa có giờ vẫn được giữ`
          : `Saved · ${untimedCount} untimed lines kept`
        : vi
          ? 'Đã lưu lời của bạn cho bài này'
          : 'Saved your lyrics for this song'
    );
    // stay open: keep timing from here (Close when done)
    setTextRaw(null);
    history.current = [];
    future.current = [];
    bumpHistory((n) => n + 1);
  };
  const saveText = () => {
    if(!pendingSave.current) {
      pendingSave.current=commitText().finally(()=>{pendingSave.current=null;});
    }
    return pendingSave.current;
  };
  // ── status line ──
  const status = (() => {
    if (info?.kind === 'none')
      return vi ? 'Bạn đã tắt lời cho bài này' : 'You turned lyrics off for this song';
    if (info?.kind === 'override'){
      const source=info.from?sourceName(info.from):'';
      const picked=source?' · '+source:'';
      return info.from==='user'
        ? vi?'Lời bạn nhập · Đã lưu trên máy':'Your lyrics · Saved on this device'
        : vi?'Lời bạn chọn'+picked+' · Đã lưu trên máy':'Chosen lyrics'+picked+' · Saved on this device';
    }
    if (!current) return vi ? 'Đang tải lời hiện tại…' : 'Loading current lyrics…';
    if (!current.lines.length)
      return vi ? 'Chưa tìm thấy lời tự động' : 'No automatic lyrics found';
    const kind = current.wordSynced
      ? vi
        ? 'theo từng chữ'
        : 'word-synced'
      : current.synced
        ? vi
          ? 'đồng bộ'
          : 'synced'
        : vi
          ? 'không đồng bộ'
          : 'plain';
    const where = info?.kind === 'saved' ? (vi ? ' · đã lưu offline' : ' · saved offline') : '';
    return `${vi ? 'Tự động' : 'Automatic'}: ${providerLabel(current, vi)} · ${kind}${where}`;
  })();
  const canKeepOffline =
    !info &&
    !!current?.lines.length &&
    current.provider !== 'Built-in' &&
    current.provider !== 'Local';
  const restoreLabel=info?.kind==='none'?(vi?'Bật lời tự động':'Enable automatic lyrics'):
    info?.kind==='saved'?(vi?'Xoá lời đã lưu':'Remove saved lyrics'):(vi?'Dùng lại lời tự động':'Use automatic lyrics again');
  const turnOff=vi?'Tắt lời bài này':'Turn off lyrics for this song';
  const clearOrTurnOff=(off:boolean)=>{
    const held=revision.current;
    if(!owner.current||held===undefined){fail(Error('lyrics_unreadable'));return;}
    const write=async()=>{
      if(!owner.current||held!==revision.current)return;
      try{
        if(off)await markNoLyrics(track,held);
        else await clearStoredLyrics(track,held);
      }catch(e){fail(e);return;}
      applied(off?(vi?'Đã tắt lời bài này':'Lyrics turned off for this song'):
        (vi?'Đã quay về lời tự động':'Back to automatic lyrics'));
    };
    if(!off&&info?.kind==='none'){void write();return;}
    confirmAsk((off?turnOff:restoreLabel)+'?',info?.kind==='override'?
      (vi?'Lời đã chọn hoặc sửa cho đúng bản thu này sẽ bị thay thế. Tệp nhạc và LRC gốc không đổi.':
        'The chosen or edited lyrics for this recording will be replaced. The audio and original LRC files stay.'):
      (vi?'Chỉ áp dụng cho lời bài này, không thay tệp nhạc.':'Only this song’s lyrics change, not the audio file.'),
      off?(vi?'Tắt lời':'Turn off'):(vi?'Tiếp tục':'Continue'),vi?'Huỷ':'Cancel',()=>void write());
  };

  const rangeTool = (
    <LyricRangeTool source={shownText} vi={vi} color={palette.accent} ink={c.text} muted={c.text2}
                apply={(original,next)=>{if(!owner.current || textNow.current!==original)return false;change(next);return true;}} />
  );
  return (
    <View style={s.root}>
      <Pressable style={s.scrim} onPress={()=>back.current()} accessible={false} focusable={false}/>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={s.wrap}
        pointerEvents="box-none"
      >
        <View
          style={[
            s.sheet,
            {
              // timing needs every point of the screen: the sheet goes (almost) to the top
              marginTop: insets.top + (short?4:tab==='sync'?6:36),
              paddingBottom:Math.max(insets.bottom,short||tab==='sync'?8:12),
              paddingLeft:Math.max(tab==='sync'?14:18,insets.left+6),
              paddingRight:Math.max(tab==='sync'?14:18,insets.right+6),
            },
            tab === 'sync' && s.sheetTight,
          ]}
        >
          {!short&&<View style={[s.handle, tab==='sync'&&{marginBottom:2}]} />}
          {tab === 'copy' ? (
            <LyricsCopyPane destination={track} ready={ready && !failure} dirty={dirty}
              hasLyrics={!!initialText.trim()} onBack={()=>chooseMode('write',true)}
              onCopy={value => {
                if (!owner.current || !ready || failure || dirty || pendingSave.current || leaving.current) return;
                change(value);
                setRestored(false);
                setTab('write');
              }}/>
          ) : <>
          <View style={[s.topBar,(short||tab==='sync')&&s.topBarTight]}>
            <Tap accessibilityRole="button" accessibilityLabel={vi?'Đóng':'Close'}
              feedback="opacity" onPress={close} style={s.topClose}>
              <Text style={s.topBtn} onLayout={e => setLargeHeader(e.nativeEvent.layout.height > 26)}>
                {vi ? 'Đóng' : 'Close'}
              </Text>
            </Tap>
            <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 8 }}>
              <Text style={s.topTitle} numberOfLines={1} accessibilityRole="header">
                {largeHeader && tab === 'sync' ? track.title : vi ? 'Lời bài hát' : 'Lyrics'}
              </Text>
              {tab !== 'search' && !(largeHeader && tab === 'sync') && (
                <Text style={s.topSub} numberOfLines={1}>
                  {track.title}
                  {track.artist ? ` · ${track.artist}` : ''}
                </Text>
              )}
            </View>
            {tab !== 'search' ? (
              <Tap
                feedback="opacity"
                onPress={saveText}
                style={s.topClose}
                accessibilityRole="button"
                accessibilityLabel={vi ? 'Lưu lời' : 'Save lyrics'}
              >
                <Text
                  style={[
                    s.topBtn,
                    s.saveBtn,
                    { color: dirty && shownText.trim() ? palette.accent : c.text3 },
                  ]}
                >
                  {vi ? 'Lưu' : 'Save'}
                </Text>
              </Tap>
            ) : (
              <View style={{ minWidth: 48 }} />
            )}
          </View>

          {!!failure && <View testID="lyrics-data-error" accessibilityLiveRegion="polite" style={s.empty}>
            <Text style={s.emptyText}>{failure.includes('conflict') ? (vi?'Bản trên máy đã đổi. Phần bạn đang sửa vẫn ở đây.':'Another edit was saved. Your text is still here.') :
              failure==='lyrics_shared_copy'?(vi?'Lời này thuộc bản thu khác có cùng thông tin. Hãy mở bản gốc để xoá; chưa có gì bị thay đổi.':'These lyrics belong to another copy with matching tags. Open that recording to remove them; nothing changed.') :
              failure==='lyrics_sidecar_too_large'?(vi?'Tệp LRC vượt 512 KiB. Hãy rút gọn bản sao rồi nhập lại; bản gốc không đổi.':'This LRC exceeds 512 KiB. Shorten and import a copy; the original is unchanged.') :
              failure==='lyrics_too_large'?(vi?'Quá 500.000 ký tự. Hãy sao chép văn bản rồi rút ngắn.':'Over 500,000 characters. Copy your text before shortening it.') :
              (vi?'Không thể đọc hoặc lưu trên máy. Văn bản vẫn mở; hãy giải phóng dung lượng rồi thử lại.':'Device storage is unavailable. Your text remains open; free up space and retry.')}</Text>
            <Tap testID={failure.includes('conflict')?'lyrics-overwrite-latest':'lyrics-draft-retry'} onPress={async()=>{
              try{
                if(failure.includes('conflict')){const [v,d]=await Promise.all([lyricsRevision(track),loadLyricsDraftSnapshot(track.id)]);revision.current=v;knownDraft.current=d?.text??null;knownBase.current=d?.base??null;earlyDraftConflict.current=false;edited.current=true;}
                else if(revision.current===undefined)await hydrate();
                await flushDraft();setFailure('');
              }catch(e){fail(e);}
            }}><Text style={s.topBtn}>{failure.includes('conflict')?(vi?'Giữ bản sửa của tôi; bấm Lưu để thay thế':'Keep my edit; press Save to replace'):(vi?'Thử lại':'Retry')}</Text></Tap>
            <Tap testID="lyrics-leave-unsaved" onPress={()=>{
              if(!confirmLeave){setConfirmLeave(true);return;}
              clearTimeout(timer.current);edited.current=false;openLyricsEditor(null);
            }}><Text style={s.chipText}>{confirmLeave?(vi?'Xác nhận đóng, bỏ sửa đổi chưa lưu':'Confirm close without unsaved changes'):(vi?'Đóng mà không ghi đè bản trên máy…':'Close without changing the stored copy…')}</Text></Tap>
          </View>}
          {/* tabs */}
          <View style={[s.segments, (short||tab==='sync')&&s.segmentsTight]} accessibilityRole="tablist">
            {(
              [
                ['search', 'search', vi ? 'Tìm lời' : 'Find'],
                ['write', 'create-outline', vi ? 'Soạn lời' : 'Write'],
                ['sync', 'pulse', vi ? 'Đồng bộ' : 'Sync'],
              ] as const
            ).map(([id, icon, label],i) => {
              const on = tab === id;
              return (
                <Tap
                  key={id}
                  ref={node=>{if(node)modeDoors.current[id]=node;else delete modeDoors.current[id];}}
                  testID={'lyrics-mode-'+id} focusable={Platform.OS!=='web'||on}
                  onPress={()=>chooseMode(id,false)}
                  {...(Platform.OS==='web'?{onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{
                    const ids:Tab[]=['search','write','sync'];
                    const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
                    if(!d&&e.key!=='Home'&&e.key!=='End')return;
                    e.preventDefault();
                    chooseMode(ids[e.key==='Home'?0:e.key==='End'?2:(i+d+3)%3],true);
                  }}:{})}
                  style={[
                    s.segment,
                    tab === 'sync' && s.segmentTight,
                    on && { backgroundColor: palette.accent },
                  ]}
                  accessibilityRole="tab"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: on }}
                  aria-selected={on}
                >
                  {!largeHeader && <Ionicons name={icon} size={14} style={{width:16,lineHeight:18,textAlign:"center"}} color={on ? palette.onAccent : c.text2} />}
                  <Text style={[s.segmentText, { color: on ? palette.onAccent : c.text2 }]}>
                    {label}
                  </Text>
                </Tap>
              );
            })}
          </View>

          {tab === 'search' ? (
              <ScrollView testID="lyrics-find-body" style={s.list}
                keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
                contentContainerStyle={{paddingBottom:12}}>
                <View style={[s.songRow,inline&&s.songShort]}>
                  <ArtworkImage source={{uri:privateDeviceTrack(track)?deviceArtwork(track):track.artworkUrl}}
                    style={[s.art,inline&&s.artShort]} trackId={track.id} recording={track} />
                  <View style={{flex:1,minWidth:0}}>
                    <Text style={s.songTitle} numberOfLines={2}>{track.title}</Text>
                    <Text style={s.songArtist} numberOfLines={2}>
                      {[track.artist,track.durationSec?fmtDur(track.durationSec):''].filter(Boolean).join(' · ')}
                    </Text>
                    <Text testID="lyrics-current-source" style={[s.status,{color:info?palette.accent:c.text2}]}
                      accessibilityLiveRegion="polite">{status}</Text>
                  </View>
                  <Tap ref={manageDoor} testID="lyrics-manage" accessibilityRole="button"
                    accessibilityLabel={vi?'Quản lý lời':'Manage lyrics'} accessibilityState={{expanded:manage}} aria-expanded={manage}
                    onPress={()=>setManage(v=>!v)} style={s.manageDoor} feedback="opacity">
                    <Ionicons name={manage?'chevron-up':'options-outline'} size={17} color={c.icon}/>
                    {inline&&<Text style={s.chipText}>{vi?'Quản lý lời':'Manage lyrics'}</Text>}
                  </Tap>
                </View>
                {manage&&<View testID="lyrics-manage-actions" style={s.managePanel}>
                  {!inline&&<Text style={s.manageHeading} accessibilityRole="header">{vi?'Quản lý lời của bản này':'Lyrics for this recording'}</Text>}
                  <View style={s.manageActions}>
                    {info&&<Tap testID="lyrics-restore-auto" accessibilityRole="button" onPress={()=>clearOrTurnOff(false)}
                      style={s.chip}>
                      <Ionicons name={info.kind==='saved'?'trash-outline':'refresh-outline'} size={16} color={c.icon}/>
                      <Text style={s.chipText}>{restoreLabel}</Text>
                    </Tap>}
                    {canKeepOffline&&current&&<Tap accessibilityRole="button" style={s.chip}
                      onPress={async()=>{
                        try{if(revision.current===undefined||!await saveLyricsOffline(track,current,revision.current))throw Error('lyrics_conflict');}
                        catch(e){fail(e);return;}
                        haptic('light');showToast(vi?'Đã lưu lời để nghe offline':'Lyrics saved for offline');
                      }}>
                      <Ionicons name="cloud-download-outline" size={16} color={c.icon}/>
                      <Text style={s.chipText}>{vi?'Lưu lời offline':'Keep offline'}</Text>
                    </Tap>}
                    {info?.kind!=='none'&&<Tap testID="lyrics-turn-off" accessibilityRole="button" onPress={()=>clearOrTurnOff(true)}
                      style={s.chip}>
                      <Ionicons name="eye-off-outline" size={16} color={c.icon}/>
                      <Text style={s.chipText}>{turnOff}</Text>
                    </Tap>}
                  </View>
                  {!offlineSong&&!info&&<Text style={s.fieldHint}>{vi?'Bài tải về sẽ tự lưu lời':'Downloads keep lyrics automatically'}</Text>}
                </View>}
                {!isOnline?<View testID="lyrics-find-offline" style={s.offlineStatus}>
                  <Ionicons name="cloud-offline-outline" size={18} color={c.text2}/>
                  <View style={{flex:1,minWidth:0}}>
                    <Text style={s.manageHeading}>{vi?'Đang ngoại tuyến':'Offline'}</Text>
                    <Text style={s.fieldHint}>{vi?'Lời trên máy vẫn dùng được. Kết nối để tìm nguồn khác.':
                      'On-device lyrics still work. Connect to look up other sources.'}</Text>
                  </View>
                </View>:<>
                  <View style={s.searchLine}>
                    <View style={s.searchRow}>
                      <Ionicons name="search" size={16} color={c.text3}/>
                      <TextInput testID="lyrics-query" value={query} onChangeText={setQuery}
                        placeholder={[track.artist,track.title].filter(Boolean).join(' ')}
                        placeholderTextColor={c.text3} returnKeyType="search" onSubmitEditing={()=>runSearch(query)}
                        style={s.searchInput} autoCorrect={false} accessibilityLabel={vi?'Tìm lời':'Search lyrics'}/>
                      {!!query&&<Tap feedback="opacity" style={s.clearQuery} accessibilityRole="button"
                        accessibilityLabel={vi?'Xoá từ tìm':'Clear query'} onPress={()=>{
                          setQuery('');++searchSeq.current;request.current?.abort();setResults(null);
                          setSearching(false);setOpenKey(null);setSearchStatus('idle');
                        }}>
                        <Ionicons name="close-circle" size={17} color={c.text3}/>
                      </Tap>}
                    </View>
                    <Tap testID="lyrics-online-search" accessibilityRole="button" onPress={()=>runSearch(query)}
                      style={[s.searchSubmit,{backgroundColor:palette.accent}]}>
                      <Text style={[s.chipText,{color:palette.onAccent}]}>{vi?'Tìm trực tuyến':'Search online'}</Text>
                    </Tap>
                  </View>
                  <Text style={[s.fieldHint,s.privateFoot]}>{vi?'Tìm trực tuyến chỉ gửi từ khóa đã nhập hoặc tên bài, nghệ sĩ và thời lượng đến các nguồn lời đang bật.':
                    'Online search sends the query or title, artist and duration to enabled lyrics sources.'}</Text>
                  {['partial','unavailable','disabled'].includes(searchStatus)&&<Text accessibilityLiveRegion="polite" style={s.fieldHint}>
                    {searchStatus==='partial'?(vi?'Một số nguồn không phản hồi.':'Some sources did not respond.'):
                      searchStatus==='disabled'?(vi?'Chưa bật nguồn tìm lời.':'No search source is enabled.'):
                      (vi?'Không thể truy cập nguồn tìm lời.':'Search sources are unavailable.')}
                  </Text>}
                {searching ? (
                  <View style={s.empty}>
                    <ActivityIndicator color={palette.accent} />
                    <Text style={s.emptyText}>
                      {vi
                        ? 'Đang tìm trên LRCLib, NetEase, Kugou…'
                        : 'Searching LRCLib, NetEase, Kugou…'}
                    </Text>
                  </View>
                ) : !results?.length ? (
                  <View style={s.empty}>
                    <Ionicons name="musical-notes-outline" size={26} color={c.text3} />
                    <Text style={s.emptyText}>
                      {searchStatus!=='ready' ? (searchStatus==='idle'?(vi?'Chưa tìm trực tuyến.':'No online search yet.'):'') : vi
                        ? 'Không tìm thấy. Thử gõ tên bài khác đi, hoặc tự nhập lời ở tab bên cạnh.'
                        : 'Nothing found. Try other words, or write the lyrics in the next tab.'}
                    </Text>
                  </View>
                ) : (
                  results.map((cand) => {
                    const open = openKey === cand.key;
                    const pv = preview[cand.key];
                    const match = cand.probe
                      ? { label: vi ? 'Thử tải' : 'Try', color: c.text3 }
                      : cand.score >= 0.8
                        ? { label: vi ? 'Khớp' : 'Match', color: '#34D399' }
                        : cand.score >= 0.62
                          ? { label: vi ? 'Có thể đúng' : 'Likely', color: '#FBBF24' }
                          : { label: vi ? 'Ít khớp' : 'Weak', color: c.text3 };
                    return (
                      <View
                        key={cand.key}
                        style={[s.cand, open && { borderColor: palette.accent + '88' }]}
                      >
                        <Tap onPress={() => toggle(cand)} style={s.candHead} feedback="opacity">
                          <View style={[s.srcBadge, { backgroundColor: palette.accent + '22' }]}>
                            <Text style={[s.srcText, { color: palette.accent }]} numberOfLines={1}>
                              {sourceName(cand.source)}
                            </Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={s.candTitle} numberOfLines={1}>
                              {cand.title}
                            </Text>
                            <Text style={s.candMeta} numberOfLines={1}>
                              {[
                                cand.artist,
                                fmtDur(cand.durationSec),
                                cand.synced
                                  ? vi
                                    ? 'đồng bộ'
                                    : 'synced'
                                  : vi
                                    ? 'lời thường'
                                    : 'plain',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </Text>
                          </View>
                          <Text style={[s.matchText, { color: match.color }]}>{match.label}</Text>
                          <Ionicons
                            name={open ? 'chevron-up' : 'chevron-down'}
                            size={16}
                            color={c.text3}
                          />
                        </Tap>
                        {open && (
                          <View style={s.preview}>
                            {pv === 'loading' || pv === undefined ? (
                              <ActivityIndicator
                                color={palette.accent}
                                style={{ marginVertical: 10 }}
                              />
                            ) : pv === null ? (
                              <Text style={s.emptyText}>
                                {vi
                                  ? 'Nguồn này không có lời cho bài.'
                                  : 'No lyrics in this result.'}
                              </Text>
                            ) : (
                              <>
                                {pv.lines.slice(0, 8).map((l) => (
                                  <Text key={l.id} style={s.previewLine} numberOfLines={1}>
                                    {pv.synced && (
                                      <Text style={s.previewTime}>
                                        {fmtDur(l.startSec) || '0:00'}{' '}
                                      </Text>
                                    )}
                                    {l.text}
                                  </Text>
                                ))}
                                {pv.lines.length > 8 && (
                                  <Text style={s.previewMore}>
                                    {vi
                                      ? `+ ${pv.lines.length - 8} dòng nữa`
                                      : `+ ${pv.lines.length - 8} more lines`}
                                  </Text>
                                )}
                                <Tap
                                  onPress={() => pickCandidate(cand, pv)}
                                  style={[s.useBtn, { backgroundColor: palette.accent }]}
                                >
                                  <Ionicons name="checkmark" size={16} color={palette.onAccent} />
                                  <Text style={[s.useBtnText, { color: palette.onAccent }]}>
                                    {vi ? 'Dùng lời này' : 'Use these lyrics'}
                                  </Text>
                                </Tap>
                              </>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
                </>}
              </ScrollView>
          ) : (
            <>
              {/* write: the text itself · sync: time lines and words while the song plays */}
              {restored && dirty && (
                <View style={[s.draftNote, { borderColor: palette.accent + '55' }]}>
                  <Ionicons name="document-lock-outline" size={14} color={palette.accent} />
                  <Text style={s.draftText}>
                    {vi ? 'Đã mở lại bản nháp chưa lưu của bạn.' : 'Your unsaved draft is back.'}
                  </Text>
                  <Tap
                    feedback="opacity"
                    hitSlop={8}
                    onPress={() => {
                      haptic('selection');
                      change(initialText);
                    }}
                    accessibilityLabel={vi ? 'Bỏ bản nháp' : 'Discard the draft'}
                  >
                    <Text style={[s.draftBtn, { color: palette.accent }]}>
                      {vi ? 'Bỏ nháp' : 'Discard'}
                    </Text>
                  </Tap>
                </View>
              )}
              {tab === 'write' && rangeTool}
              {tab === 'sync' ? (
                isCurrent ? (
                  <LyricsTimingPane
                    rangeTool={rangeTool}
                    text={shownText}
                    onChange={change}
                    canUndo={history.current.length > 0}
                    onUndo={undo}
                    canRedo={future.current.length > 0}
                    onRedo={redo}
                    durationSec={track.durationSec || 0}
                  />
                ) : (
                  <View style={s.empty}>
                    <Ionicons name="play-circle-outline" size={28} color={c.text3} />
                    <Text style={s.emptyText}>
                      {vi
                        ? 'Gắn giờ dùng thời điểm đang phát — hãy phát bài này trước.'
                        : 'Timing uses the playing time — play this song first.'}
                    </Text>
                    <Tap
                      onPress={() => {
                        haptic('light');
                        playTrack(track);
                      }}
                      style={[s.useBtn, { backgroundColor: palette.accent, paddingHorizontal: 18 }]}
                    >
                      <Ionicons name="play" size={15} color={palette.onAccent} />
                      <Text style={[s.useBtnText, { color: palette.onAccent }]}>
                        {vi ? 'Phát bài này' : 'Play this song'}
                      </Text>
                    </Tap>
                  </View>
                )
              ) : (
                <LyricsWritePane
                  text={shownText}
                  onType={type}
                  onChange={change}
                  canUndo={history.current.length > 0}
                  onUndo={undo}
                  canRedo={future.current.length > 0}
                  onRedo={redo}
                  isCurrent={isCurrent}
                  stats={
                    parsed
                      ? {
                          lines: parsed.lines.length,
                          synced: !!parsed.synced,
                          untimed: untimedCount,
                          wordLines,
                        }
                      : null
                  }
                  dirty={dirty}
                  onSave={saveText}
                  onGoSync={() => {
                    haptic('selection');
                    setTab('sync');
                  }}
                  onCopyFrom={() => setTab('copy')}
                  onGoSearch={() => {
                    haptic('selection');
                    setTab('search');
                  }}
                />
              )}
            </>
          )}
          </>}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
};

const makeStyles = (c: UiColors) => ({
  root: { flex: 1 },
  scrim: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: c.scrim,
  },
  wrap: { flex: 1, justifyContent: 'flex-end' as const },
  sheet: {
    backgroundColor: c.sheet,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 8,
    // fills what is left above the keyboard (a fixed height would push it off the top)
    flex: 1,
    borderWidth: c.scheme === 'light' ? 0 : 1,
    borderColor: c.border,
  },
  sheetTight: { paddingHorizontal: 14, paddingTop: 6 },
  topBarTight: { paddingVertical: 2, marginBottom: 2 },
  segmentsTight: { marginTop: 2, marginBottom: 8 },
  segmentTight: { paddingVertical: 6 },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.borderStrong,
    alignSelf: 'center' as const,
    marginBottom: 8,
  },
  topBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingVertical: 8,
    marginBottom: 4,
  },
  topClose:{minWidth:44,minHeight:44,justifyContent:'center' as const},
  topBtn: { color: c.text2, fontSize: 16, fontWeight: '600' as const, minWidth: 48 },
  saveBtn: { textAlign: 'right' as const, fontWeight: '800' as const },
  topTitle: { color: c.text, fontSize: 16, fontWeight: '800' as const },
  topSub: { color: c.text3, fontSize: 11.5, fontWeight: '600' as const, marginTop: 1 },
  songRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    marginVertical: 6,
  },
  songShort:{gap:8,marginVertical:4},
  artShort:{width:46,height:46},
  art: { width: 58, height: 58, borderRadius: 10 },
  songTitle: { color: c.text, fontSize: 16, fontWeight: '800' as const },
  songArtist: { color: c.text2, fontSize: 13, marginTop: 1 },
  status: { fontSize: 12, fontWeight: '600' as const, marginTop: 3, lineHeight: 16 },
  manageDoor:{minWidth:44,minHeight:44,paddingHorizontal:5,flexDirection:'row' as const,
    gap:5,alignItems:'center' as const,justifyContent:'center' as const},
  managePanel:{gap:5,padding:8,marginBottom:8,borderRadius:12,borderWidth:1,borderColor:c.border},
  manageHeading:{color:c.text,fontSize:14,fontWeight:'700' as const},
  manageActions:{flexDirection:'row' as const,flexWrap:'wrap' as const,gap:6},
  offlineStatus:{padding:10,gap:8,marginTop:6,borderRadius:12,backgroundColor:c.field,
    flexDirection:'row' as const,alignItems:'center' as const},
  fieldHint:{color:c.text2,fontSize:12,marginTop:3,lineHeight:17},
  privateFoot:{marginBottom:8},
  chip: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    minHeight:44,maxWidth:'100%' as const,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: c.field,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  chipText: { color: c.text, fontSize: 12.5, fontWeight: '700' as const,flexShrink:1 },
  segments: {
    flexDirection: 'row' as const,
    gap: 4,
    padding: 3,
    borderRadius: 13,
    backgroundColor: c.field,
    marginTop: 4,
    marginBottom: 10,
  },
  segment: {
    flex: 1,
    flexDirection: 'row' as const,
    gap: 6,
    minHeight:44,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  segmentText: { lineHeight:18, textAlign:'center' as const, fontSize: 13, fontWeight: '700' as const },
  searchLine:{flexDirection:'row' as const,alignItems:'stretch' as const,gap:6,marginTop:6},
  searchRow: {
    flex:1,minWidth:0,minHeight:44,
    flexDirection: 'row' as const,alignItems:'center' as const,
    gap:5,backgroundColor:c.field,borderRadius:12,paddingLeft:9,
  },
  searchInput: {flex:1,minWidth:0,minHeight:44,color:c.text,fontSize:15,paddingVertical:8},
  clearQuery:{minWidth:44,minHeight:44,alignItems:'center' as const,justifyContent:'center' as const},
  searchSubmit:{minHeight:44,maxWidth:'45%' as const,paddingHorizontal:9,borderRadius:12,
    justifyContent:'center' as const,alignItems:'center' as const},
  list: { flex: 1 },
  empty: { alignItems: 'center' as const, gap: 10, paddingVertical: 30, paddingHorizontal: 16 },
  emptyText: { color: c.text2, fontSize: 13, textAlign: 'center' as const, lineHeight: 18 },
  cand: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    marginBottom: 8,
    overflow: 'hidden' as const,
  },
  candHead: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  srcBadge: { borderRadius: 7, paddingHorizontal: 7, paddingVertical: 3, maxWidth: 82 },
  srcText: { fontSize: 10.5, fontWeight: '800' as const },
  candTitle: { color: c.text, fontSize: 14.5, fontWeight: '700' as const },
  candMeta: { color: c.text2, fontSize: 12, marginTop: 1 },
  matchText: { fontSize: 11.5, fontWeight: '800' as const },
  preview: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 2,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  previewLine: { color: c.text, fontSize: 13.5, lineHeight: 21, marginTop: 2 },
  previewTime: { color: c.text3, fontSize: 11.5, fontVariant: ['tabular-nums' as const] },
  previewMore: { color: c.text3, fontSize: 12, marginTop: 4 },
  useBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    borderRadius: 12,
    paddingVertical: 10,
    marginTop: 10,
  },
  useBtnText: { fontSize: 14.5, fontWeight: '800' as const },
  modeRow: { flexDirection: 'row' as const, gap: 8, marginBottom: 8 },
  modeBtn: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1.5,
    borderColor: c.border,
  },
  modeText: { fontSize: 12.5, fontWeight: '700' as const },
  draftNote: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 8,
  },
  draftText: { flex: 1, color: c.text2, fontSize: 12 },
  draftBtn: { fontSize: 12.5, fontWeight: '800' as const },
  writeTools: { flexDirection: 'row' as const, gap: 8, paddingHorizontal: 18 },
  editor: {
    flex: 1,
    color: c.text,
    fontSize: 14,
    lineHeight: 21,
    backgroundColor: c.field,
    borderRadius: 14,
    padding: 12,
    paddingTop: 12,
    textAlignVertical: 'top' as const,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  hint: { color: c.text3, fontSize: 12, lineHeight: 17, marginTop: 8 },
});
