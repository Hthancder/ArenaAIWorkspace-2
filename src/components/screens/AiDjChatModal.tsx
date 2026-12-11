import { MusicSchedulePanel } from './MusicSchedulePanel';
import { MusicScheduleHistory } from './MusicScheduleHistory';
import { scheduleHistoryRequest, type ScheduleHistoryQuery } from '../../services/ai-dj/scheduleHistory';
import { musicScheduleRequest } from '../../services/ai-dj/musicSchedule';
import { chatPlayerAction, type ChatPlayerAction } from '../../services/ai-dj/chatPlayerAction';
import { canCountUpcoming, upcomingTiming, queueTimingReply } from '../../services/playback/queueTiming';
import { PlayerPaneBus } from '../../services/ui/playerPaneBus';
import { chatMemoryAction } from '../../services/ai-dj/chatMemoryAction';
import * as Clipboard from 'expo-clipboard';
import { AiDjMessageOptions } from './AiDjMessageOptions';
import { canReuseChatText, localChatHits, type ChatSearchHit } from '../../services/ai-dj/chatMessageActions';
import { storedChatStillMatches, verifiedSearchRows } from '../../services/ai-dj/chatLocalRead';
import {HISTORY_CAP} from '../../constants/limits';
import {readStoredReplaySource,replaySourceAtCommit} from '../../services/library/replaySource';
import { ListeningDayReplay } from '../library/ListeningDayReplay';
import { AiDjConversationMode } from './AiDjConversationMode';
import type { ConversationMode } from '../../services/ai-dj/conversationMode';
import {describeChatDisclosure,type ChatDisclosure} from '../../services/ai-dj/contextDisclosure';
import {aiDjSetupDoor,type AiSettingsDoor} from '../../services/ai-dj/readiness';
import { chatStreamPresentation } from '../../services/ai-dj/chatStreamPresentation';
import { aiDjPickedItemCurrent,type AiDjPickedItem } from '../../services/ai-dj/itemPicker';
// Talking to the DJ.
//
// The composer (`AiDjComposerModal`) is a form: type a request, review an intent, preview a mix.
// This is the other half — a conversation. You say something, the DJ decides what to look up,
// you watch it work ("đang tìm trong catalogue…"), it answers, and when it thinks it found
// something it puts the tracks on the table for you to accept.
//
// What this screen deliberately does not do: start playback on its own. The DJ can propose a
// queue; pressing ▶ is yours. That line is the difference between an assistant and something
// that hijacks the speakers.

import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AccessibilityInfo, Animated, AppState, Easing, Image, KeyboardAvoidingView, Platform,
  ScrollView, Text, TextInput, View,
} from 'react-native';
import { AiDjTimedMix } from './AiDjTimedMix';
import { planAiDjTimedMix, aiDjMixTiming } from '../../services/ai-dj/timedMix';
import { AiDjMarkdown } from './AiDjMarkdown';
import { useHolySic } from '../../context/HolySicContext';
import type { AiErrorCode, AiStreamEvent } from '../../services/ai/contracts/types';
import {
  aiDjAgentActivity,
  prepareAiDjChatContext,
  type AiDjAgentInputV1,
  streamedReplyText,
  type AiDjAgentActivity,
  type AiDjAgentOutputV1,
  type AiDjAgentProposal,
  type AiDjAgentTurn,
} from '../../services/ai-dj/agent';
import { planAiDjRewind, type AiDjBranchMode } from '../../services/ai-dj/transcriptBranch';
import { createAiDjConfirmationGate, resolveAiDjConfirmedTracks, type AiDjConfirmAction } from '../../services/ai-dj/confirmProposal';
import { checkAiDjLibraryAccess } from '../../services/ai/appRuntime';
import { aiDjShareableHistory } from '../../services/ai-dj/sessions';
import { aiDjQueueGoal } from '../../services/ai-dj/queueGoal';
import { recallAiDjListeningDay, isAiDjDatedRecall } from '../../services/ai-dj/listeningRecall';
import { findAiDjSavedTracks } from '../../services/ai-dj/savedCollection';
import { aiDjAuthorityAtCommit } from '../../services/ai/appRuntime';
import { chatRouteMatches, chatRunAuthority } from '../../services/ai-dj/chatRunOwner';
import { createAiDjMemorySuggestionSession, type AiDjMemorySuggestion } from '../../services/ai-dj/memorySuggestion';
import { AiDjPreviewSwap } from './AiDjPreviewSwap';
import { AiDjMemorySuggestionCard } from './AiDjMemorySuggestionCard';
import { aiDjTrackIdentity } from '../../services/ai-dj/curate';
import type { QueueAppendReceipt } from '../../services/playback/queueAppendReceipt';
import { aiDjRetryMessage, aiDjTurnIsCurrent, openAiDjTurn, type AiDjTurnScope } from '../../services/ai-dj/turnScope';
import { describeAiDjFailure, isSettingsFixableFailure, retryableAiDjFailure } from '../../services/ai/runtime/errors';
import {
  createMemoryNote, describeAiDjMemoryDate,
  buildMemoryBlock,
  selectMemoryNotes,
  AI_DJ_MEMORY_BLOCK_MAX_CHARS,
  type AiDjMemoryNote,
} from '../../services/ai-dj/memoryNotes';
import { aiDjStorageCurrent, aiDjStorageVersion, onAiDjErase } from '../../services/ai-dj/erasure';
import { AiDjMemoryConflict, aiDjNotesReadable, aiDjMemoryNotesAtCommit, sameStoredAiDjMemoryNote, loadAiDjMemoryNotes, mutateAiDjMemoryNote, type AiDjNoteMutation } from '../../services/ai-dj/memoryStore';
import { AI_DJ_MEMORY_MAX_NOTE_LENGTH, AI_DJ_MEMORY_MAX_NOTES } from '../../services/ai-dj/memoryNotes';
import {
  AI_DJ_SESSION_MAX_AGE_DAYS,
  takeSessionPruneReport,
  AI_DJ_SESSION_MAX_COUNT, AI_DJ_SESSION_MAX_TURNS, aiDjLocalMessageCap, aiDjThreadHasRoom,
  deriveSessionTitle, normalizeSession,
  createSession,
  listSessions,
  renameSession,
  type AiDjSession,
} from '../../services/ai-dj/sessions';
import { loadAiDjSessions, mutateAiDjSession, assertAiDjSessionCurrent, sameAiDjSession, onOtherAiDjSessionWrite, aiDjSessionWritesSupported } from '../../services/ai-dj/sessionStore';
import {
  DEFAULT_CONTEXT_BUDGET,
  describeContextPlan,

} from '../../services/ai-dj/contextPlan';
import { AI_DJ_POLICY_VERSION, aiSettingsRepository, loadAiPlatformSettings, runAiDjAgentTurn } from '../../services/ai/appRuntime';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import { AI_DJ_AGENT_FEATURE_ID } from '../../services/ai-dj/agent';
import { AI_DJ_SEARCH_FEATURE_ID } from '../../services/ai-dj/searchTool';
import {
  aiDjBlockMessage,
  aiDjConversationRequirements,
  checkAiDjReadiness,

  type AiDjReadiness,
} from '../../services/ai-dj/readiness';
import type { Track } from '../../types/music';
import { enabledAiDjCatalogSources } from '../../services/ai-dj/catalogSearch';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';

interface ChatEntry {
  readonly queueReceipt?: QueueAppendReceipt;
  readonly delivery?: 'unconfirmed';
  readonly interrupted?: true;
  readonly interruptedRecipient?: string;
  readonly messageOnly?:true;
  readonly scopeVersion?: 1;
  readonly privateScopes?: AiDjAgentTurn['privateScopes'];
  readonly privateRecipient?: string;
  readonly trace?: readonly string[];
  readonly dayEvidence?: {authority:string;date:string; playCount:number; countExact:boolean; sample:readonly string[]};
  readonly suggestion?: AiDjMemorySuggestion;
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly proposal?: AiDjAgentProposal;
  readonly pickerCandidates?: readonly Track[];
  readonly pickerRecipient?: string;
}

let seq = 0;
const nextId = () => `chat-${++seq}`;
type TurnSource = 'history'|'notes'|'player'|'library'|'listening';

export const AiDjChatModal: React.FC<{
  pickedItem?: AiDjPickedItem;
  clearPickedItem:()=>void;
  visible: boolean;
  onBusyChange?:(busy:boolean)=>void;
  onClose: () => void;
  /** Opens AI & Privacy, on the page that can actually fix the problem. */
  onOpenSettings: (door?:AiSettingsDoor) => void;
  /** Opens the composer — the other half of the same feature, one tap away. */
  onOpenComposer: () => void;
}> = ({ pickedItem,clearPickedItem,visible, onBusyChange, onClose, onOpenSettings, onOpenComposer }) => {
  const {
    prefs, currentTrack, queue, queueIndex, shuffle, repeatMode, likedTracks, playlists, history: listeningEvents, playTrack,
    queuePlaybackToken, appendReviewedQueue, readQueueAppendReceipt, setIsPlayerOpen,
    searchAiDjCatalog, isBlocked, saveAiDjPlaylistChecked, isOnline, downloads,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const clearPickedRef=useRef(clearPickedItem);clearPickedRef.current=clearPickedItem;
  const [pickedGrant,setPickedGrant]=useState<{item:AiDjPickedItem;recipient:string}|null>(null);
  useEffect(()=>{let live=true;setPickedGrant(null);
    if(pickedItem)void customProviderConfigRepository.load().then(config=>{
      if(live && config?.baseUrl)setPickedGrant({item:pickedItem,recipient:config.baseUrl});
    }).catch(()=>{});
    return ()=>{live=false;};
  },[pickedItem]);
  const sources = useMemo(() => enabledAiDjCatalogSources(prefs.enabledModules, Platform.OS), [prefs.enabledModules]);

  const [entries, setEntries] = useState<ChatEntry[]>([]);
  /** Every conversation, newest first; the one on screen is `sessionId`. */
  const [sessions, setSessions] = useState<readonly AiDjSession[]>([]);
  const [sessionId, setSessionId] = useState<string>(() => createSession().id);
  const suggestionSession = useMemo(() => createAiDjMemorySuggestionSession(), [sessionId]);
  const latestMusic = useRef({ likedTracks, playlists, listeningEvents, isBlocked, queue, queueIndex, currentTrack, isOnline, downloads, shuffle, repeatMode });
  latestMusic.current = { likedTracks, playlists, listeningEvents, isBlocked, queue, queueIndex, currentTrack, isOnline, downloads, shuffle, repeatMode };
  // Read by `persist` instead of closing over `sessionId`: a conversation deleted and then written
  // to again must stay deleted, and a stale closure is how it came back.
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const [historyQuery, setHistoryQuery] = useState('');
  const [panel,setPanel]=useState<'history'|'memory'|'schedules'|'schedule-history'|null>(null);
  const [scheduleRequest,setScheduleRequest]=useState('');
  const [scheduleHistory,setScheduleHistory]=useState<ScheduleHistoryQuery>({range:'week'});
  const historyOpen=panel==='history',memoryOpen=panel==='memory';
  const [notes, setNotes] = useState<readonly AiDjMemoryNote[]>([]);
  const noteWriteBusy = useRef(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [editingNote, setEditingNote] = useState<AiDjMemoryNote | null>(null);
  const editingNoteId = editingNote?.id;
  const [noteConflict, setNoteConflict] = useState<{latest:AiDjMemoryNote|undefined; cleared?:boolean} | null>(null);
  const newDraftBase = useRef<readonly AiDjMemoryNote[] | undefined>(undefined);
  const [noteSaving, setNoteSaving] = useState(false);
  const noteRefresh = useRef(0);
  const listedSessions = useMemo(() => listSessions(sessions), [sessions]);
  const [checkedSearch,setCheckedSearch]=useState<{query:string; rows:typeof listedSessions; hits:ChatSearchHit[];failed?:boolean}>();
  const [searchRefresh,setSearchRefresh]=useState(0);
  const [historyNotice,setHistoryNotice]=useState('');
  useEffect(()=>{
    if(!historyOpen||!visible||!historyQuery.trim()){setCheckedSearch(undefined);return;}
    let live=true;
    // Don't repeatedly parse the full local transcript while a word is being typed.
    const timer=setTimeout(()=>{
      void verifiedSearchRows(listedSessions).then(rows=>{if(live)setCheckedSearch({query:historyQuery,rows:listedSessions,hits:localChatHits(rows,historyQuery)});})
        .catch(()=>{if(live)setCheckedSearch({query:historyQuery,rows:listedSessions,hits:[],failed:true});});
    },100);
    return ()=>{live=false;clearTimeout(timer);};
  },[historyQuery,listedSessions,historyOpen,visible,searchRefresh]);
  const verifiedSearch=checkedSearch?.query===historyQuery&&checkedSearch?.rows===listedSessions?checkedSearch:undefined;
  const matchingSessions=historyQuery.trim()?verifiedSearch?.hits??[]:localChatHits(listedSessions,'');
  const searchState=useRef({query:historyQuery,shown:visible&&historyOpen});
  searchState.current={query:historyQuery,shown:visible&&historyOpen};
  const [anchor,setAnchor]=useState<string>();
  const [anchorPass,setAnchorPass]=useState(0);
  const anchoredRow=useRef<View>(null);
  const pendingAnchor=useRef<string|undefined>(undefined);
  const menuFocus=useRef<(()=>void)|undefined>(undefined);
  // The rename box is its own field: sharing a draft with the note box meant a half-written note
  // became a conversation title, or vanished.
  const [renameDraft, setRenameDraft] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const initialized=useRef(false);
  const [noteLine, setNoteLine] = useState('');
  /** This local plan is not proof of delivery; do not persist it with the conversation. */
  const [lastContext, setLastContext] = useState<ChatDisclosure|null>(null);
  /** Memory leaves the device only when the person turns this on, and it is theirs to turn off. */
  const [shareMemory, setShareMemory] = useState(false);
  const [renameFor, setRenameFor] = useState<string | null>(null);
  /** Two steps for the one destructive action here: these are words a person typed. */
  const [deleteFor, setDeleteFor] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [messageOnly,setMessageOnly]=useState(false);
  const [omittedSources,setOmittedSources]=useState<ReadonlySet<TurnSource>>(new Set());
  const [contextOpen,setContextOpen]=useState(false);
  const contextButton=useRef<View>(null);
  const closeContext=()=>{setContextOpen(false);requestAnimationFrame(()=>contextButton.current?.focus());};
  useEffect(()=>{if(!visible||panel||pickedItem)setContextOpen(false);},[visible,panel,pickedItem]);
  const [branchMenu, setBranchMenu] = useState<string | null>(null);
  const menuId=useRef(branchMenu);menuId.current=branchMenu;
  const closeOptions=(restore=true)=>{
    const back=menuFocus.current,owner=sessionIdRef.current;
    menuId.current=null;setBranchMenu(null);menuFocus.current=undefined;
    if(restore)requestAnimationFrame(()=>{if(branchVisible.current&&sessionIdRef.current===owner)back?.();});
  };
  useEffect(()=>{if(!visible||panel){menuId.current=null;setBranchMenu(null);menuFocus.current=undefined;}},[visible,panel]);
  const [branchBusy, setBranchBusy] = useState(false);
  const branchTicket = useRef<object | null>(null);
  const [editPending, setEditPending] = useState(false);
  // Ephemeral, originating sheet only. Never persisted, never inferred on hydration.
  type Resume = {session:AiDjSession; anchor:string; text:string};
  const [resumeTicket,setResumeTicket]=useState<Resume|null>(null);
  const consumedResume=useRef<Resume|null>(null);
  const transcriptRevision = useRef(0);
  const branchInput = useRef<TextInput>(null);
  const branchVisible = useRef(visible); branchVisible.current = visible;
  const [busy, setBusy] = useState(false);
  useEffect(()=>{onBusyChange?.(busy);},[busy,onBusyChange]);
  const [activity, setActivity] = useState<AiDjAgentActivity | null>(null);
  /** Raw provider deltas: the JSON envelope, not the sentence. */
  const stream=useMemo(()=>chatStreamPresentation(),[]);
  useEffect(()=>{stream.show(visible&&!panel);return ()=>stream.show(false);},[stream,visible,panel]);
  useEffect(()=>()=>stream.clear(),[stream]);
  const [error, setError] = useState('');
  /** When the last error is fixed in settings, the error line offers a button to go there. */
  const [errorFix, setErrorFix] = useState(false);
  const failureDoor=useRef<AiSettingsDoor>('privacy');
  /** One line about the last finished turn: how many lookups it took. */
  const [turnNote, setTurnNote] = useState('');
  /**
   * The message being answered *and* the conversation it was asked in.
   *
   * `retryable` used to be a string, and "Retry" pushed that text back into the box of whatever
   * conversation happened to be open — so a failed question from last night could be re-sent into
   * today's conversation, carrying today's history, without the person noticing either change.
   */
  const retryable = useRef<{message:string;sessionId:string;authority:string;revision:string;messageOnly?:true} | null>(null);
  /**
   * Which conversation, and which attempt, the running turn belongs to.
   *
   * Deleting the conversation, starting a new one, opening another one or pressing Stop mid-turn
   * used to let the late answer append itself anyway — into a conversation the person had just
   * cleared. The rule itself lives in `aiDjTurnScope.ts` so it is testable without a screen.
   */
  const turnScope = useRef<AiDjTurnScope | null>(null);
  const turnToken = useRef(0);
  const [readiness, setReadiness] = useState<AiDjReadiness | null>(null);

  const controller = useRef<AbortController | null>(null);
  const checkActiveAuthority=useRef<null|(()=>Promise<void>)>(null);
  const scroll = useRef<ScrollView>(null),historyScroll=useRef<ScrollView>(null);

  const sessionWritable=aiDjSessionWritesSupported();
  const notesVersion = aiDjStorageVersion('notes');
  const sessionsVersion = aiDjStorageVersion('sessions');
  // Opening the panel is a fresh local read. No model request, and no replacing an edit's base.
  useEffect(() => {
    if (!memoryOpen || !visible) return;
    const ticket = ++noteRefresh.current;
    void loadAiDjMemoryNotes().then(live => { if (ticket === noteRefresh.current) setNotes(live); });
    return () => { ++noteRefresh.current; };
  }, [visible, memoryOpen]);
  const saveNotes = async (change: AiDjNoteMutation): Promise<boolean> => {
    if (noteWriteBusy.current) return false;
    ++noteRefresh.current; noteWriteBusy.current = true; setNoteSaving(true);
    try {
      const saved = await mutateAiDjMemoryNote(change, notesVersion);
      if (!aiDjStorageCurrent('notes', notesVersion)) return false;
      setNotes(saved); setNoteConflict(null); return true;
    } catch (error) {
      if (error instanceof AiDjMemoryConflict) {
        setNotes(error.notes);
        if (error.reason === 'changed' && change.kind === 'add' && noteDraft.trim()) setNoteConflict({latest:undefined,cleared:true});
        if (error.reason === 'changed' && change.kind === 'edit') {
          const latest = error.notes.find(n => n.id === change.base.id);
          if (!latest && noteDraft === change.base.text) { setEditingNote(null); setNoteDraft(''); }
          else setNoteConflict({latest});
        }
        setNoteLine(error.reason === 'duplicate' ? (vi ? 'Ghi chú này đã có.' : 'That note already exists.')
          : error.reason === 'full' ? (vi ? 'Đã đủ 20 ghi chú. Hãy xoá bớt một ghi chú trước.' : 'Your 20 notes are full. Delete one first.')
          : error.reason === 'invalid' ? (vi ? 'Nội dung ghi chú không hợp lệ.' : 'This note is not valid.')
          : (vi ? 'Ghi chú đã thay đổi ở nơi khác. Chưa áp dụng thao tác của bạn.' : 'Notes changed elsewhere. Your change was not applied.'));
      } else setNoteLine(vi ? 'Không đọc hoặc lưu được ghi chú trên máy. Chưa xác nhận thay đổi; hãy thử lại.' : 'Could not read or save the note. No change was confirmed; try again.');
      return false;
    } finally { noteWriteBusy.current = false; setNoteSaving(false); }
  };

  // The revision paired with the visible transcript. Never advance this from a cached full list.
  const activeBase = useRef<AiDjSession|undefined>(undefined);
  const modeWriting=useRef(false);
  const reconcileRef=useRef<()=>Promise<void>>(async()=>{});
  const persist = useCallback(async(next:ChatEntry[], base:AiDjSession|undefined, id:string)=>{
    if(next.length>aiDjLocalMessageCap(base))throw new Error('Thread at capacity');
    const normalized=normalizeSession({...(base??{...createSession(),id}),turns:next,
      title:base&&!base.turns.length&&[deriveSessionTitle([],true),deriveSessionTitle([],false)].includes(base.title) ? deriveSessionTitle(next,vi) : base?.title || deriveSessionTitle(next,vi),updatedAt:Date.now()})!;
    const saved=await mutateAiDjSession(id,base,normalized,sessionsVersion);
    const row=saved.find(x=>x.id===id)!;
    if(sessionIdRef.current===id) activeBase.current=row;
    setSessions(saved); return row;
  },[vi,sessionsVersion]);

  const following=useRef(true),previousOffset=useRef(0),frame=useRef<number|undefined>(undefined);
  const [away,setAway]=useState(false);
  const follow=(yes:boolean)=>{if(following.current!==yes){following.current=yes;setAway(!yes);}};
  const scrollToEnd = useCallback(() => {
    if(!following.current||!branchVisible.current||frame.current!==undefined)return;
    frame.current=requestAnimationFrame(()=>{frame.current=undefined;if(following.current&&branchVisible.current)scroll.current?.scrollToEnd({animated:false});});
  }, []);
  useEffect(()=>()=>{if(frame.current!==undefined)cancelAnimationFrame(frame.current);},[]);
  const latest=()=>{setAnchor(undefined);pendingAnchor.current=undefined;follow(true);scrollToEnd();};

  /**
   * Close the running turn for good.
   *
   * Called whenever the transcript it writes into stops existing: another conversation is opened, a
   * the active transcript is deleted or replaced; hiding its sheet is not cancellation. Aborting is only half of it — the
   * handler still runs its `finally`, and the scope is what stops it from touching this screen.
   */
  const abandonTurn = useCallback(() => {
    setResumeTicket(null);setContextOpen(false);setMessageOnly(false);setOmittedSources(new Set());checkActiveAuthority.current=null;
    turnScope.current = null;
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setActivity(null);
    stream.clear();
    setTurnNote('');
    setNoteLine('');
    setLastContext(null);
  }, []);

  const openSession = useCallback((session: AiDjSession, matchedIndex?:number) => {
    if (branchTicket.current) return;
    const same = session.id===sessionIdRef.current && sameAiDjSession(activeBase.current,session);
    if(turnScope.current&&!same){
      setHistoryNotice(vi?'DJ đang làm việc trong hội thoại hiện tại. Bấm Dừng trước khi chuyển cuộc.':'The DJ is working in the current chat. Stop it before switching.');
      return;
    }
    const rows:ChatEntry[]=same?entries:session.turns.map((turn) => ({...turn,id:nextId()}));
    if(!same){
      clearPickedRef.current();abandonTurn();branchTicket.current=null;setBranchBusy(false);
      activeBase.current=session;sessionIdRef.current=session.id;setSessionId(session.id);
      setDraft('');setEditPending(false);setEntries(rows);
    }
    setBranchMenu(null);
    if(matchedIndex!==undefined&&rows[matchedIndex]){
      const id=rows[matchedIndex].id;
      pendingAnchor.current=id;setAnchor(id);setAnchorPass(n=>n+1);follow(false);
    } else latest();
    setPanel(null);
    setError('');
    if(!same)retryable.current = null;
  }, [abandonTurn, entries, scrollToEnd, vi]);

  const openHit=async(hit:ChatSearchHit)=>{
    if(!historyQuery.trim()){openSession(hit.session);return;}
    const query=historyQuery;
    const unchanged=await storedChatStillMatches(hit.session);
    if(!searchState.current.shown||searchState.current.query!==query)return;
    if(!unchanged){
      setHistoryNotice(vi?'Kết quả đã thay đổi. Hãy tìm lại.':'The result changed. Search again.');
      setCheckedSearch(undefined);setSearchRefresh(n=>n+1);return;
    }
    openSession(hit.session,hit.turn?.index);
  };

  const newSession = useCallback(() => {
    if (branchTicket.current) return;
    if(turnScope.current){setError(vi?'DJ đang làm việc trong hội thoại này. Bấm Dừng trước khi chuyển cuộc.':'The DJ is working in this conversation. Stop it before switching conversations.');return;}
    clearPickedRef.current();abandonTurn(); branchTicket.current = null; setBranchBusy(false); setBranchMenu(null); setDraft(''); setEditPending(false);
    follow(true);const session = createSession();
    activeBase.current=undefined; sessionIdRef.current = session.id; setSessionId(session.id);
    setEntries([]);
    setPanel(null);
    setError('');
    retryable.current = null;
  }, [vi,abandonTurn]);

  const rewindAt = async (anchorId: string, mode: AiDjBranchMode) => {
    if (!visible || !hydrated || branchTicket.current || !entries.some(e => e.id === anchorId && e.role === 'user')) return;
    const owner = sessionId, observed=activeBase.current, epoch = aiDjStorageVersion('sessions'), ticket = {};
    branchTicket.current = ticket; setBranchBusy(true); setBranchMenu(null); setPanel(null); setRenameFor(null); setDeleteFor(null);
    // Stop and invalidate before the first await: a late model response cannot append to either copy.
    clearPickedRef.current();abandonTurn(); retryable.current = null; setError(''); setErrorFix(false);
    const current = () => branchTicket.current === ticket && branchVisible.current &&
      sessionIdRef.current === owner && aiDjStorageCurrent('sessions', epoch);
    try {
      const stored = await loadAiDjSessions();
      if (!current()) return;
      const result = planAiDjRewind({ stored, originalId:owner, entries, anchorId, vi });
      if (!result.ok || !sameAiDjSession(observed,stored.find(x=>x.id===owner))) { setError(vi ? 'Hội thoại đã thay đổi. Hãy mở lại trước khi quay lại.' : 'This conversation changed. Reopen it before rewinding.'); return; }
      const merged=await mutateAiDjSession(owner,observed,result.session,epoch,true);
      if (!current()) return;
      transcriptRevision.current++;
      branchTicket.current = null; setBranchBusy(false); activeBase.current=merged.find(x=>x.id===owner); setSessions(merged);
      const prefix=entries.slice(0,entries.findIndex(e=>e.id===anchorId));
      const retained=[...prefix].reverse().find(e=>e.role==='user');
      if(mode==='rewind' && retained && activeBase.current)
        setResumeTicket({session:activeBase.current,anchor:retained.id,text:retained.text});
      setEntries(prefix); setDraft(''); setEditPending(false);
      if (mode === 'edit') { const old=entries.find(e=>e.id===anchorId);setMessageOnly(!!old?.messageOnly);setDraft(old?.text || ''); setEditPending(true); }
      setNoteLine(mode === 'edit'
        ? (vi ? 'Đã xoá phần sau. Sửa bản nháp rồi bấm Gửi bản sửa.' : 'Later messages were removed. Edit your draft, then tap Send edit.')
        : (retained ? (vi?'Đã quay lại. DJ sẽ tiếp tục từ yêu cầu gần nhất còn lại.':'Rewound. The DJ will continue from your last remaining request.') : (vi?'Đã xoá phần này. Bạn có thể gửi yêu cầu mới.':'Rewound. Ready for a new request.')));
      if (mode === 'edit') requestAnimationFrame(() => branchInput.current?.focus());
    } catch {
      if (current()) setError(vi ? 'Không lưu được thay đổi; hội thoại chưa bị cắt.' : 'Could not save the change; the transcript was not shortened.');
    } finally {
      if (branchTicket.current === ticket) { branchTicket.current = null; setBranchBusy(false); }
    }
  };

  useEffect(() => onAiDjErase((part) => {
    clearPickedRef.current();abandonTurn(); branchTicket.current = null; setBranchBusy(false); setBranchMenu(null); retryable.current = null; setError(''); setDraft('');
    if (part === 'notes') { setEntries(items => items.map(e => e.suggestion ? {...e,suggestion:undefined} : e)); setNotes([]); setEditingNote(null); setNoteConflict(null); setNoteDraft(''); }
    else {
      const id = createSession().id;
      activeBase.current=undefined; sessionIdRef.current = id; setSessionId(id); setEntries([]); setSessions([]);
      setRenameFor(null); setDeleteFor(null); setHistoryQuery('');
    }
  }), [abandonTurn]);

  reconcileRef.current=async()=>{
    const id=sessionIdRef.current;const all=await loadAiDjSessions();
    if(sessionIdRef.current!==id) return;
    const fresh=all.find(x=>x.id===id);setSessions(all);
    if(sameAiDjSession(activeBase.current,fresh)) return;
    // Drop old stream, cards, retry text and draft, even if a request is still in flight.
    branchTicket.current=null;transcriptRevision.current++;abandonTurn();
    if(fresh) openSession(fresh);else newSession();
    setError(vi?'Hội thoại đã thay đổi ở nơi khác. Đã tải lại nội dung mới nhất.':'This conversation changed elsewhere. The latest version is now open.');
  };
  useEffect(()=>onOtherAiDjSessionWrite(()=>{if(initialized.current)void reconcileRef.current().catch(()=>{abandonTurn();initialized.current=false;setHydrated(false);});}),[abandonTurn]);

  // Conversations, memory and the context budget load once, when the sheet opens.
  useEffect(() => {
    if (!visible) return;
    // Keep already-owned stream, review cards and run-local IDs. Disk comparison alone
    // may invalidate them; a reopen must not convert live cards into text or replay work.
    if(initialized.current){const nv=aiDjStorageVersion('notes');let live=true;
      void loadAiDjMemoryNotes().then(value=>{if(live&&aiDjStorageCurrent('notes',nv))setNotes(value);}).catch(()=>{});
      void reconcileRef.current().catch(()=>{abandonTurn();initialized.current=false;setHydrated(false);});
      return ()=>{live=false;};}
    let live = true;
    const sessionsAtOpen = aiDjStorageVersion('sessions'), notesAtOpen = aiDjStorageVersion('notes');
    void (async () => {
      const [stored, savedNotes] = await Promise.all([
        loadAiDjSessions(),
        loadAiDjMemoryNotes(),
      ]);
      if (!live) return;
      if (aiDjStorageCurrent('notes', notesAtOpen)) setNotes(savedNotes);
      if (!aiDjStorageCurrent('sessions', sessionsAtOpen)) { setHydrated(true); return; }
      const listed = listSessions(stored);
      setSessions(listed);
      // Old conversations are removed on read. Saying how many keeps that from looking like the app
      // lost something, and it is stated once rather than kept as a flag that nags on every open.
      const pruned = takeSessionPruneReport();
      if (pruned > 0) {
        setNoteLine(vi
          ? `Đã bỏ ${pruned} cuộc trò chuyện cũ hơn ${AI_DJ_SESSION_MAX_AGE_DAYS} ngày.`
          : `${pruned} conversation${pruned === 1 ? '' : 's'} older than ${AI_DJ_SESSION_MAX_AGE_DAYS} days were removed.`);
      }
      // Reopen the conversation you were last in; a first visit starts fresh.
      const latest = listed.find((entry) => entry.id === sessionIdRef.current) ?? listed[0];
      if (latest) {
        activeBase.current=latest; sessionIdRef.current=latest.id; setSessionId(latest.id); if(!pickedItem)setDraft(''); setEditPending(false);
        setEntries(latest.turns.map((turn) => ({...turn,id:nextId()})));
      } else {
        activeBase.current=undefined; const fresh=createSession().id; sessionIdRef.current=fresh; setSessionId(fresh);
        setEntries([]);
      }
      initialized.current=true;setHydrated(true);
    })().catch(()=>{
      if(live){setHydrated(false);setError(vi?'Không truy cập được kho hội thoại an toàn. Hãy dùng trình duyệt hỗ trợ khoá giữa các tab.':'Secure conversation storage is unavailable. Use a browser that supports cross-tab locks.');}
    });
    return () => { live = false; };
    // `entries.length` is read, not depended on: this runs when the sheet opens, on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /**
   * Ask the same question the composer asks, through the same function. The chat used to skip this
   * entirely and discovered the problem only after a failed round trip.
   */
  /**
   * Ask the same question the composer asks, and be able to ask it again.
   *
   * The first version ran once, when the sheet opened. Consent is granted on a screen that opens
   * *over* this one, so coming back found the stale answer: the block said "consent needed" and the
   * input stayed shut on a setup that was already complete. Asking again is cheap — two local reads.
   */
  const readinessRevision = useRef(0);
  // The day is an in-memory route, not a provider tool or an executable saved chat turn.
  const [evidenceAuthority,setEvidenceAuthority]=useState<string>(),[evidenceRecipient,setEvidenceRecipient]=useState<string>(),[replayId,setReplayId]=useState<string>();
  const evidenceEpoch=useRef(0),evidenceTickets=useRef(0);
  const evidenceView=useRef({entries,visible,panel,sessionId});evidenceView.current={entries,visible,panel,sessionId};
  const closeReplay=useCallback(()=>{evidenceTickets.current++;setReplayId(undefined);},[]);
  useEffect(()=>{closeReplay();},[visible,sessionId,panel,closeReplay]);
  const evidenceCurrent=(e:NonNullable<ChatEntry['dayEvidence']>)=>{
    const live=latestMusic.current;
    const r=recallAiDjListeningDay('What did I listen to on '+e.date+'?',live.listeningEvents,live.isBlocked);
    return r.dateLabel===e.date&&r.playCount===e.playCount&&r.countExact===e.countExact&&
      JSON.stringify(r.tracks.slice(0,3).map(t=>t.title+' · '+(t.artists?.[0]||t.artist||'')))===JSON.stringify(e.sample);
  };
  async function guardReplay(id:string,expected:NonNullable<ChatEntry['dayEvidence']>,owner:string,epoch:number,ticket:number){
    const valid=()=>{const v=evidenceView.current;return evidenceTickets.current===ticket&&epoch===evidenceEpoch.current&&v.visible&&!v.panel&&
      v.sessionId===owner&&!branchTicket.current&&v.entries.some(e=>e.id===id&&e.dayEvidence===expected);};
    if(!valid())throw Error('Closed day');
    const base=activeBase.current;
    try{
      // A conversation lock may be held for a while. Check the grant *after* it releases,
      // not before: a paused tab can miss a settings event even while the user is confirming.
      await assertAiDjSessionCurrent(owner,base);
      if(!valid()||!sameAiDjSession(base,activeBase.current))throw Error('Changed chat');
      const [settings,config]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
      if(!valid()||expected.authority!==chatRunAuthority(settings,config)||!evidenceCurrent(expected))throw Error('Changed day or authority');
    }catch(error){
      if(valid()){closeReplay();setError(vi?'Lịch sử hoặc quyền đã đổi. Hãy kiểm tra lại.':'History or permissions changed. Check again.');setEntries(xs=>xs.map(x=>x.id===id&&x.dayEvidence?{...x,dayEvidence:{...x.dayEvidence,authority:'expired',sample:[]}}:x));}
      throw error;
    }
  }
  const openReplay=async(entry:ChatEntry)=>{
    if(!entry.dayEvidence)return;
    const ticket=++evidenceTickets.current;
    try{await guardReplay(entry.id,entry.dayEvidence,sessionId,evidenceEpoch.current,ticket);setReplayId(entry.id);}
    catch{if(ticket===evidenceTickets.current){closeReplay();setError(vi?'Lịch sử hoặc quyền đã đổi. Hãy kiểm tra lại.':'History or permissions changed. Check again.');}}
  };
  const visibleEvidence=useMemo(()=>new Set(entries.filter(e=>e.dayEvidence&&e.dayEvidence.authority===evidenceAuthority&&evidenceCurrent(e.dayEvidence)).map(e=>e.id)),[entries,evidenceAuthority,listeningEvents,isBlocked]);
  const activeReplay=entries.find(e=>e.id===replayId)?.dayEvidence;
  const replayTicket=evidenceTickets.current,replayEpoch=evidenceEpoch.current;

  const refreshReadiness = useCallback(async (): Promise<AiDjReadiness | null> => {
    const revision = ++readinessRevision.current;
    ++evidenceEpoch.current;setEvidenceAuthority(undefined);setEvidenceRecipient(undefined);closeReplay();
    try {
      const [settings, config] = await Promise.all([
        loadAiPlatformSettings(),
        customProviderConfigRepository.load(),
      ]);
      if (revision !== readinessRevision.current) return null;
      // Sharing a note is a settings decision, not a UI toggle that can drift from it.
      if(config && settings.masterEnabled&&settings.remoteDataCategories.includes('listening_history')&&settings.consents.some(r=>r.providerId===settings.providerProfileId&&r.featureId===AI_DJ_AGENT_FEATURE_ID&&r.policyVersion===AI_DJ_POLICY_VERSION&&r.categories.includes('listening_history'))){
        setEvidenceAuthority(chatRunAuthority(settings,config));setEvidenceRecipient(config.baseUrl);
      }
      const sharesMemory = settings.memory.useLocally && settings.memory.shareWithProvider;
      setShareMemory(sharesMemory);
      if (settings.memory.inferredPreferences !== 'review') setEntries(items => items.some(e => e.suggestion) ? items.map(e => e.suggestion ? {...e,suggestion:undefined} : e) : items);
      const requirements = aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID, AI_DJ_SEARCH_FEATURE_ID, { sharesMemory });
      const next = checkAiDjReadiness({ settings, config, policyVersion: AI_DJ_POLICY_VERSION, ...requirements });
      setReadiness(next);
      return next;
    } catch {
      if (revision !== readinessRevision.current) return null;
      const failed: AiDjReadiness = { ready: false, blockedBy: 'read_unavailable', action: undefined };
      setReadiness(failed);
      return failed;
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    void refreshReadiness();
    // Switching app tabs is not a foreground event. Refresh after a successful settings write too.
    const unsubscribe = aiSettingsRepository.subscribe(() => { void refreshReadiness(); });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshReadiness();
    });
    return () => { ++readinessRevision.current;++evidenceEpoch.current; unsubscribe(); subscription.remove(); };
  }, [refreshReadiness, visible]);

  // Never silently rebind a displayed item grant to a different inference endpoint.
  useEffect(()=>{
    if(!pickedItem || pickedGrant?.item!==pickedItem)return;
    let live=true;
    const check=async()=>{try{
      const [cfg,settings]=await Promise.all([customProviderConfigRepository.load(),loadAiPlatformSettings()]);
      const allowed=checkAiDjReadiness({config:cfg,settings,policyVersion:AI_DJ_POLICY_VERSION,
        ...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID,AI_DJ_SEARCH_FEATURE_ID,{sharesMemory:false})});
      if(live && (cfg?.baseUrl!==pickedGrant.recipient || !allowed.ready)){setPickedGrant(null);void refreshReadiness();}
    }catch{if(live)setPickedGrant(null);}};
    const unsub=aiSettingsRepository.subscribe(()=>void check());
    const app=AppState.addEventListener('change',state=>{if(state==='active')void check();});
    const storage=(e:StorageEvent)=>{if(!e.key || e.key.startsWith('@holysic/ai/'))void check();};
    if(Platform.OS==='web' && typeof window!=='undefined')window.addEventListener('storage',storage);
    return ()=>{live=false;unsub();app.remove();if(Platform.OS==='web' && typeof window!=='undefined')window.removeEventListener('storage',storage);};
  },[pickedItem,pickedGrant,refreshReadiness]);

  useEffect(()=>{
    if(!visible){branchTicket.current=null;setBranchBusy(false);setBranchMenu(null);}
  },[visible]);
  // The Home tab stays mounted across navigation. If its owner actually goes away (account
  // reset, app shutdown or unmount), never allow a stale completion to survive its owner.
  useEffect(()=>()=>{turnScope.current=null;controller.current?.abort();checkActiveAuthority.current=null;},[]);
  useEffect(()=>{
    const verify=()=>{const pending=checkActiveAuthority.current;if(pending)void pending().catch(()=>{});};
    const unsubscribe=aiSettingsRepository.subscribe(verify);
    const app=AppState.addEventListener('change',state=>{if(state==='active')verify();});
    const external=(e:StorageEvent)=>{
      if(!e.key||['@holysic/ai/settings_v1','@holysic/ai/custom_provider_v1','@holysic/history_v1'].includes(e.key)){
        // Even while the sheet is hidden, never resurrect evidence from a replaced source.
        ++evidenceEpoch.current;closeReplay();
        setEntries(xs=>xs.some(x=>x.dayEvidence&&x.dayEvidence.authority!=='expired')?xs.map(x=>x.dayEvidence?{...x,dayEvidence:{...x.dayEvidence,authority:'expired',sample:[]}}:x):xs);
        if(evidenceView.current.visible)void refreshReadiness();
        verify();
      }
    };
    if(Platform.OS==='web'&&typeof window!=='undefined')window.addEventListener('storage',external);
    return ()=>{unsubscribe();app.remove();if(Platform.OS==='web'&&typeof window!=='undefined')window.removeEventListener('storage',external);};
  },[]);

  // The whole conversation, not the last dozen turns: how much fits is the budget's decision
  // (`maxHistoryTurns`), and a hard-coded slice here silently overrode it and under-reported how
  // many turns were dropped. `planContext` is the only place that trims.
  const send = useCallback(async (raw?: string,resume?:Resume,confirmItem=false,retry?:{authority:string;revision:string;messageOnly?:true}) => {
    const picked=pickedItem && pickedGrant?.item===pickedItem ? {...pickedItem,recipient:pickedGrant.recipient}:undefined;
    if(pickedItem && (!confirmItem || !picked || raw!==undefined || resume))return;
    const message = (raw ?? draft).trim();
    const isolated=!picked && (resume ? !!entries.find(e=>e.id===resume.anchor)?.messageOnly : (retry ? !!retry.messageOnly : messageOnly));
    const boundary=isolated?{messageOnly:true as const}:{};
    if(retry && (activeBase.current?.revision!==retry.revision||pickedItem||draft.trim()!==message))return;
    if (modeWriting.current || !sessionWritable || !message || !hydrated || busy || turnScope.current || noteWriteBusy.current || branchTicket.current) return;
    if(!aiDjThreadHasRoom(entries.length,!!resume,aiDjLocalMessageCap(activeBase.current)) || (!activeBase.current && sessions.length>=AI_DJ_SESSION_MAX_COUNT)){
      setError(vi?'Đã hết chỗ lưu hội thoại. Mở lịch sử để quản lý hoặc bắt đầu cuộc trò chuyện khác.':'Local conversation storage is full. Open history to manage or choose another conversation.');return;
    }
    retryable.current=null;setContextOpen(false);setLastContext(null);setDraft(''); setEditPending(false);
    setError('');
    setErrorFix(false);
    // This turn owns the transcript from here until it finishes; anything that replaces the
    // transcript (delete, new conversation, open another, Stop) takes that away and the late answer
    // is dropped instead of landing in someone else's conversation.
    const turnSessionId = sessionIdRef.current;
    const scope = openAiDjTurn(turnSessionId, ++turnToken.current);
    turnScope.current = scope;
    const aborter=new AbortController();controller.current=aborter;
    aborter.signal.addEventListener('abort',()=>{if(turnScope.current===scope)stream.clear();},{once:true});
    const ownsTurn = () => aiDjTurnIsCurrent(scope, {
      sessionId: sessionIdRef.current,
      liveToken: turnToken.current,
      open: turnScope.current === scope,
    });
    stream.clear();
    setActivity({ kind: 'thinking' });
    setBusy(true);
    const turnId = nextId();
    const base=activeBase.current;
    const resumeAt=resume?entries.findIndex(e=>e.id===resume.anchor && e.role==='user' && e.text===message):-1;
    const sent=resume?entries.map((entry,index)=>index===resumeAt?{...entry,delivery:undefined}:entry)
      :[...entries,{id:turnId,role:'user' as const,text:message,...boundary}];
    const pendingSent=sent.map((entry,index)=>index===(resume ? resumeAt : sent.length-1)
      ? {...entry,delivery:'unconfirmed' as const} : entry);
    let reservation:AiDjSession;
    let checkpointed = false;
    let handoffs = 0;
    try{
      // This is a compare-and-set, not a UI cache check: even a suspended tab with no
      // storage events cannot append or send an old transcript or alter other sessions.
      const visibleTurns=normalizeSession({...createSession(),localMessageCap:base?.localMessageCap,turns:entries})!.turns;
      if(JSON.stringify(visibleTurns)!==JSON.stringify(base?.turns??[]))throw new Error('Stale visible transcript');
      if(resume){
        if(resumeAt<0||turnSessionId!==resume.session.id||!sameAiDjSession(base,resume.session)||!branchVisible.current)
          throw new Error('Expired continuation');
        await assertAiDjSessionCurrent(turnSessionId,resume.session);reservation=resume.session;
      }else reservation=await persist(sent,base,turnSessionId);
      if(!ownsTurn())return;
      setEntries(sent);
    }catch{
      if(ownsTurn()){turnScope.current=null;setBusy(false);setActivity(null);if(!resume)setDraft(message);
        await reconcileRef.current().catch(()=>undefined);
        setError(vi?'Hội thoại đã thay đổi hoặc không lưu được. Hãy kiểm tra rồi gửi lại.':'Conversation changed or storage failed. Review it before sending again.');}
      return;
    }
    const ensureCurrent=async()=>{
      if(!ownsTurn())throw {code:'cancelled'};
      try{await assertAiDjSessionCurrent(turnSessionId,reservation);}
      catch{await reconcileRef.current().catch(()=>undefined);throw {code:'cancelled'};}
      if(!ownsTurn())throw {code:'cancelled'};
    };
    const rollback=async():Promise<string|undefined>=>{
      if(!ownsTurn()||(resume && !checkpointed))return;
      try{const rolled=await persist(entries,reservation,turnSessionId);if(sessionIdRef.current===turnSessionId){setEntries(entries);return rolled.revision;}}
      catch{await reconcileRef.current().catch(()=>undefined);}
    };
    let requestAuthority:string|undefined;
    let interruptedRecipient:string|undefined;
    let changedNotes = false;
    let recallFailure:'changed'|'unavailable'|undefined;
    scrollToEnd();
    /** The turn was shown optimistically; if the gate turns out to be shut, take it back. */
    const refuse = async(reason:string,door?:AiSettingsDoor) => {
      if (!ownsTurn()) return;
      await rollback(); if(!ownsTurn())return;
      turnScope.current = null;
      controller.current = null;
      // Refusals here are always gate refusals: the fix is in AI & Privacy, which is why the error
      // line offers the way there.
      setErrorFix(!!door);failureDoor.current=door??'privacy';
      if(!resume)setDraft(message);
      setError(reason);
      setBusy(false);
      setActivity(null);
    };

    try {
      if(picked && pickedItem && !await aiDjPickedItemCurrent(pickedItem)){
        clearPickedRef.current();await refuse(vi?'Mục đã thay đổi hoặc bị chặn. Hãy chọn lại.':'The item changed or was blocked. Choose it again.');return;
      }
      const [settingsNow, configNow, currentNotes] = await Promise.all([
        loadAiPlatformSettings(), customProviderConfigRepository.load(), picked||isolated?[]:loadAiDjMemoryNotes(),
      ]);
      if (!ownsTurn()) return;
      if (aborter.signal.aborted) throw { code: 'cancelled' };
      const pinned=chatRunAuthority(settingsNow,configNow);requestAuthority=pinned;
      if(retry&&pinned!==retry.authority){await refuse(vi?'Nơi nhận hoặc quyền chia sẻ đã thay đổi. Xem lại bản nháp rồi bấm Gửi.':'The recipient or sharing settings changed. Review the draft before sending.');return;}
      const requireAuthority=async()=>{
        if(!ownsTurn()||aborter.signal.aborted)throw {code:'cancelled'};
        try{const [liveSettings,liveConfig]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
          if(!ownsTurn()||aborter.signal.aborted||pinned!==chatRunAuthority(liveSettings,liveConfig))throw Error('Changed grant');
        }catch{aborter.abort();throw {code:'cancelled'};}
      };
      checkActiveAuthority.current=requireAuthority;
      if(picked && configNow?.baseUrl!==picked.recipient){clearPickedRef.current();await refuse(vi?'Nơi nhận đã đổi. Chọn lại mục để xem nơi nhận mới.':'Recipient changed. Choose the item again to review the recipient.');return;}
      const sharesMemoryNow = !picked && !isolated && !omittedSources.has('notes') && settingsNow.memory.useLocally && settingsNow.memory.shareWithProvider;
      const language = vi ? 'vi' : 'en';
      const sharedNotes = sharesMemoryNow ? selectMemoryNotes(currentNotes, AI_DJ_MEMORY_BLOCK_MAX_CHARS, language, message) : [];
      const block = buildMemoryBlock(sharedNotes, { share: sharesMemoryNow, language });
      const playback = !isolated && !omittedSources.has('player') && settingsNow.remoteDataCategories.includes('playback_context') && settingsNow.consents.some(
        (receipt) => receipt.featureId === AI_DJ_AGENT_FEATURE_ID && receipt.providerId === settingsNow.providerProfileId &&
          receipt.policyVersion === AI_DJ_POLICY_VERSION && receipt.categories.includes('playback_context'));
      const hasGrant = (category:'library'|'listening_history') => !isolated && settingsNow.remoteDataCategories.includes(category) &&
        settingsNow.consents.some(r => r.featureId === AI_DJ_AGENT_FEATURE_ID && r.providerId === settingsNow.providerProfileId &&
          r.policyVersion === AI_DJ_POLICY_VERSION && r.categories.includes(category));
      const shareLibrary = !omittedSources.has('library') && hasGrant('library');
      const shareRecall = !omittedSources.has('listening') && hasGrant('listening_history');
      const interruptionRoute = configNow ? JSON.stringify([settingsNow.providerProfileId,configNow.baseUrl,
        configNow.modelId,configNow.apiFormat]) : undefined;
      const latestCard = isolated || omittedSources.has('history') ? undefined : [...entries].reverse().find(e=>e.proposal);
      // An isolated card must not silently fall back to some older, unrelated playlist either.
      const candidate = latestCard?.messageOnly ? undefined : latestCard?.proposal;
      const previous = candidate?.libraryTrackIds?.length && (!shareLibrary || candidate.libraryRecipient !== configNow?.baseUrl) ? undefined : candidate;
      const trace: string[] = [];
      const receipt = (status:string) => { if (trace.length < 7 && !trace.includes(status)) trace.push(status); };
      let suggestion: AiDjMemorySuggestion | undefined;
      let dayEvidence: ChatEntry['dayEvidence'];
      // Never return event IDs, paths or timestamps to the provider. This marker never leaves
      // the running turn. A removed/blocked recording or changed disclosed count invalidates it.
      let readDay:{absolute:string;stamp:string}|undefined;
      const dayStamp=(day:ReturnType<typeof recallAiDjListeningDay>)=>JSON.stringify([day.status,day.dateLabel,day.playCount,day.countExact,
        day.tracks.map(t=>[t.id,t.title,t.artists?.[0]||t.artist])]);
      const fromDevice=async(question:string)=>{
        try{
          const observed=await readStoredReplaySource();
          await requireAuthority();
          const source=replaySourceAtCommit(observed);
          if(source.history.slice(0,HISTORY_CAP).some(e=>!e||typeof e.id!=='string'||!Number.isFinite(e.playedAt)||!Number.isFinite(e.listenedSec)||
            !e.track||typeof e.track.id!=='string'||typeof e.track.title!=='string'||typeof e.track.artist!=='string'||
            (e.track.artists!=null&&(!Array.isArray(e.track.artists)||!e.track.artists.every(a=>typeof a==='string')))))throw Error('Invalid stored play');
          let uncertain=false;
          const answer=recallAiDjListeningDay(question,source.history,t=>{try{return source.blocked(t)||latestMusic.current.isBlocked(t);}catch{uncertain=true;return true;}});
          if(uncertain)throw Error('Unreadable eligibility');return answer;
        }catch{if(!aborter.signal.aborted)recallFailure='unavailable';aborter.abort();throw {code:'cancelled'};}
      };
      const checkDay=async()=>{
        if(!readDay)return;
        const now=await fromDevice(readDay.absolute);
        if(dayStamp(now)!==readDay.stamp){recallFailure='changed';aborter.abort();throw {code:'cancelled'};}
      };
      const suggest = !isolated ? suggestionSession.openTurn(message,currentNotes) : undefined;
      const full: AiDjAgentInputV1 = {
        message, ...(!picked&&reservation.responseMode?{responseMode:reservation.responseMode}:{}), ...(resume?{resumeFromRewind:true}:{}), history:picked||isolated||omittedSources.has('history')?[]:aiDjShareableHistory(entries.slice(-AI_DJ_SESSION_MAX_TURNS).filter(t=>t.role==='user'||(!t.dayEvidence&&!t.privateScopes?.includes('listening_history')&&
          (!omittedSources.has('player') || !t.privateScopes?.includes('playback_context')) &&
          (!omittedSources.has('library') || !t.privateScopes?.includes('library')))),configNow?.baseUrl,interruptionRoute), contextBudget: settingsNow.context ?? DEFAULT_CONTEXT_BUDGET,
        ...(block ? { memory: block } : {}),
        context: picked ? { appLanguage:language,sources:[],selectedItem:picked } : isolated ? {messageOnly:true,appLanguage:language,sources} : { appLanguage: language, sources, sharePlayback: playback, shareLibrary, shareRecall, shareHistoryMemory:sharesMemoryNow, allowSuggestion:settingsNow.memory.inferredPreferences === 'review', hasPreviousLibrary:!!previous?.libraryTrackIds?.length, hasPreviousProposal: !!previous },
      };
      const plan = prepareAiDjChatContext(full);
      let checkedNotes:readonly AiDjMemoryNote[]=[];
      // A turn can have both memory and listening-day evidence. Validate the web primary
      // synchronously after the final awaited day/item check as well as on the initial lease.
      const verifySharedNotesAtCommit = () => {
        if (!plan.memory) return;
        const latest = aiDjMemoryNotesAtCommit(checkedNotes);
        const end=aiDjAuthorityAtCommit(settingsNow,configNow);
        if (pinned!==chatRunAuthority(end.settings,end.config) || sharedNotes.some(note => !latest.some(live => sameStoredAiDjMemoryNote(live,note)))) {
          changedNotes = true;
          aborter.abort();
          throw {code:'cancelled'};
        }
      };
      const verifySharedNotes = async () => {
        if(!plan.memory)return;
        checkedNotes=await loadAiDjMemoryNotes();verifySharedNotesAtCommit();
      };
      const gate = {
        settings: settingsNow, config: configNow, policyVersion: AI_DJ_POLICY_VERSION,
        ...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID, AI_DJ_SEARCH_FEATURE_ID, { sharesMemory: !!plan.memory }),
      };
      const stillReady = checkAiDjReadiness(gate);
      setReadiness(stillReady);
      if(!picked&&!isolated){setShareMemory(sharesMemoryNow);setNotes(currentNotes);}
      if (!stillReady.ready) { await refuse(aiDjBlockMessage(stillReady.blockedBy ?? 'master_off', vi),aiDjSetupDoor(stillReady.blockedBy)); return; }
      if (!picked && !playback && !shareLibrary && !shareRecall && !plan.memory &&
          !previous?.libraryTrackIds?.length && !plan.history.some(turn=>turn.privateScopes?.length)) {
        interruptedRecipient = interruptionRoute && interruptionRoute.length<=500 ? interruptionRoute : undefined;
      }
      if(picked)clearPickedRef.current();
      const disclosure:ChatDisclosure={...boundary,phase:'prepared',history:plan.history.length,notes:plan.memory?sharedNotes.length:0,picked:picked?.kind};
      setLastContext(disclosure);
      setNoteLine(describeContextPlan(plan, vi) ?? '');
      const publicPickerRows=new Map<string,Track>();
      const seen = new Map<string, Track>();
      const remember = (rows: readonly Track[]) => {
        const safe = rows.filter((track) => !isBlocked(track));
        safe.forEach((track) => seen.set(track.id, track));
        return safe;
      };
      const result = await runAiDjAgentTurn(
        { message, ...(full.responseMode?{responseMode:full.responseMode}:{}), ...(resume?{resumeFromRewind:true}:{}), context: full.context, history: plan.history, contextBudget: full.contextBudget!, ...(plan.memory ? { memory: plan.memory } : {}) },
        {
          onCatalogueDisclosed(track){if(publicPickerRows.size<48)publicPickerRows.set(track.id,track);},
          async search(queries, signal) {
            const result = await searchAiDjCatalog([...queries], [...sources], signal);
            const tracks = (result?.candidates || []).map((candidate) => candidate.track);
            if (result?.cancelled || signal?.aborted) throw {code:'cancelled'};
            const incomplete = !result || result.timedOut || result.sources.some(s => ['partial','failed','timed_out','cancelled'].includes(s.status));
            const status = incomplete ? (tracks.length ? 'partial' : 'unavailable') : (tracks.length ? 'ok' : 'empty');
            receipt(status === 'unavailable' ? (vi ? 'Catalogue chưa phản hồi' : 'Catalogue unavailable') :
              status === 'empty' ? (vi ? 'Không tìm thấy bài công khai' : 'No catalogue matches') :
              status === 'partial' ? (vi ? 'Một số nguồn chưa phản hồi' : 'Some sources unavailable') : (vi ? 'Đã tra catalogue' : 'Searched catalogue'));
            return {tracks:remember(tracks),status};
          },
          async listeningDay() {
            await requireAuthority();
            const day = await fromDevice(message);
            if(day.dateLabel)readDay={absolute:day.dateLabel,stamp:dayStamp(day)};
            if (day.dateLabel && (day.status === 'ok' || day.status === 'empty' || day.status === 'partial')) {
              dayEvidence = {authority:pinned,date:day.dateLabel,playCount:day.playCount,countExact:day.countExact,
                sample:day.tracks.slice(0,3).map(t => t.title + ' · ' + (t.artists?.[0] || t.artist || ''))};
              receipt(vi ? 'Đã kiểm tra lịch sử đang lưu' : 'Checked retained listening history');
            }
            return day;
          },
          savedTracks(args) {
            const live = latestMusic.current;
            const found = findAiDjSavedTracks(args,message,live.likedTracks,live.playlists,live.isBlocked);
            receipt(vi ? 'Đã tra nhạc đã lưu' : 'Checked saved music');
            return {...found, tracks:remember(found.tracks)};
          },
          suggestMemory(quote) { if (ownsTurn() && !aborter.signal.aborted) suggestion = suggest?.(quote) ?? suggestion; },
          previousLibraryOrigins: () => previous?.libraryTrackOrigins ?? [],
          previousLibraryRecipient: () => previous?.libraryRecipient,
          upcoming: () => {
            const live = latestMusic.current;
            const start = live.currentTrack ? live.queueIndex + 1 : 0;
            return playback ? live.queue.slice(start, start + 8).filter(track => !live.isBlocked(track)) : [];
          },
          upcomingDuration: () => {
            if (!playback) return;
            const live = latestMusic.current;
            return {
              ...upcomingTiming(live.queue, live.currentTrack ? live.queueIndex : -1, track =>
                !live.isBlocked(track) && canCountUpcoming(track, live.isOnline, live.downloads)),
              variableOrder: live.shuffle || live.repeatMode !== 'OFF',
            };
          },
          previousProposal: () => {
            if (!previous) return [];
            const reviewed = resolveAiDjConfirmedTracks(previous,{...latestMusic.current,allowLibrary:shareLibrary});
            return reviewed.omitted ? [] : remember(reviewed.tracks);
          },
          async nowPlaying() {
            const current = latestMusic.current.currentTrack;
            receipt(vi ? 'Đã kiểm tra trình phát' : 'Checked current player');
            return playback && current && !latestMusic.current.isBlocked(current) ? { title: current.title, artist: current.artist } : undefined;
          },
          // The app owns resolution: the model only ever names IDs it received from a search.
          resolve(trackIds) {
            return trackIds
              .map((id) => seen.get(id))
              .filter((track): track is Track => !!track)
              .filter((track) => {
                try { return !isBlocked(track); } catch { return false; }
              });
          },
          async offer(tracks, note) {
            if (!tracks.length) return undefined;
            return { proposalId: `${Date.now()}`, tracks, ...(note ? { note } : {}) };
          },
        },
        aborter.signal,
        {
          assertCurrent:async(route)=>{
            if(route&&!chatRouteMatches(route,configNow)){aborter.abort();throw {code:'cancelled'};}
            await ensureCurrent();await requireAuthority();await verifySharedNotes();
            if(picked && pickedItem && !await aiDjPickedItemCurrent(pickedItem))throw {code:'cancelled'};
            await checkDay();verifySharedNotesAtCommit();
            if (route && !checkpointed) {
              reservation = await persist(pendingSent,reservation,turnSessionId);
              checkpointed = true;
              await ensureCurrent();await requireAuthority();await verifySharedNotes();
              if(picked && pickedItem && !await aiDjPickedItemCurrent(pickedItem))throw {code:'cancelled'};
              await checkDay();verifySharedNotesAtCommit();
            }
          },
          onStreamEvent: (event: AiStreamEvent) => {
            if (!ownsTurn() || aborter.signal.aborted) return;
            if (event.type === 'transport_handoff') { handoffs++; return; }
            if (event.type === 'tool_started' || event.type === 'tool_call_delta') stream.clear();
            const next = aiDjAgentActivity(event);
            if (!next) return;
            if (next.kind === 'writing') {
              // The deltas are the JSON envelope; show the reply sentence forming inside it.
              if (!aiDjQueueGoal(message) && !isAiDjDatedRecall(message)) stream.append(next.text);
              return;
            }
            setActivity(next);
          },
        }
      );
      if (!ownsTurn()) return;
      retryable.current = null;
      setErrorFix(false);
      const output: AiDjAgentOutputV1 = result.value;
      if (output.goalStatus === 'stalled') receipt(vi ? 'Đã dừng: chưa đủ kết quả' : 'Stopped: no verified preview');
      if (output.proposal) receipt(vi ? 'Chờ bạn duyệt' : 'Waiting for your review');
      // What this turn cost, in the only unit the person cannot otherwise see: how many lookups the
      // DJ made, and whether it ran out. Without this, "it took a long time" has no explanation.
      if ((output.toolCallCount ?? 0) > 0) {
        setTurnNote(vi
          ? `Lượt này: ${output.toolCallCount} bước tra cứu${(output.toolCallCount ?? 0) >= 4 ? ' — khá nhiều, có thể do yêu cầu còn rộng.' : ''}`
          : `This turn: ${output.toolCallCount} lookup step${output.toolCallCount === 1 ? '' : 's'}${(output.toolCallCount ?? 0) >= 4 ? ' — a lot, which usually means the request was still broad.' : ''}`);
      } else {
        setTurnNote('');
      }
      setLastContext(output.localMeasurement ? {phase:'local',history:0,notes:0} : {...disclosure,phase:'answered',scopes:output.privateScopes,searched:output.searched});
      if (output.droppedTurns) {
        setNoteLine(describeContextPlan({ trimmed: true, droppedTurns: plan.droppedTurns + output.droppedTurns }, vi) ?? '');
      }
      const answered=[...sent,{ id: nextId(), role: 'assistant' as const, ...boundary, ...(picked?{}:{scopeVersion:1 as const}), text: output.reply, trace, suggestion, dayEvidence, privateScopes:output.privateScopes, privateRecipient:output.privateScopes?.length ? configNow?.baseUrl : undefined, ...(output.proposal ? { proposal: output.proposal, pickerCandidates:[...publicPickerRows.values()],pickerRecipient:configNow?.baseUrl } : {}) }];
      await ensureCurrent();await requireAuthority();await verifySharedNotes();await checkDay();verifySharedNotesAtCommit();
      try{await persist(answered,reservation,turnSessionId);if(ownsTurn()){setEntries(answered);setMessageOnly(false);setOmittedSources(new Set());}}
      catch{await reconcileRef.current().catch(()=>undefined);if(ownsTurn())setError(vi?'Không lưu được câu trả lời.':'Could not save the reply.');}
    } catch (e) {
      const code = (e as { code?: string } | undefined)?.code;
      if (!ownsTurn()) return;
      setLastContext(d=>d?.phase==='prepared'?{...d,phase:'unconfirmed'}:d);
      const refusedFirst = handoffs===1 && ['unauthorized','rate_limited','provider_request_rejected'].includes(code ?? '');
      const uncertain = handoffs>0 && !refusedFirst;
      const keepPending = () => {
        const active = activeBase.current;
        if (!ownsTurn() || !active || !sameAiDjSession(active,reservation)) return;
        setEntries(pendingSent);
        setErrorFix(false);
        setError('');
      };
      if (aborter.signal.aborted || code === 'cancelled') {
        retryable.current=null;
        if (uncertain) { keepPending(); return; }
        if (!ownsTurn()) return;
        await rollback();if(!ownsTurn())return;
        if(!resume)setDraft(message);
        setError(changedNotes ? (vi?'Ghi chú dùng trong lượt này đã thay đổi hoặc không đọc được. Hãy xem lại rồi gửi tiếp.':'A note used in this turn changed or could not be read. Review before sending again.') :
          recallFailure==='changed'?(vi?'Lịch sử đã thay đổi. Hãy hỏi lại để dùng dữ liệu hiện tại.':'History changed. Ask again to use current records.'):
          recallFailure==='unavailable'?(vi?'Không xác minh được lịch sử trên máy. Đã dừng câu trả lời.':'Device history could not be verified. The answer was stopped.'):
          (vi ? 'Đã dừng câu trả lời.' : 'Answer stopped.'));
        return;
      }
      const checkpoint = stream.checkpoint();
      const prefix = /^\s*\{\s*"reply"\s*:/.test(checkpoint)
        ? streamedReplyText(checkpoint).slice(0,3800).replace(/[\uD800-\uDBFF]$/,'').trimEnd() : '';
      stream.clear();
      if (!ownsTurn()) return;
      if (interruptedRecipient && prefix.trim() && (code==='incomplete_response' || code==='timeout' || code==='provider_error')) {
        try {
          await ensureCurrent();
          await checkActiveAuthority.current?.();
          if (!ownsTurn() || aborter.signal.aborted) return;
          const partial: ChatEntry = {id:nextId(),role:'assistant',text:prefix,scopeVersion:1,
            interrupted:true,interruptedRecipient,...boundary};
          const answered = [...sent,partial];
          await persist(answered,reservation,turnSessionId);
          if (ownsTurn()) {
            setEntries(answered);
            setMessageOnly(false);
            setOmittedSources(new Set());
            setErrorFix(false);
            setError('');
          }
          return;
        } catch {
          if (!ownsTurn()) return;
          if (aborter.signal.aborted) {
            if (uncertain) { keepPending(); return; }
            await rollback();
            if (ownsTurn() && !resume) setDraft(message);
            return;
          }
        }
      }
      if (uncertain) { keepPending(); return; }
      setError(describeAiDjFailure(code as never, vi));
      // Only offer a button that leads somewhere useful: a timeout, a bad key or a wrong model is
      // fixed in AI & Privacy; a rate limit or a dropped network is not.
      setErrorFix(isSettingsFixableFailure(code as AiErrorCode | undefined));
      failureDoor.current=code==='disabled'||code==='consent_required'?'privacy':'connection';
      // A failed prompt is available to retry, but must not also be resent as a history turn.
      const revision=await rollback();if(!ownsTurn())return;
      if(!resume)setDraft(message);
      retryable.current=!resume&&!picked&&revision&&requestAuthority&&retryableAiDjFailure(code as AiErrorCode|undefined)?
        {message,sessionId:turnSessionId,revision,authority:requestAuthority,...boundary}:null;
    } finally {
      // If another turn (or another conversation) took over, it owns `busy`/`activity` now; clearing
      // them here would stop its spinner and blank its streaming text.
      if (ownsTurn()) {
        checkActiveAuthority.current=null;turnScope.current = null;
        controller.current = null;
        setBusy(false);
        setActivity(null);
        stream.clear();
        scrollToEnd();
      }
    }
  }, [messageOnly,omittedSources,pickedItem,pickedGrant,busy, hydrated, currentTrack, draft, entries, sessions.length, isBlocked, queue, queueIndex, persist, sources, scrollToEnd, searchAiDjCatalog, suggestionSession, vi]);

  useEffect(()=>{
    if(!resumeTicket || consumedResume.current===resumeTicket) return;
    consumedResume.current=resumeTicket;setResumeTicket(null);
    if(!visible||!branchVisible.current||sessionIdRef.current!==resumeTicket.session.id||
      !sameAiDjSession(activeBase.current,resumeTicket.session))return;
    void send(resumeTicket.text,resumeTicket);
  },[resumeTicket,visible,send]);

  const stop = () => {
    // Keep ownership so the cancelled branch can distinguish an unsent draft from a handoff.
    controller.current?.abort();
    setActivity(null);
    stream.clear();
  };

  // A per-object gate claims an explicit tap synchronously, before any asynchronous checks.
  const [confirmationGate] = useState(createAiDjConfirmationGate);
  const actionsMounted = useRef(true);
  useEffect(() => { actionsMounted.current = true; return () => { actionsMounted.current = false; }; }, []);
  const [, refreshConfirmation] = useState(0);
  const actionView = { visible, sessionId, entries, likedTracks, playlists, isBlocked, queue, shuffle, repeatMode };
  const liveActionView = useRef(actionView);
  liveActionView.current = actionView;
  const ownsPicker=(entryId:string,proposal:AiDjAgentProposal)=>actionsMounted.current && !branchTicket.current &&
    !turnScope.current && liveActionView.current.visible && liveActionView.current.sessionId===sessionIdRef.current &&
    liveActionView.current.entries.some(e=>e.id===entryId && e.proposal===proposal) &&
    !(['play','queue','save'] as const).some(m=>confirmationGate.status(proposal,m)==='busy');
  const validatePicker=async(entry:ChatEntry,p:AiDjAgentProposal,tracks:readonly Track[])=>{
    if(!ownsPicker(entry.id,p))return false;
    try{
      const [settings,config]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
      if(!entry.pickerRecipient || config?.baseUrl!==entry.pickerRecipient || !checkAiDjReadiness({settings,config,
        policyVersion:AI_DJ_POLICY_VERSION,...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID,AI_DJ_SEARCH_FEATURE_ID)}).ready)return false;
      const priv=!!(p.libraryTrackIds?.length||p.libraryTrackOrigins?.length);
      if(priv){if(!p.libraryRecipient)return false;await checkAiDjLibraryAccess(p.libraryRecipient);}
      await assertAiDjSessionCurrent(sessionId,sessions.find(s=>s.id===sessionId));
      return ownsPicker(entry.id,p) && !resolveAiDjConfirmedTracks({...p,tracks},{...liveActionView.current,allowLibrary:priv}).omitted;
    }catch{return false;}
  };
  const applyPicker=(entryId:string,old:AiDjAgentProposal,tracks:readonly Track[])=>{
    if(!ownsPicker(entryId,old))return;
    const updated={...old,tracks,note:undefined};
    const patch=(items:ChatEntry[])=>items.map(e=>e.id===entryId&&e.proposal===old?{...e,proposal:updated}:e);
    // Claim the exact rendered version immediately. Never persist executable preview edits.
    liveActionView.current={...liveActionView.current,entries:patch(liveActionView.current.entries)};
    setEntries(patch);return updated;
  };
  const prepareTimedMix=async(entry:ChatEntry,closer:AiDjAgentProposal['tracks'][number],min:number,max:number)=>{
    const original=entry.proposal;
    if(!original)return;
    const owned=()=>ownsPicker(entry.id,original);
    try{
      if(!await validatePicker(entry,original,[closer]))throw Error('unavailable_closer');
      const current=liveActionView.current;
      const pool=[...original.tracks,...(entry.pickerCandidates??[])];
      const safe=resolveAiDjConfirmedTracks({...original,tracks:pool},{...current,allowLibrary:true}).tracks;
      const plan=planAiDjTimedMix(safe,closer,min,max);
      if(!plan)throw Error('unavailable_closer');
      const ids=new Set(plan.tracks.map(t=>t.id));
      const revised={...original,tracks:plan.tracks,note:undefined,timedMix:plan.spec,
        libraryTrackIds:original.libraryTrackIds?.filter(id=>ids.has(id)),
        libraryTrackOrigins:original.libraryTrackOrigins?.filter(o=>ids.has(o.trackId))};
      if(!owned())return;
      const patch=(items:ChatEntry[])=>items.map(e=>e.id===entry.id&&e.proposal===original?{...e,proposal:revised}:e);
      liveActionView.current={...liveActionView.current,entries:patch(liveActionView.current.entries)};
      setEntries(patch);setError('');
    }catch{if(owned())setError(vi?'Không thể dùng bài kết hoặc bản xem trước này. Hãy chọn lại từ đề xuất mới.':'This closer or preview is no longer available. Choose from a fresh proposal.');}
  };
  const acceptProposal = async (proposal: AiDjAgentProposal, mode: AiDjConfirmAction) => {
    const owner = sessionId, cardBase=sessions.find(x=>x.id===sessionId);
    const expectedQueue = {queue:liveActionView.current.queue,index:queueIndex,token:queuePlaybackToken()};
    const ownsCard = () => !branchTicket.current && actionsMounted.current && liveActionView.current.visible && sessionIdRef.current === owner &&
      liveActionView.current.sessionId === owner && liveActionView.current.entries.some((entry) => entry.proposal === proposal);
    if (!ownsCard()) return;
    const complete = confirmationGate.begin(proposal, mode);
    if (!complete) return;
    refreshConfirmation((n) => n + 1);
    let applied = false;
    const report = async(text:string)=>{
      if(!ownsCard())return;const current=liveActionView.current.entries;
      const privateReceipt=proposal.libraryTrackIds?.length||proposal.libraryTrackOrigins?.length;
      const next=[...current,{id:nextId(),role:'assistant' as const,scopeVersion:1 as const,text,
        ...(current.find(e=>e.proposal===proposal)?.messageOnly?{messageOnly:true as const}:{}),
        ...(privateReceipt?{privateScopes:['library' as const],privateRecipient:proposal.libraryRecipient}:{})}];
      try{await persist(next,cardBase,owner);if(ownsCard())setEntries(next);}catch{await reconcileRef.current().catch(()=>undefined);}
      scrollToEnd();
    };
    try {
      if(proposal.timedMix){
        const entry=liveActionView.current.entries.find(e=>e.proposal===proposal);
        const [settings,config]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
        if(!entry?.pickerRecipient||entry.pickerRecipient!==config?.baseUrl||!checkAiDjReadiness({settings,config,
          policyVersion:AI_DJ_POLICY_VERSION,...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID,AI_DJ_SEARCH_FEATURE_ID)}).ready){
          if(ownsCard())setError(vi?'Quyền DJ đã đổi. Hãy tạo đề xuất mới.':'DJ permissions changed. Ask for a new preview.');return;
        }
      }
      const isPrivate = !!(proposal.libraryTrackIds?.length || proposal.libraryTrackOrigins?.length);
      if (isPrivate) {
        try {
          if (!proposal.libraryRecipient) throw new Error('missing_library_recipient');
          await checkAiDjLibraryAccess(proposal.libraryRecipient);
        } catch {
          if (ownsCard()) setError(vi ? 'Quyền đọc nhạc đã lưu đã thay đổi. Hãy tạo đề xuất mới.' : 'Access to saved music has changed. Ask for a new proposal.');
          return;
        }
      }
      if (!ownsCard()) return;
      await assertAiDjSessionCurrent(owner,cardBase); if(!ownsCard())return;
      const current = liveActionView.current;
      const { tracks: safe, omitted } = resolveAiDjConfirmedTracks(proposal, { ...current, allowLibrary: isPrivate });
      const timed=proposal.timedMix;
      if(timed&&(mode==='queue'||safe[safe.length-1]?.id!==timed.closingId||
        JSON.stringify(aiDjMixTiming(safe))!==JSON.stringify(aiDjMixTiming(proposal.tracks)))){
        setError(vi?'Thời lượng hoặc bài kết đã thay đổi. Hãy lập lại bản xem trước.':'The timing or closer changed. Prepare a fresh preview.');return;
      }
      if (!safe.length || omitted) {
        setError(vi ? 'Danh sách bài hợp lệ đã thay đổi. Hãy tạo đề xuất mới; chưa có thay đổi nào được thực hiện.' : 'The eligible tracks changed. Ask for a new proposal; nothing was changed.');
        return;
      }
      if (mode === 'save') {
        const title = (sessions.find((entry) => entry.id === owner)?.title || '').trim() || (vi ? 'Gợi ý từ DJ' : 'From the DJ');
        const saved = await saveAiDjPlaylistChecked(title.slice(0, 80), safe,
          vi ? `AI DJ · ${safe.length} bài, bạn đã duyệt` : `AI DJ · ${safe.length} tracks, reviewed by you`);
        if (!saved) {
          if (ownsCard()) setError(vi ? 'Không lưu được playlist trên thiết bị. Kiểm tra dung lượng rồi thử lại.' : 'Could not save this playlist on your device. Check available storage and try again.');
          return;
        }
        applied = true; if (!ownsCard()) return; setError('');
        // The transcript gets a count, not a private playlist name or internal IDs.
        await report(vi ? `Đã tạo playlist gồm ${safe.length} bài.` : `Created a playlist with ${safe.length} tracks.`);
      } else if (mode === 'play') {
        // Modes belong to the listener; don't turn them off or start a sequence that can't honor its pinned closer.
        const live=liveActionView.current;
        if(timed&&(live.shuffle||live.repeatMode==='ONE')){
          const modes=[live.shuffle?(vi?'phát ngẫu nhiên':'Shuffle'):'',live.repeatMode==='ONE'?(vi?'lặp một bài':'Repeat One'):''].filter(Boolean).join(vi?' và ':' and ');
          setError(vi?`Hãy tắt ${modes} để phát đúng thứ tự và đến bài kết. Bạn vẫn có thể lưu playlist.`:
            `Turn off ${modes} to play in order and reach the closer. You can still save the playlist.`);return;
        }
        const outcome = await playTrack(safe[0], safe);
        applied = outcome === 'started';
        if (!ownsCard()) return;
        if (!applied) { setError(vi ? 'Không phát được bài này. Hãy thử lại.' : 'Could not start playback. Try again.'); return; }
        setError(''); setIsPlayerOpen(true); onClose();
      } else {
        const existing = new Set(expectedQueue.queue.map(aiDjTrackIdentity));
        const append = safe.filter((track) => {
          const id = aiDjTrackIdentity(track); if (existing.has(id)) return false;
          existing.add(id); return true;
        });
        if (!append.length) {
          setError(vi ? 'Tất cả bài trong đề xuất đã có trong hàng chờ.' : 'Every track in this proposal is already queued.'); return;
        }
        const queueReceipt: QueueAppendReceipt = {id:createSession().id,count:append.length,status:'unknown'};
        const receipt: ChatEntry = {id:nextId(),role:'assistant',text:'Queue receipt',queueReceipt,messageOnly:true};
        const pending = [...liveActionView.current.entries,receipt];
        const recorded = await persist(pending,cardBase,owner);
        if (!ownsCard()) return;
        setEntries(pending);
        setError('');
        let authorized = false;
        try {
          if (isPrivate) await checkAiDjLibraryAccess(proposal.libraryRecipient!);
          const settings = await loadAiPlatformSettings();
          await assertAiDjSessionCurrent(owner,recorded);
          const eligible = resolveAiDjConfirmedTracks(proposal,{...liveActionView.current,allowLibrary:isPrivate});
          authorized = settings.masterEnabled && settings.enabledFeatureIds.includes('ai-dj') && !eligible.omitted;
        } catch { /* The operation was never handed to the queue. */ }
        if (!ownsCard()) return;
        // This operation may already affect playback once handed to the queue owner.
        // An uncertain receipt must never unlock a second write from the same button.
        applied = true;
        const status = authorized ? await appendReviewedQueue(queueReceipt.id,expectedQueue,append) : 'not_applied';
        applied = status!=='not_applied';
        if (!ownsCard() || status==='unknown') return;
        const settled = pending.map(entry=>entry===receipt?{...receipt,queueReceipt:{...queueReceipt,status}}:entry);
        try {
          await persist(settled,recorded,owner);
          if (ownsCard()) setEntries(settled);
        } catch { await reconcileRef.current().catch(()=>undefined); }
        scrollToEnd();
      }
    } catch {
      if (ownsCard()) setError(vi ? 'Không hoàn thành được thao tác. Hãy kiểm tra và thử lại.' : 'Could not complete this action. Check it and try again.');
    } finally {
      complete(applied);
      if (ownsCard()) refreshConfirmation((n) => n + 1);
    }
  };

  const inspectQueueReceipt = async (entry: ChatEntry) => {
    const receipt = entry.queueReceipt;
    if (!receipt || receipt.status!=='unknown') return;
    const status = readQueueAppendReceipt(receipt.id);
    if (status==='unknown') {
      setNoteLine(vi?'Không còn xác nhận của lần xếp này. Bạn có thể mở hàng chờ hiện tại để kiểm tra.'
        :'No confirmation is available for this action. Open the current queue to check.');
      return;
    }
    const base = activeBase.current, owner = sessionId;
    const current = liveActionView.current.entries;
    if (!base || !current.includes(entry)) return;
    const next = current.map(item=>item===entry?{...entry,queueReceipt:{...receipt,status}}:item);
    try {
      const saved = await persist(next,base,owner);
      if (sessionIdRef.current===owner && sameAiDjSession(activeBase.current,saved)) setEntries(next);
    } catch { await reconcileRef.current().catch(()=>undefined); }
  };

  /**
   * Keep one of your own messages as a memory note.
   *
   * Two dead ends used to live here: a message over 160 characters had no button at all (it simply
   * was not rendered, with nothing explaining the absence), and tapping twice on the same message
   * returned silently, which reads as a broken button. The first is now a truncated note that says
   * so, the second says the note already exists.
   */
  const rememberMessage = async (text: string) => {
    try{await assertAiDjSessionCurrent(sessionId,sessions.find(s=>s.id===sessionId));}
    catch{await reconcileRef.current().catch(()=>undefined);return;}
    const whole = text.trim();
    const clipped = whole.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH
      ? whole.slice(0, AI_DJ_MEMORY_MAX_NOTE_LENGTH).trimEnd()
      : text;
    const note = createMemoryNote(clipped);
    if (!note) {
      setNoteLine(vi ? 'Không lưu được câu này.' : 'That message cannot be kept.');
      return;
    }
    if (!(await saveNotes({kind:'add', note, baseNotes:notes}))) return;
    // Say the note was shortened, at the moment it is shortened. Quietly keeping 160 of 400
    // characters is a quiet lie about what the DJ will remember.
    setNoteLine(clipped.length < whole.length
      ? (vi
        ? `Đã lưu ${AI_DJ_MEMORY_MAX_NOTE_LENGTH} ký tự đầu — ghi chú ngắn để DJ dễ dùng.`
        : `Kept the first ${AI_DJ_MEMORY_MAX_NOTE_LENGTH} characters — short notes work better.`)
      : (vi ? 'Đã lưu vào điều DJ nhớ.' : 'Saved to what the DJ remembers.'));
  };

  const suggestions = vi
    ? ['Đang phát gì thế?', 'Nhạc nhẹ cho buổi tối', 'Tìm gì đó giống bài này nhưng ít nổi tiếng hơn']
    : ['What is playing?', 'Something mellow for the evening', 'Find me something like this but less obvious'];

  const activityLabel = ((): string | null => {
    if (!activity) return null;
    if (activity.kind === 'thinking') return vi ? 'Đang nghĩ…' : 'Thinking…';
    if (activity.kind === 'recalling_listening') return vi ? 'Đang kiểm tra ngày bạn hỏi…' : 'Checking that day in listening history…';
    if (activity.kind === 'reading_library') return vi ? 'Đang tra nhạc đã lưu…' : 'Checking saved music…';
    if (activity.kind === 'suggesting_memory') return vi ? 'Đang soạn gợi ý ghi chú…' : 'Preparing a note suggestion…';
    if (activity.kind === 'reading_queue') return vi ? 'Đang xem hàng chờ…' : 'Reading the queue…';
    if (activity.kind === 'recalling_proposal') return vi ? 'Đang xem lại đề xuất…' : 'Checking the last proposal…';
    if (activity.kind === 'reading_now_playing') return vi ? 'Đang xem bài đang phát…' : 'Checking what is playing…';
    if (activity.kind === 'searching') {
      const queries = activity.queries.join(' · ');
      return vi ? `Đang tìm: ${queries}` : `Searching: ${queries}`;
    }
    if (activity.kind === 'proposing') {
      return vi ? `Đang chuẩn bị ${activity.trackCount} bài…` : `Preparing ${activity.trackCount} tracks…`;
    }
    return null;
  })();

  const localCap=aiDjLocalMessageCap(activeBase.current);
  const threadFull=!aiDjThreadHasRoom(entries.length,false,localCap);
  const extendLocalHistory=async()=>{
    const base=activeBase.current;if(!base || base.localMessageCap || turnScope.current || branchTicket.current || !sessionWritable)return;
    try{
      const all=await mutateAiDjSession(base.id,base,{...base,localMessageCap:100},sessionsVersion);
      if(sessionIdRef.current!==base.id || !sameAiDjSession(activeBase.current,base))return;
      activeBase.current=all.find(s=>s.id===base.id);setSessions(all);
    }catch{await reconcileRef.current().catch(()=>undefined);setError(vi?'Không đổi được giới hạn lưu. Hãy kiểm tra lại.':'Could not change local storage limit. Check this conversation.');}
  };
  const applyMode=async(next:ConversationMode)=>{
    const id=sessionIdRef.current,base=activeBase.current;
    if(modeWriting.current||turnScope.current||branchTicket.current||!hydrated||!sessionWritable||pickedItem)return false;
    modeWriting.current=true;
    try{
      if((base?.responseMode??'standard')===next){await assertAiDjSessionCurrent(id,base);return true;}
      // Dropping the only customization on an untouched blank chat must not consume a hidden history slot.
      const emptyReset=next==='standard'&&base&&!base.turns.length&&!base.rewound;
      const all=await mutateAiDjSession(id,base,emptyReset?undefined:{...(base??{...createSession(),id,title:deriveSessionTitle([],vi)}),responseMode:next,updatedAt:Date.now()},sessionsVersion);
      if(id!==sessionIdRef.current||!sameAiDjSession(activeBase.current,base))return false;
      activeBase.current=all.find(s=>s.id===id);setSessions(all);return true;
    }catch{await reconcileRef.current().catch(()=>undefined);return false;}
    finally{modeWriting.current=false;}
  };
  const libraryFull=!activeBase.current && sessions.length>=AI_DJ_SESSION_MAX_COUNT;
  const copyEntry=async(entry:ChatEntry,index:number)=>{
    const owner=sessionId,base=activeBase.current,expected=base?.turns[index],epoch=aiDjStorageVersion('sessions');
    const stillHere=()=>branchVisible.current&&!searchState.current.shown&&menuId.current===entry.id&&
      sessionIdRef.current===owner&&activeBase.current===base&&aiDjStorageCurrent('sessions',epoch);
    const stale=vi?'Tin nhắn đã thay đổi; không sao chép.':'Message changed; nothing copied.';
    if(!base||!expected||expected.role!==entry.role||expected.text!==entry.text||
      !canReuseChatText(expected)||!canReuseChatText(entry)||!(await storedChatStillMatches(base))){
      if(stillHere()){closeOptions();setNoteLine(stale);}return;
    }
    if(!stillHere())return;
    try{
      // Expo's web legacy fallback can report success if execCommand returns false.
      // Prefer an acknowledged write or an honest selectable-text fallback.
      if(Platform.OS==='web'){
        if(typeof navigator==='undefined'||typeof navigator.clipboard?.writeText!=='function')throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(entry.text);
      }else if(!await Clipboard.setStringAsync(entry.text))throw new Error('Clipboard unavailable');
      if(stillHere()){closeOptions();setNoteLine(vi?'Đã sao chép văn bản.':'Text copied.');}
    }catch{if(stillHere()){closeOptions();setNoteLine(vi?'Không thể sao chép. Hãy chọn văn bản để sao chép thủ công.':'Could not copy. Select the text to copy it manually.');}}
  };
  const localActionsAllowed = !messageOnly && !pickedItem && !editPending;
  const memoryAction = localActionsAllowed ? chatMemoryAction(draft) : undefined;
  const playerAction = localActionsAllowed ? chatPlayerAction(draft) : undefined;
  const canUsePlayerAction = localActionsAllowed && hydrated && !panel && !busy && !branchBusy;
  const runPlayerAction = (action: ChatPlayerAction) => {
    if (!canUsePlayerAction) return;
    if (action.kind === 'session') {
      if (!currentTrack) {
        setNoteLine(vi ? 'Hãy mở một bài để soạn phiên nghe sau bài đó.' : 'Open a song first to build a session after it.');
        return;
      }
      if (playerAction) setDraft('');
      onClose();
      PlayerPaneBus.request({kind:'session', goal:action.goal,review:action.review});
      setIsPlayerOpen(true);
      return;
    }
    const timing = upcomingTiming(queue, currentTrack ? queueIndex : -1, track =>
      !isBlocked(track) && canCountUpcoming(track, isOnline, downloads)
    );
    if (playerAction) setDraft('');
    setLastContext({phase:'local', history:0, notes:0});
    setTurnNote('');
    setNoteLine(queueTimingReply(timing, shuffle, repeatMode, vi));
  };
  const historyAction = localActionsAllowed ? scheduleHistoryRequest(draft) : undefined;
  const scheduleAction = localActionsAllowed && musicScheduleRequest(draft);
  const composerDisabled = !!panel || busy || branchBusy || !hydrated || !draft.trim() ||
    (!memoryAction && !playerAction && !scheduleAction && !historyAction && (threadFull || libraryFull || !sessionWritable || !readiness?.ready ||
      (!!pickedItem && pickedGrant?.item !== pickedItem)));
  const localActionLabel = historyAction ? (vi?'Tra kết quả lịch':'Find schedule results') : scheduleAction ? (vi ? 'Duyệt lịch' : 'Review schedule') : playerAction
    ? playerAction.kind === 'session' ? playerAction.review ? (vi?'Mở so sánh':'Open comparison') :
      (vi ? 'Mở bản soạn' : 'Open draft') : (vi ? 'Tính trên máy' : 'Check on device')
    : memoryAction?.kind === 'draft'
    ? (vi ? 'Xem lại ghi chú' : 'Review note')
    : (vi ? 'Mở ghi chú' : 'Open notes');
  const submitComposer = () => {
    if (composerDisabled) return;
    if (historyAction) {
      setScheduleHistory(historyAction);
      setDraft('');
      setNoteLine('');
      setTurnNote('');
      setPanel('schedule-history');
      return;
    }
    if (scheduleAction) { setScheduleRequest(draft); setPanel('schedules'); return; }
    if (playerAction) { runPlayerAction(playerAction); return; }
    if (!memoryAction) { void send(undefined, undefined, !!pickedItem); return; }
    if (memoryAction.kind === 'draft') {
      if (memoryAction.text.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH) {
        setNoteLine(vi ? `Rút gọn ghi chú còn tối đa ${AI_DJ_MEMORY_MAX_NOTE_LENGTH} ký tự.`
          : `Shorten the note to ${AI_DJ_MEMORY_MAX_NOTE_LENGTH} characters.`);
        return;
      }
      if (editingNoteId || noteDraft.trim()) {
        setNoteLine(vi ? 'Bạn còn một ghi chú đang soạn. Câu vừa gõ vẫn ở ô chat.' : 'Finish the open note first. Your message is still in chat.');
        setPanel('memory');
        return;
      }
      newDraftBase.current = notes; setNoteDraft(memoryAction.text);
    }
    setDraft('');
    setNoteLine('');
    setPanel('memory');
  };
  const shortcutHint = vi ? 'Ctrl/⌘ + Enter để gửi' : 'Ctrl/⌘ + Enter to send';
  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      canGestureClose={()=>{if(contextOpen){closeContext();return false;}if(menuId.current){closeOptions();return false;}return true;}}
      title={vi ? 'Nói với DJ' : 'Talk to the DJ'}
      subtitle={busy?(vi?'DJ đang trả lời. Bạn có thể đóng và quay lại; bấm Dừng để huỷ.':'The DJ is working. You can leave and return; press Stop to cancel.'):undefined}
      closeLabel={vi ? 'Đóng' : 'Close'}
    >
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        {/* Which conversation you are in, and the two things you can do about it. */}
        <View style={styles.sessionBar}>
          <Tap
            onPress={() => {setHistoryNotice('');setPanel(v=>v==='history'?null:'history');}}
            style={styles.sessionTitleWrap}
            accessibilityRole="button"
            accessibilityState={{ expanded: historyOpen }}
            accessibilityLabel={vi ? 'Danh sách cuộc trò chuyện' : 'Conversations'}
            hitSlop={4}
          >
            <Ionicons name="chatbubbles-outline" size={13} color={UI.gold} />
            <Text numberOfLines={1} style={styles.sessionTitle}>
              {sessions.find((entry) => entry.id === sessionId)?.title || (vi ? 'Cuộc trò chuyện mới' : 'New conversation')}
            </Text>
            <Ionicons name={historyOpen ? 'chevron-up' : 'chevron-down'} size={13} color={UI.text3} />
          </Tap>
          {localActionsAllowed && <Tap onPress={() => { setScheduleRequest(''); setPanel(panel==='schedules'?null:'schedules'); }}
            accessibilityRole="button" accessibilityLabel={vi?'Lịch DJ':'DJ schedules'} accessibilityState={{expanded:panel==='schedules'||panel==='schedule-history'}}
            style={styles.memoryButton}>
            <Ionicons name="calendar-outline" size={15} color={UI.gold}/>
          </Tap>}
          <Tap onPress={() => setPanel(v=>v==='memory'?null:'memory')} style={styles.memoryButton} accessibilityRole="button" accessibilityState={{ expanded: memoryOpen }} accessibilityLabel={vi ? 'Điều DJ nhớ' : 'What the DJ remembers'}>
            <Ionicons name={memoryOpen ? 'chevron-back' : 'bookmark-outline'} size={15} color={UI.gold} />
            <Text style={styles.memoryButtonText}>{memoryOpen ? (vi ? 'Về chat' : 'Back to chat') : (vi ? 'Ghi chú' : 'Notes')}</Text>
          </Tap>
          <Tap onPress={newSession} style={styles.sessionIcon} hitSlop={8} accessibilityRole="button" accessibilityLabel={vi ? 'Cuộc trò chuyện mới' : 'New conversation'}>
            <Ionicons name="add" size={17} color={UI.text} />
          </Tap>
        </View>

        {!panel&&!pickedItem&&<AiDjConversationMode key={sessionId} vi={vi} mode={activeBase.current?.responseMode??'standard'} disabled={busy||branchBusy||!hydrated||!sessionWritable} apply={applyMode}/>}

        {visible&&replayId&&activeReplay&&visibleEvidence.has(replayId)&&!panel?
          <ScrollView style={{flex:1,minHeight:0}} keyboardShouldPersistTaps="handled"><ListeningDayReplay key={replayId} day={activeReplay.date} onClose={closeReplay}
            assertCurrent={()=>guardReplay(replayId,activeReplay,sessionId,replayEpoch,replayTicket)}/></ScrollView> : historyOpen ? (
          <ScrollView ref={historyScroll} testID="dj-history-panel" style={{flex:1,minHeight:0}} contentContainerStyle={styles.panel} keyboardShouldPersistTaps="handled">
        {renameFor ? (
          <View style={styles.panel}>
            <Text style={styles.panelHint}>{vi ? 'Tên mới cho cuộc trò chuyện:' : 'New name for this conversation:'}</Text>
            <View style={styles.noteRow}>
              <TextInput
                value={renameDraft}
                onChangeText={setRenameDraft}
                placeholder={vi ? 'Tên cuộc trò chuyện' : 'Conversation name'}
                placeholderTextColor={UI.text3}
                accessibilityLabel={vi?'Tên mới cho cuộc trò chuyện':'New conversation name'}
                autoFocus
                maxLength={60}
                style={styles.noteInput}
              />
              <Tap
                onPress={() => {
                  const was=sessions.find(s=>s.id===renameFor);
                  if(was)void mutateAiDjSession(was.id,was,renameSession(was,renameDraft),sessionsVersion).then(all=>{
                    setSessions(all);if(sessionIdRef.current===was.id)activeBase.current=all.find(x=>x.id===was.id);
                  }).catch(()=>void reconcileRef.current());
                  setRenameFor(null);
                  setRenameDraft('');
                }}
                style={styles.noteAdd}
                accessibilityLabel={vi?'Lưu tên mới':'Save new name'} accessibilityRole="button"
              >
                <Ionicons name="checkmark" size={16} color={UI.bg} />
              </Tap>
            </View>
          </View>
        ) : null}

            {/* The cap is real: normalizeSessions keeps 30, so say it here instead of letting the
                oldest conversation disappear without a word the day the 31st is created. */}
            <Text style={styles.panelHint}>
              {vi
                ? `Cuộc trò chuyện không mở lại trong ${AI_DJ_SESSION_MAX_AGE_DAYS} ngày sẽ tự bị xoá khỏi máy.`
                : `Conversations left untouched for ${AI_DJ_SESSION_MAX_AGE_DAYS} days are removed from this device.`}
            </Text>
            <Text style={styles.panelHint}>{vi
              ? `Trên máy: ${sessions.length}/${AI_DJ_SESSION_MAX_COUNT} cuộc trò chuyện. Cuộc hiện tại: ${entries.length}/${localCap} tin nhắn. Giới hạn này không quyết định nội dung gửi cho AI. Không thể khôi phục tin cũ đã bị cắt.`
              : `On device: ${sessions.length}/${AI_DJ_SESSION_MAX_COUNT} conversations; ${entries.length}/${localCap} messages in this one. This is not the AI context limit. Previously discarded messages cannot be recovered.`}</Text>
            {!!activeBase.current && localCap===40 && sessionWritable && <Tap testID="dj-extend-history" accessibilityRole="button" disabled={busy||branchBusy} style={styles.settingsLink} onPress={()=>void extendLocalHistory()}><Text style={styles.settingsLinkText}>{vi?'Cho phép lưu tới 100 tin trên máy cho riêng cuộc này (vẫn 30 ngày, không tăng nội dung gửi AI)':'Keep up to 100 messages on this device for this chat only (still 30 days; no extra AI context)'}</Text></Tap>}
            {listedSessions.length > 0 ? <TextInput style={styles.noteInput}
              value={historyQuery} onChangeText={q=>{setHistoryNotice('');setHistoryQuery(q);}} maxLength={80}
              placeholder={vi ? 'Tìm trong cuộc trò chuyện trên máy' : 'Find a conversation on this device'}
              placeholderTextColor={UI.text3} accessibilityLabel={vi ? 'Tìm hội thoại' : 'Search conversations'} /> : null}
            {listedSessions.length >= AI_DJ_SESSION_MAX_COUNT ? (
              <Text style={styles.panelHint}>
                {vi
                  ? `Đã đủ ${AI_DJ_SESSION_MAX_COUNT} cuộc. Để lưu cuộc mới, hãy chọn xoá một cuộc trước.`
                  : `All ${AI_DJ_SESSION_MAX_COUNT} slots are occupied. Delete a conversation yourself to save a new one.`}
              </Text>
            ) : null}
            {!!historyNotice&&<Text accessibilityLiveRegion="polite" style={styles.panelHint}>{historyNotice}</Text>}
            {historyQuery.trim()&&!verifiedSearch?<Text style={styles.panelHint}>{vi?'Đang tìm trên máy…':'Searching on this device…'}</Text>:verifiedSearch?.failed?<Text style={styles.panelHint}>{vi?'Không đọc được lịch sử trên máy.':'Local history could not be read.'}</Text>:matchingSessions.length === 0 ? (
              <Text style={styles.panelEmpty}>{historyQuery.trim() ? (vi ? 'Không tìm thấy cuộc trò chuyện.' : 'No matching conversations.') : (vi ? 'Chưa có cuộc trò chuyện nào.' : 'No conversations yet.')}</Text>
            ) : (
              <View>
                {matchingSessions.map(({session,turn:hit}) => (
                  <View key={session.id} style={styles.sessionRow}>
                    <View style={styles.sessionRowInner}>
                    <Tap onPress={() => void openHit({session,turn:hit})} style={styles.sessionRowMain} accessibilityRole="button">
                      <Text numberOfLines={1} style={[styles.sessionRowTitle, session.id === sessionId && { color: UI.gold }]}>
                        {session.title || (vi ? 'Không tiêu đề' : 'Untitled')}
                      </Text>
                      {hit&&<Text testID="dj-search-snippet" numberOfLines={2} style={styles.panelHint}>{hit.snippet}</Text>}
                      <Text style={styles.sessionRowMeta}>
                        {session.turns.length} {vi ? 'lượt' : 'turns'} · {new Date(session.updatedAt).toLocaleDateString()}
                      </Text>
                    </Tap>
                    <Tap
                      onPress={() => {
                        // One inline text field rather than a dialog: the keyboard is already here,
                        // and the draft is separate so a half-written note is never borrowed.
                        setRenameDraft(session.title);
                        setRenameFor(session.id);
                        requestAnimationFrame(()=>historyScroll.current?.scrollTo({y:0,animated:false}));
                      }}
                      style={styles.sessionIcon} hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={vi ? 'Đổi tên' : 'Rename'}
                    >
                      <Ionicons name="pencil" size={13} color={UI.text3} />
                    </Tap>
                    <Tap
                      onPress={() => setDeleteFor(deleteFor === session.id ? null : session.id)}
                      style={styles.sessionIcon} hitSlop={8}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: deleteFor === session.id }}
                      accessibilityLabel={vi
                        ? `Xoá cuộc trò chuyện: ${session.title || 'Không tiêu đề'}`
                        : `Delete conversation: ${session.title || 'Untitled'}`}
                    >
                      <Ionicons name="trash-outline" size={13} color={deleteFor === session.id ? '#E68181' : UI.text3} />
                    </Tap>
                    </View>
                    {deleteFor === session.id ? (
                      <View style={styles.deleteConfirm}>
                        <Text style={styles.panelHint}>
                          {vi
                            ? `Xoá "${session.title || 'Không tiêu đề'}" và ${session.turns.length} lượt trong đó? Không khôi phục được.`
                            : `Delete "${session.title || 'Untitled'}" and its ${session.turns.length} turns? This cannot be undone.`}
                        </Text>
                        <View style={styles.deleteConfirmActions}>
                          <Tap onPress={() => setDeleteFor(null)} style={styles.confirmGhost} accessibilityRole="button">
                            <Text style={styles.confirmGhostText}>{vi ? 'Giữ lại' : 'Keep it'}</Text>
                          </Tap>
                          <Tap
                            onPress={() => {
                              if(session.id===sessionIdRef.current)abandonTurn();
                              void mutateAiDjSession(session.id,session,undefined,sessionsVersion).then(all=>{
                                setSessions(all);if(sessionIdRef.current===session.id)newSession();
                              }).catch(()=>void reconcileRef.current());
                              setDeleteFor(null);
                            }}
                            style={styles.confirmDanger}
                            accessibilityRole="button"
                          >
                            <Text style={styles.confirmDangerText}>{vi ? 'Xoá' : 'Delete'}</Text>
                          </Tap>
                        </View>
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        ) : null}

        {visible && panel==='schedules' && localActionsAllowed ? <MusicSchedulePanel vi={vi} request={scheduleRequest} onBrowseHistory={()=>{
          setScheduleHistory({range:'week'}); setPanel('schedule-history');
        }}/> : null}
        {visible && panel==='schedule-history' && localActionsAllowed ?
          <MusicScheduleHistory vi={vi} initial={scheduleHistory} onClose={()=>setPanel(null)}/> : null}
        {memoryOpen ? (
          <ScrollView testID="dj-memory-panel" style={{flex:1,minHeight:0}} contentContainerStyle={styles.panel} keyboardShouldPersistTaps="handled">
            <Text style={styles.panelTitle}>
              {(vi ? 'Điều DJ nhớ' : 'What the DJ remembers') + ` · ${notes.length}/${AI_DJ_MEMORY_MAX_NOTES}`}
            </Text>
            <Text style={styles.panelHint}>
              {shareMemory
                ? vi ? 'DJ có thể gửi ghi chú phù hợp nếu còn chỗ trong ngữ cảnh. Quyền được kiểm lại trước mỗi lần gửi.' : 'Relevant notes may be shared if they fit the context budget. Permission is checked before each send.'
                : vi ? 'Đang tắt: ghi chú không được gửi đi. Bật trong AI & Quyền riêng tư.' : 'Off: notes are not sent. Enable in AI & Privacy.'}
            </Text>
            <View style={styles.noteRow}>
              <TextInput
                accessibilityLabel={vi?'Nội dung ghi chú':'Note text'} value={noteDraft}
                editable={!noteSaving} onChangeText={text => { if (!noteDraft && !editingNote) newDraftBase.current=notes; setNoteDraft(text); }}
                placeholder={vi ? 'Ví dụ: thích Ngọt, không thích rap nhanh' : 'e.g. likes Ngọt, dislikes fast rap'}
                placeholderTextColor={UI.text3}
                maxLength={160}
                style={styles.noteInput}
              />
              <Tap
                onPress={async () => {
                  const note = createMemoryNote(noteDraft);
                  if (!note || noteConflict) return;
                  if (!(await saveNotes(editingNote ? {kind:'edit',base:editingNote,text:note.text} : {kind:'add',note,baseNotes:newDraftBase.current ?? notes}))) return;
                  setEditingNote(null); setNoteDraft('');
                  setNoteLine(vi ? 'Đã lưu ghi chú trên máy.' : 'Note saved on this device.');
                }}
                disabled={!noteDraft.trim() || !!noteConflict || noteSaving}
                style={[styles.noteAdd, (!noteDraft.trim() || !!noteConflict || noteSaving) && { opacity: 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={editingNoteId ? (vi ? 'Lưu sửa đổi' : 'Save note changes') : (vi ? 'Thêm ghi chú' : 'Add note')}
              >
                <Ionicons name={editingNoteId ? "checkmark" : "add"} size={16} color={UI.bg} />
              </Tap>
            </View>
            {noteConflict ? <View style={{gap:4}}>
              <Text style={styles.panelHint}>{noteConflict.latest
                ? ((vi ? 'Bản đang lưu: ' : 'Currently saved: ') + noteConflict.latest.text)
                : noteConflict.cleared ? (vi ? 'Danh sách ghi chú đã được xoá. Bản nháp của bạn chưa được lưu.' : 'Your notes were cleared. Your draft is not saved.')
                : (vi ? 'Ghi chú cũ đã bị xoá. Bản nháp của bạn chưa được lưu.' : 'The earlier note was deleted. Your draft is not saved.')}</Text>
              <Tap accessibilityRole="button" onPress={() => {
                newDraftBase.current=notes; setEditingNote(noteConflict.latest ?? null); setNoteConflict(null);
                setNoteLine(vi ? 'Kiểm tra bản nháp rồi bấm Lưu nếu bạn muốn giữ.' : 'Review your draft, then save it if you want to keep it.');
              }}><Text style={styles.settingsLinkText}>{noteConflict.latest
                ? (vi ? 'Sửa từ bản đang lưu' : 'Edit from current version')
                : (vi ? 'Dùng bản nháp làm ghi chú mới' : 'Use draft as a new note')}</Text></Tap>
            </View> : null}
            {editingNoteId || noteDraft ? <Tap disabled={noteSaving} onPress={() => { setEditingNote(null); setNoteConflict(null); setNoteDraft(''); setNoteLine(''); }} accessibilityRole="button">
              <Text style={styles.panelHint}>{vi ? 'Huỷ sửa' : 'Cancel edit'}</Text>
            </Tap> : null}
            {notes.length === 0 ? (
              <Text style={styles.panelEmpty}>{!aiDjNotesReadable(notes) ? (vi ? 'Không đọc được ghi chú trên máy. Đóng rồi mở lại để thử lại.' : 'Could not read notes. Close and reopen to retry.') : (vi ? 'Chưa có ghi chú nào.' : 'No notes yet.')}</Text>
            ) : null}
            {(() => {
              // Count what is actually sent, not what is stored: the block has its own character cap.
              const sent = selectMemoryNotes(notes, AI_DJ_MEMORY_BLOCK_MAX_CHARS, vi ? 'vi' : 'en');
              return notes.length && sent.length < notes.length ? (
                <Text style={styles.panelHint}>
                  {vi
                    ? `Chỉ ${sent.length}/${notes.length} ghi chú vừa giới hạn ${AI_DJ_MEMORY_BLOCK_MAX_CHARS} ký tự — bớt bớt để gửi hết.`
                    : `Only ${sent.length}/${notes.length} notes fit the ${AI_DJ_MEMORY_BLOCK_MAX_CHARS}-character limit — trim some to send them all.`}
                </Text>
              ) : null;
            })()}
            {notes.length === 0 ? null : (
              notes.map((note) => (
                <View key={note.id} style={styles.noteRowItem}>
                  <View style={{flex:1}}><Text style={styles.noteText}>{note.text}</Text><Text style={styles.panelHint}>{describeAiDjMemoryDate(note,vi?'vi':'en')}</Text></View>
                  <Tap disabled={noteSaving || (!!noteDraft.trim() && editingNoteId !== note.id)} onPress={() => { setEditingNote(note); setNoteDraft(note.text); setNoteConflict(null); setNoteLine(''); }}
                    style={styles.sessionIcon} hitSlop={8} accessibilityRole="button"
                    accessibilityLabel={vi ? 'Sửa ghi chú' : 'Edit note'}>
                    <Ionicons name="pencil" size={13} color={UI.text3} />
                  </Tap>
                  <Tap
                    onPress={async () => {
                      if (!(await saveNotes({kind:'remove',base:note}))) return;
                      setNoteLine(vi ? 'Đã xoá ghi chú trên máy.' : 'Note deleted from this device.');
                      if (editingNoteId === note.id) { setEditingNote(null); setNoteConflict(null); setNoteDraft(''); }
                    }}
                    style={styles.sessionIcon} hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={vi ? 'Xoá ghi chú' : 'Delete note'}
                  >
                    <Ionicons name="close" size={14} color={UI.text3} />
                  </Tap>
                </View>
              ))
            )}
            {!!noteLine&&<Text accessibilityLiveRegion="polite" style={styles.panelHint}>{noteLine}</Text>}
          </ScrollView>
        ) : null}

        <ScrollView testID="dj-transcript" ref={scroll} style={panel?{display:'none'}:{flex:1,minHeight:0}}
          scrollEventThrottle={16} onScroll={({nativeEvent:e})=>{
            const y=Math.max(0,e.contentOffset.y),gap=e.contentSize.height-e.layoutMeasurement.height-y;
            if(!panel&&branchVisible.current){if(gap<=36)follow(true);else if(y<previousOffset.current-1)follow(false);}
            previousOffset.current=y;
          }} onContentSizeChange={()=>{if(!panel)scrollToEnd();}} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!sessionWritable ? <Text accessibilityLiveRegion="polite" style={styles.panelHint}>{vi
            ? 'Chỉ đọc hội thoại trên trình duyệt này. Muốn gửi hoặc sửa, hãy mở bằng HTTPS trong trình duyệt hỗ trợ Web Locks. Bạn vẫn có thể xoá dữ liệu trong Cài đặt.'
            : 'Conversations are read-only here. To send or edit, use HTTPS in a browser with Web Locks. You can still erase local data in Settings.'}</Text> : null}
          {readiness?.ready ? (
            <View style={styles.privacyNote} accessibilityRole="summary">
              <Ionicons name="lock-closed-outline" size={12} color={UI.text3} />
              <Text testID="dj-chat-disclosure" style={styles.privacyText}>
                {lastContext ? describeChatDisclosure(vi,lastContext)
                  : (vi ? 'DJ gửi tin nhắn tới endpoint bạn chọn. Bạn có thể xem và đổi quyền chia sẻ trong Cài đặt.' : 'Chat sends messages to your chosen endpoint. Review or change sharing in Settings.')}
              </Text>
            </View>
          ) : null}

          {readiness && !readiness.ready ? (
            <View style={styles.blockCard}>
              <View style={styles.blockTop}>
                <Ionicons name="alert-circle-outline" size={16} color={UI.gold} />
                <Text style={styles.blockTitle}>{vi ? 'Chưa chat được' : 'Not ready yet'}</Text>
              </View>
              <Text style={styles.blockBody}>{aiDjBlockMessage(readiness.blockedBy ?? 'master_off', vi)}</Text>
              <Tap onPress={()=>readiness?.blockedBy==='read_unavailable'?void refreshReadiness():onOpenSettings(aiDjSetupDoor(readiness?.blockedBy))} style={styles.blockButton} accessibilityRole="button">
                <Text style={styles.blockButtonText}>
                  {readiness.blockedBy==='read_unavailable'?(vi?'Đọc lại cài đặt':'Check settings again'):readiness.action === 'grant_consent'
                    ? vi ? 'Mở AI & Quyền riêng tư để đồng ý' : 'Open AI & Privacy to allow'
                    : vi ? 'Mở cài đặt AI' : 'Open AI settings'}
                </Text>
              </Tap>
            </View>
          ) : null}

          {entries.length === 0 ? (
            <View style={styles.intro}>
              <View style={styles.introIcon}><Ionicons name="sparkles" size={22} color={UI.gold} /></View>
              <Text style={styles.introTitle}>{vi ? 'Nói chuyện với DJ' : 'Talk to the DJ'}</Text>
              <Text style={styles.introBody}>
                {vi
                  ? 'DJ tự tìm trong catalogue, tự xem đang phát gì, rồi gợi ý bài. Bạn quyết định phát hay không.'
                  : 'The DJ searches the catalogue and checks what is playing on its own, then offers tracks. You decide whether to play them.'}
              </Text>
              <Tap onPress={onOpenComposer} style={styles.otherDoor} accessibilityRole="button">
                <Ionicons name="list-outline" size={14} color={UI.gold} />
                <Text style={styles.otherDoorText}>
                  {vi ? 'Hoặc mô tả một mix để xem trước từng bài' : 'Or describe a mix and preview every track'}
                </Text>
                <Ionicons name="chevron-forward" size={13} color={UI.text3} />
              </Tap>
              {canUsePlayerAction && <View style={styles.suggestionWrap}>
                <Tap accessibilityRole="button" style={styles.suggestion} onPress={() => runPlayerAction({kind:'queue-time'})}>
                  <Text style={styles.suggestionText}>{vi ? 'Hàng chờ còn bao lâu?' : 'How long is the queue?'}</Text>
                </Tap>
                {currentTrack && <Tap accessibilityRole="button" style={styles.suggestion} onPress={() => runPlayerAction({kind:'session', goal:15})}>
                  <Text style={styles.suggestionText}>{vi ? 'Soạn 15 phút sau bài này' : 'Plan 15 minutes after this song'}</Text>
                </Tap>}
              </View>}
              <View style={styles.suggestionWrap}>
                {!pickedItem && suggestions.map((suggestion) => (
                  <Tap
                    key={suggestion}
                    onPress={() => {
                      // A suggestion tapped while the gate is shut must explain itself; doing nothing
                      // reads as a broken button.
                      if (readiness?.ready) { void send(suggestion); return; }
                      setError(aiDjBlockMessage(readiness?.blockedBy ?? 'master_off', vi));
                      setErrorFix(true);
                    }}
                    style={[styles.suggestion, !readiness?.ready && { opacity: 0.6 }]}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !readiness?.ready }}
                  >
                    <Text style={styles.suggestionText}>{suggestion}</Text>
                  </Tap>
                ))}
              </View>
            </View>
          ) : null}

          {entries.map((entry, entryIndex) => (
            <View key={entry.id+(anchor===entry.id?':hit'+anchorPass:'')} ref={anchor===entry.id?anchoredRow:undefined}
              tabIndex={anchor===entry.id&&Platform.OS==='web'?-1:undefined} testID={anchor===entry.id?'dj-search-anchor':undefined}
              onLayout={anchor===entry.id?({nativeEvent:{layout}})=>{
                if(pendingAnchor.current!==entry.id||!layout.height||!branchVisible.current||panel)return;
                const y=layout.y;
                requestAnimationFrame(()=>{if(pendingAnchor.current===entry.id&&branchVisible.current){
                  if(Platform.OS==='web')anchoredRow.current?.focus?.();
                  scroll.current?.scrollTo({y:Math.max(0,y-8),animated:false});pendingAnchor.current=undefined;
                }});
              }:undefined}
              style={[entry.role === 'user' ? styles.userRow : styles.djRow,anchor===entry.id&&{borderLeftColor:UI.gold,borderLeftWidth:2,paddingLeft:5}]}>
              {entry.role === 'assistant' ? <View style={styles.djAvatar}><Ionicons name="sparkles" size={12} color={UI.gold} /></View> : null}
              <View style={entry.role === 'user' ? styles.userBubble : styles.djBubble}>
                {entry.queueReceipt ? <View testID="dj-queue-receipt">
                  <Text style={styles.noteText}>{entry.queueReceipt.status==='applied'
                    ? vi ? `Đã thêm ${entry.queueReceipt.count} bài vào hàng chờ.` : `Added ${entry.queueReceipt.count} tracks to the queue.`
                    : entry.queueReceipt.status==='not_applied' ? vi?'Chưa thêm bài. Hãy xem lại đề xuất và hàng chờ.':'No tracks were added. Review the proposal and queue.'
                    : vi?'Chưa xác nhận đã xếp.':'Queue change unconfirmed.'}</Text>
                  {entry.queueReceipt.status==='unknown' && <Tap style={styles.retryButton} accessibilityRole="button"
                    onPress={()=>void inspectQueueReceipt(entry)}>
                    <Text style={styles.settingsLinkText}>{vi?'Kiểm tra lại':'Check again'}</Text>
                  </Tap>}
                  <Tap style={styles.retryButton} accessibilityRole="button" onPress={()=>{
                    PlayerPaneBus.request('queue');setIsPlayerOpen(true);onClose();
                  }}><Text style={styles.settingsLinkText}>{vi?'Mở hàng chờ':'Open queue'}</Text></Tap>
                </View> : entry.interrupted ? <>
                  <Text style={styles.panelHint} accessibilityLiveRegion="polite">{vi?'Phản hồi bị ngắt · Chưa hoàn tất':'Interrupted · Incomplete reply'}</Text>
                  <Text selectable style={styles.noteText}>{entry.text}</Text>
                </> : entry.role === 'user' ? <Text selectable style={styles.userText}>{entry.text}</Text> : <AiDjMarkdown text={(entry.dayEvidence&&!visibleEvidence.has(entry.id))||(entry.privateScopes?.includes('listening_history')&&(!evidenceRecipient||entry.privateRecipient!==evidenceRecipient))?(vi?'Để bảo vệ lịch sử nghe, nội dung này đang ẩn.':'This private listening reply is hidden.'):entry.text} />}
                {entry.delivery === 'unconfirmed' && <>
                  <Text style={styles.panelHint}>{vi?'Chưa xác nhận':'Delivery unconfirmed'}</Text>
                  {!busy && !draft.trim() && !pickedItem && <Tap accessibilityRole="button" style={styles.retryButton} onPress={()=>{
                    setDraft(entry.text); setMessageOnly(!!entry.messageOnly); setError('');
                  }}><Text style={styles.settingsLinkText}>{vi?'Soạn lượt mới với câu này':'Draft a new turn with this question'}</Text></Tap>}
                </>}
                {(entry.role==='user'||canReuseChatText(entry))&&<AiDjMessageOptions vi={vi} user={entry.role==='user'}
                  expanded={branchMenu===entry.id} disabled={branchBusy} count={entries.length-entryIndex}
                  toggle={restore=>{
                    if(menuId.current===entry.id){closeOptions();return;}
                    menuFocus.current=restore;menuId.current=entry.id;setBranchMenu(entry.id);
                  }}
                  copy={canReuseChatText(entry)?()=>void copyEntry(entry,entryIndex):undefined}
                  remember={entry.role==='user'?()=>{closeOptions();void rememberMessage(entry.text);}:undefined}
                  edit={entry.role==='user'&&sessionWritable?()=>void rewindAt(entry.id,'edit'):undefined}
                  rewind={entry.role==='user'&&sessionWritable?()=>void rewindAt(entry.id,'rewind'):undefined}/>}
                {entry.dayEvidence&&visibleEvidence.has(entry.id) ? <View style={styles.proposalCard}>
                  <Text style={styles.sessionTitle}>{vi ? 'Lịch sử đang lưu trên máy' : 'Listening history stored on this device'} · {entry.dayEvidence.date}</Text>
                  <Text style={styles.panelHint}>{vi ? `Tìm thấy ${entry.dayEvidence.countExact ? '' : 'ít nhất '}${entry.dayEvidence.playCount} lượt nghe đủ thời lượng.` :
                    `Found ${entry.dayEvidence.countExact ? '' : 'at least '}${entry.dayEvidence.playCount} qualifying recorded plays.`}</Text>
                  {entry.dayEvidence.sample.map((title,i)=><Text key={i} style={styles.noteText}>{title}</Text>)}
                  <Tap accessibilityRole="button" accessibilityLabel={vi?'Xem ngày nghe trên máy':'Open local listening day'} onPress={()=>void openReplay(entry)} style={styles.retryButton}>
                    <Text style={styles.settingsLinkText}>{vi?'Xem đầy đủ ngày này trên máy':'See the full day on this device'}</Text>
                  </Tap>
                </View> : null}
                {entry.trace?.length ? <Text style={styles.panelHint}>{entry.trace.join(' · ')}</Text> : null}
                {entry.suggestion ? <AiDjMemorySuggestionCard key={entry.id} suggestion={entry.suggestion} vi={vi} assertCurrent={()=>assertAiDjSessionCurrent(sessionId,sessions.find(s=>s.id===sessionId))}
                  onReviewDraft={value => {
                    setPanel('memory');
                    if (noteDraft.trim() || editingNote) { setNoteLine(vi ? 'Hãy hoàn tất bản nháp đang mở trước. Đề nghị vẫn còn trong Chat.' : 'Finish the open draft first. The suggestion is still in Chat.'); return; }
                    newDraftBase.current=undefined; setNoteDraft(value); setNoteLine(vi ? 'Đây là bản nháp mới. Chỉ lưu nếu bạn vẫn muốn giữ.' : 'This is a new draft. Save only if you still want it.');
                    setEntries(items => items.map(e => e.id === entry.id ? {...e,suggestion:undefined} : e));
                  }}
                  onDismiss={() => setEntries(items => items.map(e => e.id === entry.id ? {...e,suggestion:undefined} : e))}
                  onSaved={saved => { setNotes(saved); setEntries(items => items.map(e => e.id === entry.id ? {...e,suggestion:undefined} : e));
                    setNoteLine(vi ? 'Đã lưu ghi chú trên máy.' : 'Note saved on this device.'); }} /> : null}
                {entry.proposal ? (
                  <View style={styles.proposalCard}>
                    <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Bỏ qua đề xuất nhạc' : 'Dismiss music preview'}
                      onPress={() => setEntries(items => items.map(e => e.id === entry.id ? {...e,proposal:undefined} : e))}>
                      <Text style={styles.panelHint}>{vi ? 'Bỏ qua đề xuất' : 'Dismiss preview'}</Text>
                    </Tap>
                    {entry.proposal.note ? <Text style={styles.proposalNote}>{entry.proposal.note}</Text> : null}
                    {entry.proposal.tracks.map((track, index) => (
                      <View key={`${track.id}:${index}`} style={styles.proposalRow}>
                        {track.artworkUrl
                          ? <Image source={{ uri: track.artworkUrl }} style={styles.proposalArt} resizeMode="cover" accessibilityIgnoresInvertColors />
                          : <View style={[styles.proposalArt, styles.proposalArtFallback]}><Ionicons name="musical-note" size={14} color={UI.text3} /></View>}
                        <View style={styles.proposalCopy}>
                          <Text numberOfLines={1} style={styles.proposalTitle}>{track.title}</Text>
                          <Text numberOfLines={1} style={styles.proposalArtist}>{track.artist}</Text>
                        </View>
                      </View>
                    ))}
                    <AiDjPreviewSwap id={entry.id} proposal={entry.proposal} rows={entry.pickerCandidates??[]} vi={vi}
                      lockedLast={'timedMix' in entry.proposal && !!entry.proposal.timedMix} blocked={isBlocked}
                      validate={(p,tracks)=>validatePicker(entry,p,tracks)} apply={(p,tracks)=>applyPicker(entry.id,p,tracks)}
                      search={async(q,signal)=>{
                        const p=entry.proposal!;if(signal.aborted || !await validatePicker(entry,p,p.tracks))throw new Error('Expired preview');
                        const found=await searchAiDjCatalog([q],['itunes'],signal,8_000);
                        if(signal.aborted||found.cancelled||!await validatePicker(entry,p,p.tracks))throw new Error('Expired preview');
                        return found.candidates.map(c=>c.track).filter(t=>!liveActionView.current.isBlocked(t)).slice(0,24);
                      }}/>
                    <AiDjTimedMix proposal={entry.proposal} vi={vi} prepare={(closer,min,max)=>prepareTimedMix(entry,closer,min,max)} />
                    <Text style={styles.proposalQueueNote}>
                      {entry.proposal.timedMix ? (vi?'Phát hoặc lưu cả bản phối để giữ nguyên thứ tự.':'Play or save the whole mix to preserve its order.') : queue.length
                        ? vi ? `Hàng chờ hiện có ${queue.length} bài — thêm vào sẽ nối tiếp sau đó.` : `${queue.length} tracks queued — adding appends after them.`
                        : vi ? 'Hàng chờ đang trống.' : 'The queue is empty.'}
                    </Text>
                    <View style={styles.proposalActions}>
                      <Tap disabled={confirmationGate.status(entry.proposal, 'play') !== 'ready'} onPress={() => void acceptProposal(entry.proposal!, 'play')} style={styles.primaryButton} accessibilityRole="button">
                        <Ionicons name="play" size={13} color={UI.bg} />
                        <Text style={styles.primaryText}>{confirmationGate.status(entry.proposal, 'play') === 'done' ? (vi ? 'Đã phát' : 'Played') : vi ? 'Phát' : 'Play'}</Text>
                      </Tap>
                      {!entry.proposal.timedMix && <Tap disabled={confirmationGate.status(entry.proposal, 'queue') !== 'ready'} onPress={() => void acceptProposal(entry.proposal!, 'queue')} style={styles.secondaryButton} accessibilityRole="button">
                        <Text style={styles.secondaryText}>{confirmationGate.status(entry.proposal, 'queue') === 'done' ? (vi ? 'Đã thêm' : 'Added') : vi ? 'Thêm vào hàng chờ' : 'Add to queue'}</Text>
                      </Tap>}
                      <Tap disabled={confirmationGate.status(entry.proposal, 'save') !== 'ready'} onPress={() => void acceptProposal(entry.proposal!, 'save')} style={styles.secondaryButton} accessibilityRole="button">
                        <Text style={styles.secondaryText}>{confirmationGate.status(entry.proposal, 'save') === 'done' ? (vi ? 'Đã tạo playlist' : 'Playlist created') : vi ? 'Lưu playlist' : 'Save playlist'}</Text>
                      </Tap>
                    </View>
                  </View>
                ) : null}
              </View>
            </View>
          ))}

          {busy ? (
            <View style={styles.djRow}>
              <View style={styles.djAvatar}><Ionicons name="sparkles" size={12} color={UI.gold} /></View>
              <View style={styles.djBubble}>
                <StreamedMarkdown source={stream}/>
                {activityLabel ? <ActivityLine label={activityLabel} vi={vi} /> : null}

              </View>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorRow}>
              <Text style={styles.error}>{error}</Text>
              {errorFix ? (
                <Tap onPress={()=>onOpenSettings(failureDoor.current)} style={styles.retryButton} accessibilityRole="button">
                  <Ionicons name="settings-outline" size={13} color={UI.gold} />
                  <Text style={styles.retryText}>{vi ? 'Mở cài đặt' : 'Open settings'}</Text>
                </Tap>
              ) : null}
              {retryable.current && retryable.current.revision===activeBase.current?.revision && draft.trim()===aiDjRetryMessage(retryable.current, sessionId) ? (
                <Tap
                  testID="dj-retry-failed" accessibilityLabel={vi?'Thử lại tin nhắn này':'Retry this message'}
                  onPress={() => {
                    const pending = retryable.current;
                    retryable.current = null;
                    setError('');
                    const message = aiDjRetryMessage(pending, sessionId);
                    if (message&&pending) void send(message,undefined,false,pending);
                  }}
                  style={styles.retryButton}
                  accessibilityRole="button"
                >
                  <Ionicons name="refresh" size={13} color={UI.gold} />
                  <Text style={styles.retryText}>{vi ? 'Thử lại' : 'Retry'}</Text>
                </Tap>
              ) : null}
            </View>
          ) : null}
          <View style={styles.footerRow}>
            <Tap onPress={()=>onOpenSettings()} style={styles.settingsLink} accessibilityRole="button">
              <Text style={styles.settingsLinkText}>{vi ? 'Cài đặt AI & Quyền riêng tư' : 'AI & Privacy settings'}</Text>
            </Tap>
            {entries.length ? (
              <Tap
                onPress={newSession}
                style={styles.settingsLink}
                accessibilityRole="button"
              >
                <Text style={styles.settingsLinkText}>{vi ? 'Cuộc trò chuyện mới' : 'New conversation'}</Text>
              </Tap>
            ) : null}
          </View>
        </ScrollView>

        {away&&!panel&&<Tap testID="dj-latest" accessibilityRole="button" onPress={latest} style={{minHeight:44,alignSelf:'center',justifyContent:'center',paddingHorizontal:16}}>
          <Text style={{color:UI.gold,fontWeight:'600'}}>{vi?'Đến tin nhắn mới nhất':'Jump to latest'}</Text></Tap>}
        {!panel&&(noteLine || turnNote) ? (
          <View style={styles.trimNote}>
            <Ionicons name="information-circle-outline" size={13} color={UI.text3} />
            <Text style={styles.trimNoteText}>{[noteLine, turnNote].filter(Boolean).join(' · ')}</Text>
          </View>
        ) : null}

        {pickedItem&&!panel ? <View testID="ai-dj-picked-chip" style={{paddingHorizontal:16,paddingVertical:8,borderTopWidth:1,borderColor:UI.text3}}>
          <Text style={{color:UI.text,fontWeight:'600'}}>{pickedItem.kind==='track'?(vi?'Bài hát':'Track'):'Playlist'}: {pickedItem.title}{pickedItem.artist?' · '+pickedItem.artist:''}</Text>
          <Text style={{color:UI.text2,fontSize:12}}>{vi?'Chỉ gửi câu hỏi và ':'Send only your question and '}{pickedItem.kind==='playlist'?(vi?'tên playlist (không gửi các bài)':'the playlist name (not its tracks)'):(vi?'tên bài và nghệ sĩ':'the displayed track title and artist')}{vi?' đến ':' to '}{pickedGrant?.item===pickedItem?pickedGrant.recipient:(vi?'(chưa có nơi nhận)':'(no recipient)')}. {vi?'Không tra catalogue.':'No catalogue lookup.'}</Text>
          <Tap accessibilityRole="button" testID="ai-dj-remove-picked" disabled={busy} onPress={clearPickedItem} style={{minHeight:44,justifyContent:'center'}}><Text style={{color:UI.gold}}>{vi?'Bỏ mục đính kèm':'Remove item'}</Text></Tap>
        </View>:null}
        {!panel && !busy && (threadFull||libraryFull) && <Text accessibilityLiveRegion="polite" style={styles.panelHint}>{libraryFull
          ? (vi?'Đã đủ 30 cuộc trò chuyện. Mở lịch sử và xoá một cuộc để có chỗ.':'All 30 conversation slots are occupied. Open history and delete one to make room.')
          : (vi?`Đã tới giới hạn ${localCap} tin. Hãy bắt đầu cuộc mới${localCap===40?' hoặc tăng giới hạn trong Lịch sử':''}; cuộc này vẫn còn.`:`At the ${localCap}-message limit. Start a new chat${localCap===40?' or increase its limit in History':''}; this chat stays saved.`)}</Text>}
        {!threadFull && !libraryFull && !panel && !busy && !pickedItem && !!readiness?.ready &&
          <View style={{paddingHorizontal:14}}>
            <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6}}>
              <View>
                <Tap ref={contextButton} testID="dj-context-menu" accessibilityRole="button" accessibilityState={{expanded:contextOpen}}
                  onPress={()=>setContextOpen(on=>!on)} style={{minHeight:44,justifyContent:'center',paddingHorizontal:3}}>
                  <Text style={{color:messageOnly||omittedSources.size?UI.gold:UI.text2,fontSize:12}}>{messageOnly?(vi?'Chỉ dùng tin này':'This message only'):(vi?'Ngữ cảnh':'Context')}{!messageOnly&&omittedSources.size>0?` · −${omittedSources.size}`:''} {contextOpen?'▴':'▾'}</Text>
                </Tap>
              </View>
              {Platform.OS==='web' && <Text style={{flexShrink:1,fontSize:11,color:UI.text3}}>{shortcutHint}</Text>}
            </View>
            {contextOpen && <View style={{gap:2,paddingBottom:4}}>
              <Tap testID="dj-context-isolate" accessibilityRole="button"
                accessibilityLabel={messageOnly?(vi?'Dùng lại ngữ cảnh thường':'Use normal context again'):(vi?'Chỉ dùng tin này':'Use only this message')}
                onPress={()=>{setMessageOnly(!messageOnly);retryable.current=null;closeContext();}}
                style={{minHeight:44,justifyContent:'center'}}>
                <Text style={{fontWeight:'600',color:UI.text}}>{messageOnly?'☑':'☐'} {vi?'Chỉ dùng tin này':'This message only'}</Text>
              </Tap>
              <Text style={{fontSize:12,color:UI.text2}}>{vi?'DJ vẫn nhận câu hỏi và có thể tìm cụm nhạc bạn gõ. Không dùng lịch sử, gu hay thư viện. Lượt này vẫn lưu ở đây, không gửi kèm các lượt sau.':'The DJ still gets your question and can search music terms you type. No chat history, taste notes or library. This exchange stays here and is left out of later requests.'}</Text>
              {!messageOnly && <>
                <Text style={{fontSize:12,color:UI.text2}}>{vi?'Bỏ nguồn đã cho phép khỏi tin này.':'Exclude approved sources from this message.'}</Text>
                <View style={{flexDirection:'row',flexWrap:'wrap',columnGap:12}}>
                {([
                  ['history',vi?'Lịch sử Chat':'Chat history'],['notes',vi?'Ghi chú':'Notes'],
                  ['player',vi?'Đang phát và hàng chờ':'Player and queue'],
                  ['library',vi?'Thư viện':'Library'],['listening',vi?'Lịch sử nghe':'Listening history'],
                ] as const).map(([source,label])=><Tap key={source} accessibilityRole="checkbox"
                  accessibilityLabel={(vi?'Bỏ ':'Exclude ')+label} accessibilityState={{checked:omittedSources.has(source)}}
                  style={{minHeight:44,justifyContent:'center'}} onPress={()=>{
                    retryable.current=null;
                    setOmittedSources(previous=>{
                      const next=new Set(previous);
                      if (next.has(source)) next.delete(source); else next.add(source);
                      return next;
                    });
                  }}><Text style={{color:UI.text}}>{omittedSources.has(source)?'☑':'☐'} {label}</Text></Tap>)}
                </View>
              </>}
            </View>}
          </View>}
        <View style={[styles.composer,panel&&!busy&&{display:'none'}]}>
          <TextInput
            ref={branchInput}
            onKeyPress={Platform.OS==='web' ? event=>{
              const key=event.nativeEvent as unknown as KeyboardEvent;
              if(key.key!=='Enter' || !(key.ctrlKey || key.metaKey) || key.shiftKey || key.altKey || key.isComposing || key.keyCode===229)return;
              // Item disclosure requires its labelled button; a shortcut must not approve sharing.
              if(pickedItem || panel)return;
              event.preventDefault();
              if(!key.repeat) submitComposer();
            }:undefined}
            value={draft}
            onChangeText={value=>{retryable.current=null;setDraft(value);}}
            placeholder={
              readiness && !readiness.ready
                ? vi ? 'Gõ “xem ghi chú DJ” để mở trên máy' : 'Type “show my DJ notes” to open them here'
                : vi ? 'Nói gì đó với DJ…' : 'Say something to the DJ…'
            }
            placeholderTextColor={UI.text3}
            multiline
            maxLength={2000}
            style={styles.input}
            accessibilityLabel={vi ? 'Tin nhắn cho DJ' : 'Message to the DJ'}
            editable={hydrated && !busy && !branchBusy}
          />
          {busy?<Tap testID="dj-stop-run" accessibilityRole="button" accessibilityLabel={vi?'Dừng':'Stop'} onPress={stop}
            style={{minWidth:56,minHeight:44,borderRadius:12,backgroundColor:UI.gold,justifyContent:'center',alignItems:'center',paddingHorizontal:8}}>
            <Text style={styles.primaryText}>{vi?'Dừng':'Stop'}</Text></Tap>:<Tap
            onPress={submitComposer}
            disabled={composerDisabled}
            style={[styles.sendButton, (editPending || memoryAction || playerAction || scheduleAction || historyAction) && {width: 'auto', paddingHorizontal:12}, composerDisabled && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityLabel={memoryAction || playerAction || scheduleAction || historyAction ? localActionLabel : pickedItem?(vi?'Gửi câu hỏi kèm mục này':'Send question with this item'):editPending ? (vi ? 'Gửi bản sửa' : 'Send edit') : (vi ? 'Gửi' : 'Send')}
          >
            {memoryAction || playerAction || scheduleAction || historyAction ? <Text style={styles.primaryText}>{localActionLabel}</Text> : editPending ? <Text style={styles.primaryText}>{vi ? 'Gửi bản sửa' : 'Send edit'}</Text> : <Ionicons name="arrow-up" size={18} color={UI.bg} />}
          </Tap>}
        </View>
      </KeyboardAvoidingView>
    </SheetModal>
  );
};

const StreamedMarkdown=React.memo(function StreamedMarkdown({source}:{source:ReturnType<typeof chatStreamPresentation>}){
  const raw=useSyncExternalStore(source.subscribe,source.get,source.get);
  const text=useMemo(()=>streamedReplyText(raw),[raw]);
  return text?<AiDjMarkdown text={text} streaming/>:null;
});

/** The "…is working" line: a small pulsing dot and what the agent is doing right now. */
const ActivityLine: React.FC<{ label: string; vi: boolean }> = ({ label }) => {
  const pulse = useRef(new Animated.Value(0.35)).current;
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((on) => alive && setReduce(!!on)).catch(() => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.35, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduce]);
  return (
    <View style={styles.activityRow}>
      <Animated.View style={[styles.activityDot, { opacity: pulse }]} />
      <Text style={styles.activityText}>{label}</Text>
    </View>
  );
};

const styles = themedSheet(() => ({
  content: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 18, gap: 12 },
  intro: { alignItems: 'center', gap: 9, paddingVertical: 26, paddingHorizontal: 10 },
  introIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '18', borderWidth: 1, borderColor: UI.gold + '38' },
  introTitle: { color: UI.text, fontSize: 20, fontWeight: '900', letterSpacing: -0.3 },
  introBody: { color: UI.text2, fontSize: 12.5, lineHeight: 18, textAlign: 'center' },
  suggestionWrap: { gap: 7, alignSelf: 'stretch', paddingTop: 10 },
  suggestion: { paddingHorizontal: 13, paddingVertical: 11, borderRadius: 13, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.03) },
  suggestionText: { color: UI.text2, fontSize: 12.5 },

  userRow: { alignItems: 'flex-end' },
  djRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  djAvatar: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '1E', marginTop: 3 },
  userBubble: { maxWidth: '84%', paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, backgroundColor: UI.gold + '22', borderWidth: 1, borderColor: UI.gold + '3A' },
  djBubble: { flex: 1, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, backgroundColor: UI.fg(0.05), borderWidth: 1, borderColor: UI.fg(0.08), gap: 8 },
  userText: { color: UI.text, fontSize: 13.5, lineHeight: 19 },
  djText: { color: UI.text, fontSize: 13.5, lineHeight: 20 },

  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  activityDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: UI.gold },
  activityText: { color: UI.text3, fontSize: 11.5, flex: 1 },
  stopButton: { alignSelf: 'flex-start', paddingVertical: 3 },
  stopText: { color: UI.gold, fontSize: 11.5, fontWeight: '700' },

  proposalCard: { marginTop: 4, padding: 10, borderRadius: 13, borderWidth: 1, borderColor: UI.gold + '40', backgroundColor: UI.gold + '08', gap: 7 },
  proposalNote: { color: UI.gold, fontSize: 11.5, fontWeight: '700' },
  proposalRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  proposalArt: { width: 34, height: 34, borderRadius: 8, backgroundColor: UI.fg(0.07) },
  proposalArtFallback: { alignItems: 'center', justifyContent: 'center' },
  proposalCopy: { flex: 1, gap: 1 },
  proposalTitle: { color: UI.text, fontSize: 12.5, fontWeight: '700' },
  proposalArtist: { color: UI.text2, fontSize: 11.5 },
  branchPanel: { gap: 3, marginTop: 6, marginBottom: 3 },
  rememberTap: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, paddingVertical: 2, alignSelf: 'flex-start' },
  rememberText: { color: UI.text3, fontSize: 10 },
  proposalQueueNote: { color: UI.text3, fontSize: 10.5, marginTop: 6 },
  privacyNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 10, paddingHorizontal: 2 },
  privacyText: { color: UI.text3, fontSize: 10.5, lineHeight: 15, flex: 1 },
  proposalActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 3 },
  primaryButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, backgroundColor: UI.gold },
  primaryText: { color: UI.bg, fontSize: 12, fontWeight: '800' },
  secondaryButton: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.04) },
  secondaryText: { color: UI.text, fontSize: 12, fontWeight: '700' },

  errorRow: { gap: 8, marginTop: 10, alignItems: 'flex-start' },
  retryButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 10, borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '10',
  },
  retryText: { color: UI.gold, fontSize: 12, fontWeight: '600' },
  error: { color: '#E68181', fontSize: 12, lineHeight: 17 },
  // ── session bar and panels: who you are talking to, and what the DJ keeps ──
  sessionBar: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: UI.fg(0.07),
  },
  sessionTitleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 8 },
  sessionTitle: { flex: 1, color: UI.text, fontSize: 12.5, fontWeight: '600' },
  // 30pt glyph with 8pt of slop: the visual stays quiet, the touch target is ~46pt.
  memoryButton: { minHeight: 44, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  memoryButtonText: { color: UI.text2, fontSize: 13 },
  sessionIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  panel: {
    marginHorizontal: 12, marginTop: 8, padding: 12, borderRadius: 14,
    borderWidth: 1, borderColor: UI.fg(0.09), backgroundColor: UI.fg(0.035), gap: 8,
  },
  panelTitle: { color: UI.text, fontSize: 12.5, fontWeight: '600' },
  panelHint: { color: UI.text3, fontSize: 11, lineHeight: 15 },
  panelEmpty: { color: UI.text3, fontSize: 11.5, paddingVertical: 4 },
  panelScroll: { maxHeight: 190 },
  sessionRow: { flexDirection: 'column', alignItems: 'stretch', gap: 2, paddingVertical: 3 },
  sessionRowInner: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  sessionRowMain: { flex: 1, paddingVertical: 5, gap: 1 },
  deleteConfirm: { gap: 7, paddingTop: 7, paddingBottom: 3, borderTopWidth: 1, borderTopColor: UI.fg(0.07), marginTop: 5 },
  deleteConfirmActions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  confirmGhost: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: UI.fg(0.14) },
  confirmGhostText: { color: UI.text2, fontSize: 12, fontWeight: '600' },
  confirmDanger: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: '#E68181' + '22', borderWidth: 1, borderColor: '#E68181' + '66' },
  confirmDangerText: { color: '#E68181', fontSize: 12, fontWeight: '700' },
  sessionRowTitle: { color: UI.text, fontSize: 12.5 },
  sessionRowMeta: { color: UI.text3, fontSize: 10.5 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  noteInput: {
    flex: 1, minHeight: 36, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 11,
    borderWidth: 1, borderColor: UI.fg(0.14), color: UI.text, fontSize: 12.5,
  },
  noteAdd: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold },
  noteRowItem: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6,
    borderTopWidth: 1, borderTopColor: UI.fg(0.06),
  },
  noteText: { flex: 1, color: UI.text2, fontSize: 12, lineHeight: 17 },
  trimNote: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 6,
  },
  trimNoteText: { flex: 1, color: UI.text3, fontSize: 10.5 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 18, paddingVertical: 4 },
  settingsLink: { paddingVertical: 4 },

  // ── "not ready" banner: names the one thing blocking the person ──
  blockCard: {
    marginHorizontal: 4, marginBottom: 14, padding: 14, borderRadius: 16,
    borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '12', gap: 8,
  },
  blockTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  blockTitle: { color: UI.text, fontSize: 13, fontWeight: '600', letterSpacing: 0.2 },
  blockBody: { color: UI.text2, fontSize: 12.5, lineHeight: 18 },
  blockButton: {
    alignSelf: 'flex-start', marginTop: 2, paddingHorizontal: 13, paddingVertical: 8,
    borderRadius: 11, backgroundColor: UI.gold,
  },
  blockButtonText: { color: UI.bg, fontSize: 12.5, fontWeight: '600' },

  // ── the other door, inside the intro ──
  otherDoor: {
    flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 16, paddingVertical: 11,
    paddingHorizontal: 13, borderRadius: 13, borderWidth: 1, borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.035),
  },
  otherDoorText: { flex: 1, color: UI.text2, fontSize: 12.5 },
  settingsLinkText: { color: UI.text3, fontSize: 11, textDecorationLine: 'underline' },

  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 9, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 22, borderTopWidth: 1, borderTopColor: UI.fg(0.08) },
  input: { flex: 1, minHeight: 42, maxHeight: 120, paddingHorizontal: 13, paddingTop: 11, paddingBottom: 11, borderRadius: 14, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.045), color: UI.text, fontSize: 13.5, lineHeight: 19 },
  sendButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold },
}));
