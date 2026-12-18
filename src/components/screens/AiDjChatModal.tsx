import {DjThreadSearch} from './DjThreadSearch';
import {answerProjection, listOrdinal, publicAnswerSource, recentPublicLists, sameList, type ListUse, type LiveList} from '../../services/ai-dj/catalogueTurn';
import {DjMemoryNotebook} from './DjMemoryNotebook';
import {getDjMemoryOwner,djMemoryOwnerAtCommit} from '../../services/ai-dj/memoryOwner';
import {withoutDjMemorySources} from '../../services/ai-dj/sessions';
import {onAiOffline,sameAiConnection,useAiOnline,useAiOnlineEpoch} from '../../services/net/aiAvailability';
import {requestedMemoryPartition,selectRequestedNotes} from '../../services/ai-dj/requestedMemory';
import {currentListenerProfile,listenerProfileStamp} from '../../services/ai-dj/listenerProfile';
import { djPlayerReading } from '../../services/ai-dj/deviceContext';
import { PlaybackClock } from '../../services/audio/playbackClock';
import {mix as mixColor,withAlpha} from '../../theme/colorMath';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DjConversationList, type HistoryEdit, type HistoryNavigation } from './DjConversationList';
import { forkChat, deleteAiDjSessions } from '../../services/ai-dj/sessionStore';
import { DjSharedMusicReview } from './DjSharedMusicReview';
import { DjSharedSearchResults } from './DjSharedSearchResults';
import { chooseSharedRecording, sharedSearchGroups } from '../../services/ai-dj/catalogueEvidence';
import { makeSharedMusicMessage, readSharedMusicMessage, type SharedMusicDraft } from '../../services/ai-dj/sharedMusic';
import type { IncomingMusicShare } from '../../services/ai-dj/useSharedMusicInbox';
import {DjLocalNoteRecall,type LocalNoteReceipt} from './DjLocalNoteRecall';
import type {ScheduleEditIntent} from '../../services/ai-dj/scheduleEdit';
import {createNoteRecall,rankNoteLookup,type NoteReadReceipt} from '../../services/ai-dj/noteRecall';
import {checkCue,destination,isSeek,lyricCues,type PlayerPlan,type PlayerSnapshot} from '../../services/ai-dj/playerPlan';
import {DjPlayerCue} from './DjPlayerCue';
import {createNextRead,eligibleNext,sameWindow,validNextChoices,type NextWindow,type NextPlan} from '../../services/ai-dj/nextPlan';
import {queueStillLocal,queueSessionKey} from '../../services/ai-dj/nextSession';
import {localActionLabel as receiptText,type LocalAction} from '../../services/ai-dj/localAction';
import {ownedDestination,type AppendCommit,type AppendStatus} from '../../services/ai-dj/playlistAppend';
import {DjNextPlan} from './DjNextPlan';
import {DjToPlaylist} from './DjToPlaylist';
import {findUpcomingOccurrences,type DjQueueOccurrence} from '../../services/ai-dj/queueLookup';
import {aiDjLocalMemoryMode} from '../../services/ai/settings/settingsRepository';
import type {DjMemoryDecision} from '../../services/ai-dj/memoryDecision';
import {ListeningFinder} from '../library/ListeningFinder';
import {JournalDj} from '../library/JournalDj';
import {journalDjAvailable} from '../../services/ai-dj/journalDj';
import {listeningFinderRequest,type ListeningClues} from '../../services/ai-dj/listeningFinder';
import { MusicSchedulePanel, type SchedulePanelBack, type SchedulePanelView } from './MusicSchedulePanel';
import { MusicScheduleHistory } from './MusicScheduleHistory';
import { scheduleHistoryRequest, type ScheduleHistoryPosition, type ScheduleRunReview } from '../../services/ai-dj/scheduleHistory';
import {scheduleProposalPlan} from '../../services/ai-dj/scheduleProposal';
import {DjSearchTray} from './DjSearchTray';
import {scheduleCopy} from '../../services/ai-dj/scheduledTrack';
import {linkScheduleSong,planForPickedSong} from '../../services/ai-dj/scheduleLink';
import { musicScheduleRequest,type MusicSchedulePlan } from '../../services/ai-dj/musicSchedule';
import { chatPlayerAction, type ChatPlayerAction } from '../../services/ai-dj/chatPlayerAction';
import { canCountUpcoming, upcomingTiming, queueTimingReply } from '../../services/playback/queueTiming';
import { PlayerPaneBus, type QueueFocus } from '../../services/ui/playerPaneBus';
import {localMemoryReply,reviewMemoryReply,safeDjVisibleStream} from '../../services/ai-dj/musicMemoryIntent';
import { chatMemoryAction } from '../../services/ai-dj/chatMemoryAction';
import * as Clipboard from 'expo-clipboard';
import { AiDjMessageOptions, DjTurnByline } from './AiDjMessageOptions';
import { canReuseChatText, localChatHits, searchLocalChats, type ChatSearchHit } from '../../services/ai-dj/chatMessageActions';
import {newChatPlaylistReceipt,type ChatPlaylistReceipt} from '../../services/ai-dj/chatPlaylistReceipt';
import {publicCopyDigest,publicCopyRow,savedCopyMatches,type SavedDraftCopy} from '../../services/ai-dj/savedDraftCopy';
import {PLAYLIST_KEY} from '../../services/storage/playlistMutations';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {saveChatPlaylist} from '../../services/ai-dj/chatPlaylistSave';
import { storedChatAtCommit, storedChatStillMatches, verifiedSearchRows } from '../../services/ai-dj/chatLocalRead';
import {HISTORY_CAP} from '../../constants/limits';
import {musicEvidenceHost} from '../../services/ai-dj/musicEvidenceHost';
import {readStoredReplaySource,replaySourceAtCommit} from '../../services/library/replaySource';
import { ListeningDayReplay } from '../library/ListeningDayReplay';
import {rhythmRoute,rhythmStarter} from '../../services/ai-dj/miuRhythm';
import {liveFormat,verifyFormat,observeRhythm} from '../../services/ai-dj/miuRhythmStore';
import {useMiuRhythm} from './useMiuRhythm';
import {getMiuIntroVoice} from '../../services/ai/miuIntroJourney';
import {watchMiuIntro} from '../../services/ai/miuIntroStore';
import { readDjRoles,requireDjRole,onDjRoleChange } from '../../services/ai-dj/roleStore';
import { activeRole,roleRecipient } from '../../services/ai-dj/roles';
import { validDjRoleId } from '../../services/ai-dj/conversationMode';
import { AiDjConversationMode,responseStyleLabel,type RolePreview } from './AiDjConversationMode';
import type { ConversationMode } from '../../services/ai-dj/conversationMode';
import {describeChatDisclosure,type ChatDisclosure} from '../../services/ai-dj/contextDisclosure';
import {parkDjDraft,restoreDjDraft,sameDjDraftLease,type TurnSource,type TypedDjDraft,type DjDraftLease,type ParkedDjDraft} from '../../services/ai-dj/turnDraft';
import {aiDjSetupDoor,type AiSettingsDoor} from '../../services/ai-dj/readiness';
import {DjChatCompanion,DjPresentedAnswer,djSpokenFrame,createDjVisibleStream,useDjStage} from './DjCompanion';
import {DjMiu} from './DjMiu';
import {splitDjExpressions} from '../../services/ai-dj/djExpression';
import {tailIntent,useDjRoomViewport} from './djRoomViewport';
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
  AccessibilityInfo, AppState, Keyboard, Platform, useWindowDimensions,
  ScrollView, Text, TextInput, View,
} from 'react-native';
import { AiDjTimedMix } from './AiDjTimedMix';
import { planAiDjTimedMix, aiDjMixTiming } from '../../services/ai-dj/timedMix';
import { DjMemoryMark, DjToolReceipt, DjGoalProgress, DjQueueTimingCard, DjRecordingComparison, type DjLivePhase, type DjTurnOutcome } from './AiDjChatVisuals';
import {AiDjMixCard} from './AiDjMixCard';
import {DjChatWelcome} from './DjChatWelcome';
import {DjCollaborativeDraft} from './DjCollaborativeDraft';
import {createDraftSelectionCache} from '../../services/ai-dj/draftSelection';
import {requestDjDraftRevision} from '../../services/ai-dj/draftRevision';
import type {AiTransferBinding} from '../../services/ai/contracts/types';
import {unresolvedReply} from './djActivityStatus';
import {newTurnActivity,startTool,finishTool,closeActivity,webTool,type DjTurnActivity} from './djTurnActivity';
import {DjWebRequest} from './DjWebRequest';
import {currentDjWebRequest,subscribeDjWebRequest} from '../../services/ai-dj/djWebSession';
import {captureCatalogueResult,captureCatalogueComparison,eligibleCatalogueResult,retainCatalogueResults,editionKey,type CatalogueEvidence,type CatalogueEvidenceItem,type CatalogueComparison} from '../../services/ai-dj/catalogueEvidence';
import {readCataloguePrefs,cataloguePolicyAtDisplay} from '../../services/ai-dj/catalogueEvidencePolicy';
import { AiDjMarkdown } from './AiDjMarkdown';
import { useHolySic } from '../../context/HolySicContext';
import type { AiErrorCode, AiStreamEvent } from '../../services/ai/contracts/types';
import {
  aiDjAgentActivity,
  prepareAiDjChatContext,
  type AiDjAgentInputV1,
  streamedReplyText,
  type AiDjAgentOutputV1,
  type AiDjAgentProposal,
  type AiDjAgentTurn,
} from '../../services/ai-dj/agent';
import { planAiDjRewind, type AiDjBranchMode } from '../../services/ai-dj/transcriptBranch';
import { createAiDjConfirmationGate, resolveAiDjConfirmedTracks, unqueuedDjEditions, type AiDjConfirmAction } from '../../services/ai-dj/confirmProposal';
import { createLibraryRead, type DjLibraryRead } from '../../services/ai-dj/privateLibrary';
import { affectsPrivateLibrary, readPrivateLibrary } from '../../services/ai-dj/privateLibraryStore';
import { checkAiDjLibraryAccess } from '../../services/ai/appRuntime';
import { aiDjShareableHistory, interruptedDjPair, reusableAiDjCard } from '../../services/ai-dj/sessions';
import {encodeDjGoalCheckpoint,isRetainableDjRecording,restoreDjGoalCheckpoint,type DjGoalCheckpoint} from '../../services/ai-dj/goalCheckpoint';
import { partialGoalForTurn, partialGoalCurrent, remainingGoalLabel, type DjPartialGoal } from '../../services/ai-dj/partialGoal';
import { aiDjQueueGoal } from '../../services/ai-dj/queueGoal';
import { recallAiDjListeningDay, isAiDjDatedRecall } from '../../services/ai-dj/listeningRecall';
import { findAiDjSavedTracks } from '../../services/ai-dj/savedCollection';
import { aiDjAuthorityAtCommit } from '../../services/ai/appRuntime';
import { chatRouteMatches, chatRunAuthority } from '../../services/ai-dj/chatRunOwner';
import { createAiDjMemorySuggestionSession, confirmAiDjMemorySuggestion, isExplicitAiDjMemoryReview, type AiDjMemorySuggestion, type DjNoteIssue } from '../../services/ai-dj/memorySuggestion';
import { AiDjPreviewSwap } from './AiDjPreviewSwap';
import { AiDjMemorySuggestionCard } from './AiDjMemorySuggestionCard';
import {queueWork} from '../../services/playback/queueReplacement';
import type { QueueAppendReceipt } from '../../services/playback/queueAppendReceipt';
import { aiDjRetryMessage, aiDjTurnIsCurrent, openAiDjTurn, type AiDjTurnScope } from '../../services/ai-dj/turnScope';
import { describeAiDjFailure, isSettingsFixableFailure, retryableAiDjFailure } from '../../services/ai/runtime/errors';
import {
  createMemoryNote,
  buildMemoryBlock,
  selectMemoryNotes,
  AI_DJ_MEMORY_BLOCK_MAX_CHARS,
  type AiDjMemoryNote,
} from '../../services/ai-dj/memoryNotes';
import { aiDjStorageCurrent, aiDjStorageVersion, onAiDjErase } from '../../services/ai-dj/erasure';
import { AiDjMemoryConflict, aiDjNotesReadable, aiDjMemoryNotesAtCommit, sameStoredAiDjMemoryNote, loadAiDjMemoryNotes, mutateAiDjMemoryNote, type AiDjNoteMutation } from '../../services/ai-dj/memoryStore';
import { AI_DJ_MEMORY_MAX_NOTE_LENGTH, AI_DJ_MEMORY_MAX_NOTES } from '../../services/ai-dj/memoryNotes';
import {
  AI_DJ_SESSION_MAX_TURNS,
  deriveSessionTitle, normalizeSession,
  createSession,
  listSessions,
  renameSession,
  type AiDjSession,
} from '../../services/ai-dj/sessions';
import { pendingSearchReceipt, type SavedDjActivity } from '../../services/ai-dj/localActivityReceipt';
import { DjArchiveWriteError, loadAiDjSessions, mutateAiDjSession, assertAiDjSessionCurrent, sameAiDjSession, onOtherAiDjSessionWrite, aiDjSessionWritesSupported } from '../../services/ai-dj/sessionStore';
import {
  DEFAULT_CONTEXT_BUDGET,
  describeContextPlan,

} from '../../services/ai-dj/contextPlan';
import { AI_DJ_POLICY_VERSION, aiSettingsRepository, grantAiDjChatPromptConsent, loadAiPlatformSettings, runAiDjAgentTurn } from '../../services/ai/appRuntime';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import { AI_DJ_AGENT_FEATURE_ID } from '../../services/ai-dj/agent';
import { AI_DJ_SEARCH_FEATURE_ID } from '../../services/ai-dj/searchTool';
import {
  aiDjBlockMessage, aiDjCanShareNotes,
  aiDjConversationRequirements,
  checkAiDjReadiness,

  type AiDjReadiness,
} from '../../services/ai-dj/readiness';
import type { Track } from '../../types/music';
import { enabledAiDjCatalogSources,aiDjCatalogueToolStatus } from '../../services/ai-dj/catalogSearch';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';
import { useCheckedKeys } from '../ui/useCheckedKeys';
import { DISPLAY_SERIF } from '../../constants/theme';

type QueueScope = Omit<QueueFocus,'index'>;
type QueueTiming = ReturnType<typeof upcomingTiming> & {variableOrder:boolean};
type QueueTimingEvidence = { authority:string; scope:QueueScope; timing:QueueTiming };
type QueueEvidence = {
  authority:string;
  scope:QueueScope;
  matches:readonly {row:DjQueueOccurrence; index:number}[];
};
interface ChatEntry {
  readonly libraryExpired?:boolean;
  readonly libraryRead?:DjLibraryRead; // Ephemeral; never a storage or provider field.
  readonly nextPlan?:NextPlan;
  readonly playerPlan?:PlayerPlan & {readonly previewAlbum?:string};
  readonly localAction?:LocalAction;
  readonly queueEvidence?:QueueEvidence;
  readonly queueTimingEvidence?:QueueTimingEvidence;
  readonly partialGoal?:DjPartialGoal;
  readonly noteLookup?:LocalNoteReceipt; // Run-local references only; not replayed as model context.
  readonly taskOutcome?:DjTurnOutcome;
  readonly localActivity?:SavedDjActivity;
  // In-memory host receipt, never a provider claim or an extra transcript message.
  readonly reviewedNoteSaved?:true;
  readonly reviewedSource?:AiDjMemoryNote; // UI only: invalidate this chip when its revision changes.
  readonly semanticReceipt?:{row:AiDjMemoryNote;previous?:AiDjMemoryNote;version:number}|'undone'|'changed';
  readonly playlistReceipt?:ChatPlaylistReceipt;
  readonly copyExpired?:true; readonly copyProof?:SavedDraftCopy; // Run-local; not serialized or provided to the DJ.
  readonly queueReceipt?: QueueAppendReceipt;
  readonly delivery?: 'unconfirmed';
  readonly interrupted?: true;
  readonly interruptedRecipient?: string;
  readonly messageOnly?:true;
  readonly fromFile?:true;
  readonly scopeVersion?: 1;
  readonly privateScopes?: AiDjAgentTurn['privateScopes'];
  readonly privateRecipient?: string;
  /** Time is ambient context, not a tool. Reuse prose only with the same grant and recipient. */
  readonly roleStamp?: string;
  readonly rolePreview?: RolePreview;
  readonly clockRecipient?: string;
  readonly profileStamp?: string;
  readonly hasPlaybackStatus?:true;
  readonly trace?: DjTurnActivity;
  readonly fromSharedMusic?: boolean; // Keep confirmation checks when live results are retired.
  readonly catalogueEvidence?: CatalogueEvidence; // Live only; never serialized or forwarded as transcript.
  readonly dayEvidence?: {authority:string;date:string; playCount:number; countExact:boolean; sample:readonly string[]};
  readonly suggestion?: AiDjMemorySuggestion;
  /** On-device only. Not a progress/success receipt, never from provider data. */
  readonly localNotesDoor?:true;
  readonly scheduleEdit?:ScheduleEditIntent;
  readonly scheduleProposal?:MusicSchedulePlan;
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly proposal?: AiDjAgentProposal;
  readonly pickerCandidates?: readonly Track[];
  readonly pickerRecipient?: string;
  readonly pickerAuthority?: string;
  readonly initiallyEditing?:true;
  readonly originalUniqueArtists?: boolean;
}

let seq = 0;
const nextId = () => `chat-${++seq}`;
const restoreEntry = (turn:AiDjSession['turns'][number]):ChatEntry => ({
  ...turn,id:nextId(),
  ...(turn.localActivity?{trace:turn.localActivity}:{}),
  ...(turn.delivery?{taskOutcome:'unconfirmed' as const}:{}),
});
function publishedReply(checkpoint:string){
  return safeDjVisibleStream(streamedReplyText(checkpoint)).slice(0,3800).replace(/[\uD800-\uDBFF]$/,'').trimEnd();
}
function liveDraftAuthority(settings:Awaited<ReturnType<typeof aiSettingsRepository.load>>,
  config:Awaited<ReturnType<typeof customProviderConfigRepository.load>>){
  const current=aiDjAuthorityAtCommit(settings,config);
  if(Platform.OS==='web')try{
    const prefs=JSON.parse(window.localStorage.getItem('@holysic/preferences_v1')??'{}');
    if(!prefs||typeof prefs!=='object'||Array.isArray(prefs)||(prefs.guestMode!==undefined&&prefs.guestMode!==false))return;
  }catch{return;}
  // Preparing text needn't have prompt consent. Restoring it must have the
  // same endpoint and exact consent/context revision as when it was parked.
  return current.config?.baseUrl&&current.settings.masterEnabled&&current.settings.enabledFeatureIds.includes('ai-dj-agent')
    ? JSON.stringify([chatRunAuthority(current.settings,current.config),current.settings.context??DEFAULT_CONTEXT_BUDGET])
    : undefined;
}

async function readDraftPolicy(){
  const config=await customProviderConfigRepository.load(true);
  const settings=await aiSettingsRepository.load(true);
  return [settings,config] as const;
}
function retireIneligibleSearches(entries:ChatEntry[],sources:readonly string[],blocked:(track:Track)=>boolean){
  let changed=false;
  const next=entries.map(e=>{
    const receipt=retainCatalogueResults(e.catalogueEvidence,sources,blocked);
    if(receipt===e.catalogueEvidence)return e;
    changed=true;return {...e,catalogueEvidence:receipt};
  });
  return changed?next:entries;
}

export const AiDjChatModal: React.FC<{
  pickedItem?: AiDjPickedItem;
  incomingMusicShare?:IncomingMusicShare;
  dismissMusicShare:(id:number)=>void;
  clearPickedItem:()=>void;
  visible: boolean;
  onBusyChange?:(busy:boolean)=>void;
  onClose: () => void;
  /** Opens AI & Privacy, on the page that can actually fix the problem. */
  onOpenSettings: (door?:AiSettingsDoor) => void;
  /** Opens the composer — the other half of the same feature, one tap away. */
  mixStatus: string;
  onOpenWorkbench: () => void;
  onOpenComposer: () => void;
}> = ({ pickedItem,incomingMusicShare,dismissMusicShare,clearPickedItem,visible, onBusyChange, onClose, onOpenSettings, mixStatus, onOpenWorkbench, onOpenComposer }) => {
  const {
    prefs, activeTab, currentTrack, isPlaying, isBuffering, durationSec, queue, queueIndex, shuffle, repeatMode, likedTracks, playlists, history: listeningEvents, playTrack,
    queuePlaybackToken, playerControlState, lyrics, isLoadingLyrics, lyricsOffsetSec, seekTo, setSleepTimer, applyDjOrder, appendReviewedQueue, readQueueAppendReceipt, setIsPlayerOpen,
    searchAiDjCatalog, isBlocked, inspectDjPlaylist, isOnline, downloads, ambient,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const latestPrefs=useRef(prefs);
  latestPrefs.current=prefs;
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
  const retireLibraryRead=useCallback((read:DjLibraryRead)=>{
    if(!read.stale)return;
    setEntries(rows=>rows.some(e=>e.libraryRead===read&&!e.libraryExpired)
      ? rows.map(e=>e.libraryRead===read?{...e,libraryExpired:true,proposal:undefined,pickerCandidates:undefined,partialGoal:undefined}:e)
      : rows);
  },[]);
  useEffect(()=>{
    const leases=entries.flatMap(e=>e.libraryRead&&!e.libraryExpired?[e.libraryRead]:[]);
    if(!leases.length)return;
    const verify=()=>{for(const l of leases)void l.verify().catch(()=>retireLibraryRead(l));};
    const changed=(e:StorageEvent)=>{if(affectsPrivateLibrary(e.key))verify();};
    verify();
    const app=AppState.addEventListener('change',s=>{if(s==='active')verify();});
    if(Platform.OS==='web')window.addEventListener('storage',changed);
    return ()=>{app.remove();if(Platform.OS==='web')window.removeEventListener('storage',changed);};
  },[entries,likedTracks,playlists,isBlocked,visible,retireLibraryRead]);
  /** Every conversation, newest first; the one on screen is `sessionId`. */
  useEffect(()=>{setEntries(es=>retireIneligibleSearches(es,sources,isBlocked));},[sources,isBlocked,prefs.blacklist]);
  const [sessions, setSessions] = useState<readonly AiDjSession[]>([]);
  const [sessionId, setSessionId] = useState<string>(() => createSession().id);
  const [receiptLibrary,setReceiptLibrary]=useState<string>();
  const [receiptHint,setReceiptHint]=useState<{id:string;text:string}>();
  const receiptInspections=useRef(0);
  const suggestionSession = useMemo(() => createAiDjMemorySuggestionSession(), [sessionId]);
  const latestMusic = useRef({ likedTracks, playlists, listeningEvents, isBlocked, queue, queueIndex, currentTrack, isOnline, downloads, shuffle, repeatMode, isPlaying, isBuffering, durationSec, token:queuePlaybackToken() });
  latestMusic.current = { likedTracks, playlists, listeningEvents, isBlocked, queue, queueIndex, currentTrack, isOnline, downloads, shuffle, repeatMode, isPlaying, isBuffering, durationSec, token:queuePlaybackToken() };
  // A mode toggle or another tab changing the saved queue permanently retires a preview,
  // even if the display later returns to the same settings.
  const modeStamp=useRef({shuffle,repeatMode,isOnline,epoch:0});
  if(shuffle!==modeStamp.current.shuffle||repeatMode!==modeStamp.current.repeatMode||isOnline!==modeStamp.current.isOnline)
    modeStamp.current={shuffle,repeatMode,isOnline,epoch:modeStamp.current.epoch+1};
  const nextWindow=():NextWindow=>{
    const m=latestMusic.current;
    return {queue:m.queue,index:m.currentTrack?m.queueIndex:-1,token:queuePlaybackToken(),
      epoch:modeStamp.current.epoch,ordered:!m.shuffle&&m.repeatMode==='OFF'};
  };
  const activeLyrics=useRef({lyrics,isLoadingLyrics,lyricsOffsetSec});
  activeLyrics.current={lyrics,isLoadingLyrics,lyricsOffsetSec};
  const cueMatches=(phrase:string,duration?:number,occurrence?:number)=>{
    const current=activeLyrics.current;
    return lyricCues(current.isLoadingLyrics?null:current.lyrics,latestMusic.current.currentTrack?.id,current.lyricsOffsetSec,duration,phrase,occurrence);
  };
  const playerSnapshot=():PlayerSnapshot|undefined=>{
    const m=latestMusic.current,t=m.currentTrack,control=playerControlState();
    if(!control||!m.isOnline||!t||m.token!==queuePlaybackToken()||m.isBlocked(t))return;
    return {title:t.title,artist:t.artist,timer:control.timer,stamp:control.stamp+':'+modeStamp.current.epoch,
      reading:djPlayerReading({isPlaying:m.isPlaying,isBuffering:m.isBuffering,isLive:t.isLive,
        durationSec:m.durationSec,trackDurationSec:t.durationEstimated?0:t.durationSec,positionSec:PlaybackClock.get()})};
  };
  const nextEligible=(blocked=latestMusic.current.isBlocked)=>(t:Track)=>{
    const m=latestMusic.current;
    return !blocked(t)&&!m.isBlocked(t)&&canCountUpcoming(t,m.isOnline,m.downloads);
  };
  const localWindow=(w:NextWindow)=>Platform.OS!=='web'||!latestPrefs.current.resumeQueue||queueStillLocal(w);
  const [,bumpQueueEpoch]=useState(0);
  useEffect(()=>{
    if(Platform.OS!=='web'||typeof window==='undefined')return;
    const changed=(e:StorageEvent)=>{
      if(e.key!==null&&e.key!==queueSessionKey)return;
      if(!e.newValue||!localWindow(nextWindow())){
        ++modeStamp.current.epoch;
        bumpQueueEpoch(n=>n+1);
      }
    };
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);
  // Read by `persist` instead of closing over `sessionId`: a conversation deleted and then written
  // to again must stay deleted, and a stale closure is how it came back.
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const [historyQuery, setHistoryQuery] = useState('');
  const [rolePreview,setRolePreview]=useState<RolePreview>();
  const [panel,setPanel]=useState<'find'|'history'|'memory'|'schedules'|'schedule-history'|'listening-finder'|'style'|'shared-music'|'journal'|null>(null);
  const journalScroll=useRef<ScrollView>(null);
  const journalBase=useRef<AiDjSession|undefined>(undefined);
  const [scheduleProposal,setScheduleProposal]=useState<MusicSchedulePlan>();
  const [scheduleEdit,setScheduleEdit]=useState<ScheduleEditIntent>();
  const [scheduleRequest,setScheduleRequest]=useState('');
  const scheduleBack=useRef<SchedulePanelBack>(null),historyBack=useRef<()=>void>(null);
  const [scheduleView,setScheduleView]=useState<SchedulePanelView>('schedules');
  const [scheduleHistory,setScheduleHistory]=useState<ScheduleHistoryPosition>({query:{range:'week'}});
  const [scheduleRunReview,setScheduleRunReview]=useState<ScheduleRunReview>();
  useEffect(()=>{if(panel!=='schedules'||!visible)setScheduleRunReview(undefined);},[panel,visible]);
  const historyOpen=panel==='history',memoryOpen=panel==='memory';
  const [notes, setNotes] = useState<readonly AiDjMemoryNote[]>([]);
  const noteWriteBusy = useRef(false);
  const [noteDraft, setNoteDraft] = useState('');
  const noteInput=useRef<TextInput>(null);
  const notePanel=useRef<ScrollView>(null);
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
      void verifiedSearchRows(listedSessions).then(async rows=>{
        const hits=await searchLocalChats(rows,historyQuery,()=>live);
        if(!live)return;
        // A rewind may have landed while a long search yielded to the keyboard.
        const current=new Set(await verifiedSearchRows(hits.map(h=>h.session)));
        if(live)setCheckedSearch({query:historyQuery,rows:listedSessions,hits:hits.filter(h=>current.has(h.session))});
      })
        .catch(()=>{if(live)setCheckedSearch({query:historyQuery,rows:listedSessions,hits:[],failed:true});});
    },100);
    return ()=>{live=false;clearTimeout(timer);};
  },[historyQuery,listedSessions,historyOpen,visible,searchRefresh]);
  const verifiedSearch=checkedSearch?.query===historyQuery&&checkedSearch?.rows===listedSessions?checkedSearch:undefined;
  const matchingSessions=useMemo(()=>!visible||!historyOpen?[]:historyQuery.trim()
    ? verifiedSearch?.hits??[]:localChatHits(listedSessions,''),[visible,historyOpen,historyQuery,verifiedSearch,listedSessions]);
  const searchState=useRef({query:historyQuery,shown:visible&&historyOpen});
  searchState.current={query:historyQuery,shown:visible&&historyOpen};
  const [anchor,setAnchor]=useState<string>();
  const [anchorPass,setAnchorPass]=useState(0);
  const anchoredRow=useRef<View>(null);
  const pendingAnchor=useRef<string|undefined>(undefined);
  // Keep absolute indices for copy/edit/rewind and checkpoint ownership. Only a
  // display slice is mounted; no window is ever persisted as a shorter transcript.
  const pageSize=32;
  const [page,setPage]=useState<{owner:string;start:number;end:number;align?:'start'|'end'}>();
  const readingPage=page?.owner===sessionId && page.start<entries.length?page:undefined;
  const pageEnd=Math.min(readingPage?.end??entries.length,entries.length);
  // Leave a display slot for the reply when the tail is a question. The live
  // reply can settle without unmounting the row somebody is reading at the top.
  const tailReserve=entries.at(-1)?.role==='user'?1:0;
  const pageStart=readingPage?.start??Math.max(0,pageEnd-pageSize+tailReserve);
  const hasNewer=pageEnd<entries.length;
  const menuFocus=useRef<(()=>void)|undefined>(undefined);
  const [hydrated, setHydrated] = useState(false);
  const initialized=useRef(false);
  const [noteLine, setNoteLine] = useState('');
  /** This local plan is not proof of delivery; do not persist it with the conversation. */
  const [lastContext, setLastContext] = useState<(ChatDisclosure & {selectedNotes?:readonly AiDjMemoryNote[];selectedAt?:number;windowNote?:string})|null>(null);
  /** Memory leaves the device only when the person turns this on, and it is theirs to turn off. */
  const [shareRequested,setShareRequested]=useState(false);
  const [shareMemory, setShareMemory] = useState(false);
  const online=useAiOnline(), link=useAiOnlineEpoch();
  // Text and its contextual exclusions commit together, including after an
  // asynchronous history verification. Never render restored text at default scope.
  const [composer,setComposer]=useState<{draft:string;messageOnly:boolean;omittedSources:ReadonlySet<TurnSource>}>(()=>({
    draft:'',messageOnly:false,omittedSources:new Set(),
  }));
  const {draft,messageOnly,omittedSources}=composer;
  const setDraftText=useCallback((next:React.SetStateAction<string>)=>setComposer(previous=>{
    const draft=typeof next==='function'?next(previous.draft):next;
    return draft===previous.draft?previous:{...previous,draft};
  }),[]);
  const setMessageOnly=useCallback((messageOnly:boolean)=>setComposer(previous=>previous.messageOnly===messageOnly?
    previous:{...previous,messageOnly}),[]);
  const setOmittedSources=useCallback((next:React.SetStateAction<ReadonlySet<TurnSource>>)=>setComposer(previous=>{
    const omittedSources=typeof next==='function'?next(previous.omittedSources):next;
    return omittedSources===previous.omittedSources?previous:{...previous,omittedSources};
  }),[]);
  const resetTurnBoundary=useCallback(()=>setComposer(previous=>!previous.messageOnly&&!previous.omittedSources.size?
    previous:{...previous,messageOnly:false,omittedSources:new Set()}),[]);
  const typed=useRef<TypedDjDraft|undefined>(undefined);
  // Copying a message, tool retries and generated/editor text never inherit
  // the provenance of a manually typed draft, even if their text is identical.
  const setDraft=useCallback((next:React.SetStateAction<string>)=>{typed.current=undefined;setDraftText(next);},[]);
  const {row:rhythm}=useMiuRhythm(visible&&online);
  // Provenance is the on-screen action, never keyword detection on chat text.
  // Editing, switching chats, a failed request or an inaccessible reply discards it.
  const followUp=useRef<{session:string;anchor:string;text:string;choice:'brief'|'depth'}|undefined>(undefined);
  useEffect(()=>{followUp.current=undefined;},[sessionId,visible]);
  const [contextOpen,setContextOpen]=useState(false),[sourceOptions,setSourceOptions]=useState(false);
  useEffect(()=>{if(!contextOpen)setSourceOptions(false);},[contextOpen]);
  const contextButton=useRef<View>(null), historyButton=useRef<View>(null);
  const exceptionButton=useRef<View>(null),scopeEntryButton=useRef<View>(null);
  const backToException=useRef(false);
  const scopeFocus=useRef<'entry'|'exception'|'menu'|undefined>(undefined);
  const sourceKeys=useCheckedKeys();
  const closeContext=()=>{
    const fromException=backToException.current;
    backToException.current=false;
    if(Platform.OS==='web')scopeFocus.current=fromException?'exception':'menu';
    else requestAnimationFrame(()=>(fromException?exceptionButton.current??contextButton.current:contextButton.current)?.focus());
    setContextOpen(false);
  };
  const openScopeException=()=>{
    backToException.current=true;
    if(Platform.OS==='web')scopeFocus.current='entry';
    setContextOpen(true);setSourceOptions(!messageOnly);
  };
  React.useLayoutEffect(()=>{
    if(Platform.OS!=='web')return;
    if(!visible||panel||pickedItem){scopeFocus.current=undefined;return;}
    const target=scopeFocus.current;
    if(!target||(target==='entry')!==contextOpen)return;
    // Restoring from a one-turn exception mounts either the Sources button or
    // the message-only toggle. Wait for that ref, not an arbitrary frame.
    scopeFocus.current=undefined;
    (target==='entry'?scopeEntryButton.current??contextButton.current:
      target==='exception'?exceptionButton.current??contextButton.current:contextButton.current)?.focus();
  },[contextOpen,visible,panel,pickedItem]);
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
  // Announce only a newly committed auto note, never a hydrated/reopened receipt.
  const [autoAnnouncement,setAutoAnnouncement]=useState('');
  useEffect(()=>{if(!visible||panel)setAutoAnnouncement('');},[visible,panel]);
  const [shareDraft,setShareDraft]=useState<(SharedMusicDraft & {id?:number})>();
  const openedShare=useRef<number|undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(()=>{onBusyChange?.(busy);},[busy,onBusyChange]);
  const [livePhase,setLivePhase]=useState<DjLivePhase>('preparing');
  // Only already presented words may survive a loss of connectivity. The raw buffer
  // can include an incomplete tool call or text that has never been shown.
  type DroppedReply={owner:AbortController;text:string};
  const disconnectText=useRef<DroppedReply|undefined>(undefined);
  const explicitlyStopped=useRef<AbortController|null>(null);
  const [liveActivity,setLiveActivity]=useState<DjTurnActivity>(newTurnActivity);
  const [publicSummary,setPublicSummary]=useState('');

  /** Raw provider deltas: the JSON envelope, not the sentence. */
  const stream=useMemo(()=>createDjVisibleStream(),[]);
  const {performance:djStage,animate:miuMotion,mascot}=useDjStage(visible&&!panel,
    !ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off',sessionId);
  useEffect(()=>{stream.show(visible&&!panel);return ()=>stream.show(false);},[stream,visible,panel]);
  useEffect(()=>()=>stream.clear(),[stream]);
  type ErrorAnchor={session:string;entry:string};
  const [errorNotice,setErrorNotice]=useState<{text:string;anchor?:ErrorAnchor}>({text:''});
  const error=errorNotice.text;
  const setError=useCallback((text:string,anchor?:ErrorAnchor)=>{
    setErrorNotice(previous=>previous.text===text&&!previous.anchor&&!anchor?previous:{text,anchor});
  },[]);
  /** When the last error is fixed in settings, the error line offers a button to go there. */
  const [errorFix, setErrorFix] = useState(false);
  const failureDoor=useRef<AiSettingsDoor>('privacy');
  /** One line about the last finished turn: how many lookups it took. */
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
  useEffect(()=>{
    if(!visible || !incomingMusicShare || openedShare.current===incomingMusicShare.id ||
      busy || panel || pickedItem || shareDraft || branchBusy || !hydrated)return;
    openedShare.current=incomingMusicShare.id;
    Keyboard.dismiss();
    setError('');
    setShareDraft(incomingMusicShare);
    setPanel('shared-music');
  },[visible,incomingMusicShare,busy,panel,pickedItem,shareDraft,branchBusy,hydrated]);
  // Only revisit a real shared turn. No permanent attachment button or clipboard scan.
  const openShareReview=(text:string)=>{
    if (!text || shareDraft) return;
    setContextOpen(false);
    setError('');
    setShareDraft(old=>old??{text,trimmed:false,omitted:false});
    setPanel('shared-music');
  };
  const discardSharedDraft=()=>{
    if(shareDraft?.id!==undefined)dismissMusicShare(shareDraft.id);
    setShareDraft(undefined);setPanel(null);
  };
  const [chatRecipient,setChatRecipient]=useState<string>();
  const [resumeRoute,setResumeRoute]=useState<string>();
  const [granting,setGranting]=useState(false), grantingRef=useRef(false);
  const [grantLine,setGrantLine]=useState('');
  const [readiness, setReadiness] = useState<AiDjReadiness | null>(null);

  const controller = useRef<AbortController | null>(null);
  const checkActiveAuthority=useRef<null|(()=>Promise<void>)>(null);
  const scroll = useRef<ScrollView>(null);
  const historyNavigation = useRef<HistoryNavigation>(null);
  const [historyManaging, setHistoryManaging] = useState(false);

  const sessionWritable=aiDjSessionWritesSupported();
  const notesVersion = aiDjStorageVersion('notes');
  const sessionsVersion = aiDjStorageVersion('sessions');
  // Opening the panel is a fresh local read. No model request, and no replacing an edit's base.
  useEffect(() => {
    if (!memoryOpen || !visible) return;
    function refresh(){
      const ticket=++noteRefresh.current;
      void loadAiDjMemoryNotes().then(live=>{if(ticket===noteRefresh.current&&!noteWriteBusy.current)setNotes(live);});
    }
    const changed=(e:StorageEvent)=>{if(!e.key||e.key.startsWith('@holysic/ai/ai_dj_memory_v1'))refresh();};
    refresh();
    if(Platform.OS==='web')window.addEventListener('storage',changed);
    return ()=>{++noteRefresh.current;if(Platform.OS==='web')window.removeEventListener('storage',changed);};
  }, [visible, memoryOpen]);
  // A verified save is historical, not a live Undo capability after the user
  // edits, forgets, expires or replaces the exact note. Do not keep its text.
  useEffect(()=>{
    setEntries(rows=>{
      const current=new Map(notes.map(n=>[n.id,n]));
      let changed=false;
      const next=rows.map(e=>{
        const row=e.reviewedSource??(typeof e.semanticReceipt==='object'?e.semanticReceipt.row:undefined);
        if(!row)return e;
        const at=current.get(row.id);
        if(at&&sameStoredAiDjMemoryNote(row,at))return e;
        changed=true;
        return {...e,reviewedNoteSaved:undefined,reviewedSource:undefined,semanticReceipt:undefined};
      });
      return changed?next:rows;
    });
  },[notes]);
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
          : error.reason === 'full' ? (vi ? 'Đã đủ 200 ghi chú. Hãy xoá bớt một ghi chú trước.' : 'Your 200 notes are full. Delete one first.')
          : error.reason === 'invalid' ? (vi ? 'Nội dung ghi chú không hợp lệ.' : 'This note is not valid.')
          : (vi ? 'Ghi chú đã thay đổi ở nơi khác. Chưa áp dụng thao tác của bạn.' : 'Notes changed elsewhere. Your change was not applied.'));
      } else setNoteLine(vi ? 'Không đọc hoặc lưu được ghi chú trên máy. Chưa xác nhận thay đổi; hãy thử lại.' : 'Could not read or save the note. No change was confirmed; try again.');
      return false;
    } finally { noteWriteBusy.current = false; setNoteSaving(false); }
  };

  // The revision paired with the visible transcript. Never advance this from a cached full list.
  const activeBase = useRef<AiDjSession|undefined>(undefined);
  // Unsent typing stays in this mounted Chat. Park the text and the two
  // *negative* context controls as one object, never rebind an attachment,
  // replay ticket, imported passage or generated suggestion.
  const parked=useMemo(()=>new Map<string,ParkedDjDraft<AiDjSession>>(),[]);
  const withdrawn=useMemo(()=>new Set<string>(),[]);
  const [draftAuthority,setDraftAuthority]=useState<string>();
  const listenerCanPark=!('guestMode' in prefs)||prefs.guestMode===false;
  const draftLease=useMemo<DjDraftLease|undefined>(()=>draftAuthority&&listenerCanPark?
    {authority:draftAuthority,connection:link,sessions:sessionsVersion,notes:notesVersion}:undefined,
    [draftAuthority,listenerCanPark,link,sessionsVersion,notesVersion]);
  const draftLeaseAt=useRef(draftLease);draftLeaseAt.current=draftLease;
  const manualDraft=!!(draft.trim()&&typed.current?.text===draft&&!busy&&!branchBusy&&!pickedItem&&!shareDraft&&!editPending);
  const park=useCallback((lease:DjDraftLease|undefined)=>{
    const base=activeBase.current;
    if(base&&manualDraft&&!retryable.current&&!followUp.current){
      const saved=parkDjDraft(base,draft,typed.current,lease,messageOnly,omittedSources);
      if(saved){parked.set(base.id,saved);withdrawn.delete(base.id);}
      else withdrawn.add(base.id);
    }
    typed.current=undefined;
  },[manualDraft,draft,messageOnly,omittedSources,parked,withdrawn]);
  const withdrawParked=useCallback(()=>{
    for(const id of parked.keys())withdrawn.add(id);
    parked.clear();
  },[parked,withdrawn]);
  useEffect(()=>{
    // Full grant identity (not just model name), and both erasure epochs.
    for(const [id,saved] of parked)if(!sameDjDraftLease(saved.lease,draftLease)){
      parked.delete(id);withdrawn.add(id);
    }
  },[draftLease,parked,withdrawn]);
  useEffect(()=>{
    // A primary write can replace text without changing id or revision.
    if(!parked.size&&!withdrawn.size)return;
    const live=new Map(sessions.map(s=>[s.id,s]));
    for(const [id,saved] of parked)if(!sameAiDjSession(saved.base,live.get(id))){
      parked.delete(id);if(live.has(id))withdrawn.add(id);
    }
    for(const id of withdrawn)if(!live.has(id))withdrawn.delete(id);
  },[sessions,parked,withdrawn]);
  const historyPick=useRef<object|undefined>(undefined);

  const actionLock=useRef(false);
  const modeWriting=useRef(false);
  const reconcileRef=useRef<()=>Promise<void>>(async()=>{});
  const persist = useCallback(async(next:ChatEntry[], base:AiDjSession|undefined, id:string,goalCheckpoint?:DjGoalCheckpoint,goalExhausted=false)=>{
    const normalized=normalizeSession({...(base??{...createSession(),id}),goalCheckpoint,goalExhausted,turns:next,
      title:base&&!base.turns.length&&[deriveSessionTitle([],true),deriveSessionTitle([],false)].includes(base.title) ? deriveSessionTitle(next,vi) : base?.title || deriveSessionTitle(next,vi),updatedAt:Date.now()})!;
    if(normalized.turns.length!==next.length)throw new Error('Incomplete transcript');
    const saved=await mutateAiDjSession(id,base,normalized,sessionsVersion);
    const row=saved.find(x=>x.id===id)!;
    if(sessionIdRef.current===id) activeBase.current=row;
    setSessions(saved); return row;
  },[vi,sessionsVersion]);

  const following=useRef(true),previousOffset=useRef(0),frame=useRef<number|undefined>(undefined);
  const [away,setAway]=useState(false);
  const pageMotion=useRef(false),previousHeight=useRef(0),previousViewport=useRef(0);
  const viewportWidth=useRef(0),resizeFocusOffset=useRef<number|undefined>(undefined);
  const dragging=useRef(false);
  useEffect(()=>{dragging.current=false;},[visible,panel,sessionId]);
  // A taller finished bubble can mean that the listener is looking *inside* an old
  // result. Keep their reading position instead of chasing every disclosure to the end.
  // Opening a menu or search in landscape can put its choices below the fold.
  // Reveal the first choices. Never jump to the tail of a long
  // message or fight a drag/new session while native measurements resolve.
  const revealReadingTarget=useCallback((row:View)=>{
    const transcript=scroll.current,owner=sessionIdRef.current,start=previousOffset.current;
    transcript?.getNativeScrollRef()?.measureInWindow((_,top,__,height)=>{
      if(!row.measureInWindow)return;
      row.measureInWindow((_,y,__,h)=>{
        if(dragging.current||!height||!h||y<top||y>top+height+120||scroll.current!==transcript||
          !branchVisible.current||owner!==sessionIdRef.current||Math.abs(previousOffset.current-start)>2)return;
        const delta=y+Math.min(h,height*.65)+10-(top+height);
        if(delta>0)transcript.scrollTo({y:start+delta,animated:false});
      });
    });
  },[]);
  const measuredTail=useRef('');
  const inspectingProgress=useRef(false);
  const inspectProgress=useCallback((open:boolean)=>{inspectingProgress.current=open;},[]);
  useEffect(()=>{if(!visible||!busy)inspectingProgress.current=false;},[visible,busy]);
  useEffect(()=>{if(!visible)measuredTail.current='';},[visible]);
  const follow=useCallback((yes:boolean)=>{
    if(following.current!==yes){following.current=yes;setAway(!yes);}
  },[]);
  useEffect(()=>{
    if(Platform.OS!=='web'||!visible||panel)return;
    const node=scroll.current?.getScrollableNode() as HTMLElement|undefined;
    if(!node?.addEventListener)return;
    // Wheel fires before scroll. Fence a stream frame that was already
    // queued while the browser was still at the bottom. Never consume input
    // (Ctrl-wheel is zoom), or claim an upward scroll at an immovable top.
    const wheel=(event:WheelEvent)=>{
      if(event.deltaY<0&&!event.ctrlKey&&node.scrollTop>0.5)follow(false);
    };
    node.addEventListener('wheel',wheel,{passive:true});
    // Tabbing onto a link may not scroll at all if it is already visible.
    // Focus there is still reading intent; a later SSE delta must not pull
    // that focused link off screen. The composer and modal controls are outside.
    const focus=()=>{if(busy)follow(false);};
    node.addEventListener('focusin',focus);
    return ()=>{
      node.removeEventListener('wheel',wheel);
      node.removeEventListener('focusin',focus);
    };
  },[visible,panel,busy,follow]);
  const scrollToEnd = useCallback(() => {
    if(dragging.current||!following.current||!branchVisible.current||frame.current!==undefined)return;
    frame.current=requestAnimationFrame(()=>{frame.current=undefined;if(!dragging.current&&following.current&&branchVisible.current)scroll.current?.scrollToEnd({animated:false});});
  }, []);
  useEffect(()=>()=>{if(frame.current!==undefined)cancelAnimationFrame(frame.current);},[]);
  const latest=()=>{dragging.current=false;pageMotion.current=false;previousOffset.current=0;setPage(undefined);setAnchor(undefined);pendingAnchor.current=undefined;follow(true);scrollToEnd();};
  const turnPage=(direction:'older'|'newer')=>{
    const older=direction==='older';
    const start=older?Math.max(0,pageStart-pageSize):pageEnd;
    const end=older?pageStart:Math.min(entries.length,start+pageSize);
    if(start>=end)return;
    setAnchor(undefined);pendingAnchor.current=undefined;follow(false);setBranchMenu(null);
    pageMotion.current=true;setPage({owner:sessionId,start,end,align:older?'end':'start'});
  };
  useEffect(()=>{
    if(!readingPage?.align)return;
    pageMotion.current=true;
    // Ignore the old page's final scroll event. Otherwise tapping “later” at
    // the bottom can jump straight to the end and skip the newly shown rows.
    let id=requestAnimationFrame(()=>{
      if(branchVisible.current&&!following.current&&readingPage.owner===sessionIdRef.current){
        if(readingPage.align==='end')scroll.current?.scrollToEnd({animated:false});
        else scroll.current?.scrollTo({y:0,animated:false});
      }
      id=requestAnimationFrame(()=>{pageMotion.current=false;});
    });
    return ()=>{cancelAnimationFrame(id);pageMotion.current=false;};
  },[readingPage]);
  // Closing the sheet and visiting Settings can both remount the native scroller.
  // Only return to the same displayed prefix. An answer completing in the
  // background can change the revision, but must not pull a reader off that page.
  const readingPlace=useRef<{owner:string;first:string;y:number} | null>(null);
  const firstRow=entries[pageStart]?.id;
  const rememberPlace=()=>{
    readingPlace.current=following.current||!firstRow ? null : {
      owner:sessionId,first:firstRow,y:previousOffset.current,
    };
    Keyboard.dismiss();
  };
  const closeChat=()=>{rememberPlace();onClose();};
  const openChatSettings=(door?:AiSettingsDoor)=>{rememberPlace();onOpenSettings(door);};
  useEffect(()=>{
    if(!visible||panel||!readingPlace.current)return;
    const frame=requestAnimationFrame(()=>{
      const mark=readingPlace.current;readingPlace.current=null;
      if(mark&&mark.owner===sessionIdRef.current&&mark.first===firstRow&&!dragging.current&&!following.current){
        previousOffset.current=mark.y;
        scroll.current?.scrollTo({y:mark.y,animated:false});
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[visible,panel,firstRow]);

  /**
   * Close the running turn for good.
   *
   * Called whenever the transcript it writes into stops existing: another conversation is opened, a
   * the active transcript is deleted or replaced; hiding its sheet is not cancellation. Aborting is only half of it — the
   * handler still runs its `finally`, and the scope is what stops it from touching this screen.
   */
  const abandonTurn = useCallback(() => {
    setResumeTicket(null);setContextOpen(false);resetTurnBoundary();checkActiveAuthority.current=null;
    // A reopened transcript excerpt belongs to that transcript. A new external
    // import remains independent until its own explicit review or dismissal.
    setShareDraft(previous=>previous?.id===undefined?undefined:previous);
    turnScope.current = null;disconnectText.current=undefined;
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setPublicSummary('');
    stream.clear();djStage.clear();
    setNoteLine('');
    setLastContext(null);
  }, []);

  const openSession = useCallback((session: AiDjSession, matchedIndex?:number,lease?:DjDraftLease) => {
    if (branchTicket.current || actionLock.current) return;
    const same = session.id===sessionIdRef.current && sameAiDjSession(activeBase.current,session);
    if(turnScope.current&&!same){
      setHistoryNotice(vi?'DJ đang làm việc trong hội thoại hiện tại. Bấm Dừng trước khi chuyển cuộc.':'The DJ is working in the current chat. Stop it before switching.');
      return;
    }
    const rows:ChatEntry[]=same?entries:session.turns.map(restoreEntry);
    if(!same){
      if(sessionIdRef.current!==session.id)park(lease);
      const held=parked.get(session.id),hadWithdrawn=withdrawn.delete(session.id);
      const saved=restoreDjDraft(held,session,lease,sameAiDjSession);
      parked.delete(session.id);
      clearPickedRef.current();abandonTurn();branchTicket.current=null;setBranchBusy(false);
      activeBase.current=session;sessionIdRef.current=session.id;setSessionId(session.id);
      typed.current=saved?{text:saved.text,lease:saved.lease}:undefined;
      setComposer({draft:saved?.text??'',messageOnly:saved?.messageOnly??false,
        omittedSources:new Set(saved?.omitted)});
      if(!saved&&(held||hadWithdrawn)){
        setNoteLine(vi?'Bản nháp tạm đã bỏ vì hội thoại, kết nối hoặc quyền đã thay đổi.':
          'The temporary draft was cleared because the chat, connection or permissions changed.');
      }
      setEditPending(false);setEntries(rows);
    }
    setBranchMenu(null);
    if(matchedIndex!==undefined&&rows[matchedIndex]){
      const id=rows[matchedIndex].id;
      const start=Math.max(0,Math.min(matchedIndex-4,rows.length-pageSize));
      setPage(rows.length>pageSize?{owner:session.id,start,end:Math.min(rows.length,start+pageSize)}:undefined);
      pendingAnchor.current=id;setAnchor(id);setAnchorPass(n=>n+1);follow(false);
    } else latest();
    setPanel(null);
    setError('');
    if(!same)retryable.current = null;
  }, [abandonTurn, entries, scrollToEnd, vi,park,parked,withdrawn]);

  const openHit=async(hit:ChatSearchHit)=>{
    const query=historyQuery,owner=sessionIdRef.current,pick={};
    historyPick.current=pick;
    const checkScope=manualDraft||parked.has(hit.session.id);
    const [unchanged,policy]=await Promise.all([storedChatStillMatches(hit.session),
      checkScope?readDraftPolicy().catch(()=>undefined):undefined]);
    if(historyPick.current!==pick||sessionIdRef.current!==owner||!sameAiConnection(link)||
       !searchState.current.shown||searchState.current.query!==query)return;
    historyPick.current=undefined;
    if(!unchanged||!storedChatAtCommit(hit.session)){
      setHistoryNotice(vi?'Kết quả đã thay đổi. Hãy tìm lại.':'The result changed. Search again.');
      setCheckedSearch(undefined);setSearchRefresh(n=>n+1);
      await reconcileRef.current().catch(()=>undefined);return;
    }
    const live=draftLeaseAt.current;
    const checked=policy&&live&&aiDjStorageCurrent('sessions',live.sessions)&&aiDjStorageCurrent('notes',live.notes)&&
      live.connection===link&&liveDraftAuthority(...policy)===live.authority?live:undefined;
    openSession(hit.session,hit.turn?.index,checked);
  };

  const newSession = useCallback(() => {
    if (branchTicket.current || actionLock.current) return;
    if(turnScope.current){setError(vi?'DJ đang làm việc trong hội thoại này. Bấm Dừng trước khi chuyển cuộc.':'The DJ is working in this conversation. Stop it before switching conversations.');return;}
    historyPick.current=undefined;
    park(draftLeaseAt.current);
    clearPickedRef.current();abandonTurn(); branchTicket.current = null; setBranchBusy(false); setBranchMenu(null); setDraft(''); setEditPending(false);
    latest();const session = createSession();
    activeBase.current=undefined; sessionIdRef.current = session.id; setSessionId(session.id);
    setEntries([]);
    setPanel(null);
    setError('');
    retryable.current = null;
  }, [vi,abandonTurn,park]);

  const editHistory = async (edit:HistoryEdit) => {
    if (!searchState.current.shown || !sessionWritable || branchTicket.current) return;
    const owner = sessionIdRef.current;
    const active = edit.kind === 'delete' && edit.targets.find(s => s.id === owner);
    try {
      if (active && (!sameAiDjSession(active,activeBase.current) || (turnScope.current && !busy)))
        throw new Error('Current turn changed');
      if (edit.kind === 'rename' && edit.session.id === owner && turnScope.current)
        throw new Error('The DJ is still replying');
      const all = edit.kind === 'delete' ? await deleteAiDjSessions(edit.targets, sessionsVersion)
        : await mutateAiDjSession(edit.session.id, edit.session, renameSession(edit.session,edit.title), sessionsVersion);
      if (!aiDjStorageCurrent('sessions',sessionsVersion)) return;
      if(edit.kind==='delete')for(const target of edit.targets){parked.delete(target.id);withdrawn.delete(target.id);}
      if(edit.kind==='rename'){
        const saved=parked.get(edit.session.id),base=all.find(s=>s.id===edit.session.id);
        if(base&&saved&&sameAiDjSession(saved.base,edit.session))parked.set(base.id,{...saved,base});
      }
      setSessions(all);
      // Only invalidate the owner of the confirmed deletion. An unrelated reply,
      // selected song or unsent draft keeps its original scope and stays live.
      if (active && owner === sessionIdRef.current && sameAiDjSession(active,activeBase.current)) {
        const inHistory = searchState.current.shown;
        typed.current=undefined;abandonTurn();
        newSession();
        if (inHistory) setPanel('history');
      } else if (edit.kind === 'rename' && sessionIdRef.current === edit.session.id &&
          sameAiDjSession(edit.session,activeBase.current)) {
        activeBase.current = all.find(s => s.id === edit.session.id);
      }
      const n = edit.kind === 'delete' ? edit.targets.length : 0;
      setHistoryNotice(n ? (vi ? `Đã xoá ${n} cuộc trò chuyện.` : `Deleted ${n} conversation${n === 1 ? '' : 's'}.`) : '');
      if (!all.length) setHistoryQuery('');
    } catch {
      await reconcileRef.current().catch(()=>undefined);
      setHistoryNotice(vi ? 'Chưa xác nhận thay đổi. Kiểm tra lại lịch sử rồi thử lại.'
        : 'Change not confirmed. Review the latest history and try again.');
    }
  };

  const forkAt=async(entry:ChatEntry,index:number)=>{
    const base=activeBase.current;
    if(!base||!sessionWritable||actionLock.current||branchTicket.current||modeWriting.current||noteWriteBusy.current||
      turnScope.current||pickedItem||shareDraft||draft.length||editPending||messageOnly||omittedSources.size||
      menuId.current!==entry.id||entries[index]!==entry||base.turns[index]?.text!==entry.text||
      base.turns[index]?.role!==entry.role||entries.length!==base.turns.length)return;
    const ticket={};
    branchTicket.current=ticket;setBranchBusy(true);closeOptions(false);
    const live=()=>branchTicket.current===ticket&&branchVisible.current&&sessionIdRef.current===base.id&&
      sameAiConnection(link)&&sameAiDjSession(activeBase.current,base)&&aiDjStorageCurrent('sessions',sessionsVersion);
    try{
      const fork=await forkChat(base,index,vi,sessionsVersion,live);
      if(!live())return;
      branchTicket.current=null;setBranchBusy(false);setSessions(fork.rows);
      if(fork.session.turns.length)openSession(fork.session);
      else newSession();
      setComposer({draft:fork.draft,messageOnly:fork.messageOnly,omittedSources:new Set()});
      setEditPending(!!fork.draft);
      setNoteLine(vi?'Đã giữ bản gốc trong Lịch sử.':'The original is in your history.');
      requestAnimationFrame(()=>{if(branchVisible.current)branchInput.current?.focus();});
    }catch{
      if(live()){
        await reconcileRef.current().catch(()=>undefined);
        if(live())setError(vi?'Chưa tạo được cuộc mới. Hãy kiểm tra dung lượng hoặc mở lại hội thoại.':
          'New chat not created. Check device storage or reopen the conversation.');
      }
    }finally{
      if(branchTicket.current===ticket){branchTicket.current=null;setBranchBusy(false);}
    }
  };

  const rewindAt = async (anchorId: string, mode: AiDjBranchMode) => {
    if (!visible || !hydrated || actionLock.current || branchTicket.current || !entries.some(e => e.id === anchorId && e.role === 'user')) return;
    const owner = sessionId, observed=activeBase.current, epoch = aiDjStorageVersion('sessions'), ticket = {};
    branchTicket.current = ticket; setBranchBusy(true); setBranchMenu(null); setPanel(null);
    // During a live handoff the primary already marks the request unconfirmed,
    // while the bubble still shows progress. Reconcile that exact marker *only*
    // for our own pending question before stopping. Keep all text, scope and CAS
    // checks; an unrelated pending turn is not authority to overwrite a revision.
    let compared=entries;
    if(turnScope.current?.sessionId===owner && observed?.turns.length===entries.length){
      const pending=entries.map(e=>e.role).lastIndexOf('user');
      const question=entries[pending],stored=observed.turns[pending];
      if(question && !question.delivery && stored?.role==='user' && stored.text===question.text && stored.delivery==='unconfirmed'){
        compared=entries.slice();
        compared[pending]={...question,delivery:'unconfirmed',localActivity:stored.localActivity};
        setEntries(compared);
      }
    }
    // Stop and invalidate before the first await: a late model response cannot append to either copy.
    clearPickedRef.current();abandonTurn(); retryable.current = null; setError(''); setErrorFix(false);
    const current = () => branchTicket.current === ticket && branchVisible.current &&
      sessionIdRef.current === owner && aiDjStorageCurrent('sessions', epoch);
    try {
      const stored = await loadAiDjSessions();
      if (!current()) return;
      const result = planAiDjRewind({ stored, originalId:owner, entries:compared, anchorId, vi });
      if (!result.ok || !sameAiDjSession(observed,stored.find(x=>x.id===owner))) { setError(vi ? 'Hội thoại đã thay đổi. Hãy mở lại trước khi quay lại.' : 'This conversation changed. Reopen it before rewinding.'); return; }
      const merged=await mutateAiDjSession(owner,observed,result.session,epoch,true);
      if (!current()) return;
      transcriptRevision.current++;
      branchTicket.current = null; setBranchBusy(false); activeBase.current=merged.find(x=>x.id===owner); setSessions(merged);
      const prefix=entries.slice(0,entries.findIndex(e=>e.id===anchorId));
      const lastUser=[...prefix].reverse().find(e=>e.role==='user');
      // A rewind to imported text is a local edit, never a command to replay that text.
      const retained=lastUser&&!lastUser.fromFile&&!lastUser.messageOnly&&!lastUser.delivery&&
        !lastUser.privateScopes?.length&&!readSharedMusicMessage(lastUser.text)&&withoutDjMemorySources(prefix).includes(lastUser)
        ?lastUser:undefined;
      if(mode==='rewind' && retained && activeBase.current)
        setResumeTicket({session:activeBase.current,anchor:retained.id,text:retained.text});
      typed.current=undefined;parked.delete(owner);setEntries(prefix); latest(); setDraft(''); setEditPending(false);
      if (mode === 'edit') {
        const old=entries.find(e=>e.id===anchorId);
        const imported=readSharedMusicMessage(old?.text ?? '');
        if(imported) openShareReview(imported);
        else {setMessageOnly(!!old?.messageOnly);setDraft(old?.text || '');setEditPending(true);}
      }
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
    typed.current=undefined;parked.clear();withdrawn.clear();historyPick.current=undefined;
    clearPickedRef.current();abandonTurn(); branchTicket.current = null; setBranchBusy(false); setBranchMenu(null); retryable.current = null; setError(''); setDraft('');
    if (part === 'notes') { setLastContext(null); setEntries(items => items.map(e => e.suggestion || e.semanticReceipt || e.reviewedNoteSaved || e.noteLookup
      ? {...e,suggestion:undefined,semanticReceipt:undefined,reviewedNoteSaved:undefined,reviewedSource:undefined,noteLookup:undefined} : e)); setNotes([]); setEditingNote(null); setNoteConflict(null); setNoteDraft(''); }
    else {
      const id = createSession().id;
      activeBase.current=undefined; sessionIdRef.current = id; setSessionId(id); setEntries([]); setSessions([]);
      setHistoryQuery('');
      setShareDraft(undefined); setPanel(null);
    }
  }), [abandonTurn,parked,withdrawn]);

  reconcileRef.current=async()=>{
    const id=sessionIdRef.current;const all=await loadAiDjSessions();
    if(sessionIdRef.current!==id) return;
    const fresh=all.find(x=>x.id===id);setSessions(all);
    if(sameAiDjSession(activeBase.current,fresh)) return;
    // Drop old stream, cards, retry text and draft, even if a request is still in flight.
    typed.current=undefined;parked.delete(id);branchTicket.current=null;transcriptRevision.current++;abandonTurn();
    const inHistory = searchState.current.shown;
    if(fresh) openSession(fresh);else newSession();
    if(inHistory) setPanel('history');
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
      // Reopen the conversation you were last in; a first visit starts fresh.
      const latest = listed.find((entry) => entry.id === sessionIdRef.current) ?? listed[0];
      if (latest) {
        activeBase.current=latest; sessionIdRef.current=latest.id; setSessionId(latest.id); if(!pickedItem)setDraft(''); setEditPending(false);
        setEntries(latest.turns.map(restoreEntry));
      } else {
        activeBase.current=undefined; const fresh=createSession().id; sessionIdRef.current=fresh; setSessionId(fresh);
        setEntries([]);
      }
      initialized.current=true;setHydrated(true);
    })().catch(()=>{
      if(live){setHydrated(false);setError(vi?'Chưa đọc được lịch sử trên máy. Kiểm tra dung lượng và mở lại. Không có tin nào được gửi.':'Cannot read local history. Check available storage and reopen Chat. No message was sent.');}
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
  const [musicRecipient,setMusicRecipient]=useState<string>();
  const [evidenceAuthority,setEvidenceAuthority]=useState<string>(),[evidenceRecipient,setEvidenceRecipient]=useState<string>(),[replayId,setReplayId]=useState<string>();
  const [catalogueAuthority,setCatalogueAuthority]=useState<string>();
  const [queueAuthority,setQueueAuthority]=useState<string>();
  const evidenceEpoch=useRef(0),evidenceTickets=useRef(0);
  const evidenceView=useRef({entries,visible,panel,sessionId,catalogueAuthority});evidenceView.current={entries,visible,panel,sessionId,catalogueAuthority};
  // Local list choice is scoped to one unchanged draft and the exact receipt
  // objects in this transcript. Closing it makes no request and changes nothing.
  type Clarification={owner:string;draft:string;at:number;lists:readonly LiveList<ChatEntry>[]};
  const [binding,setBinding]=useState<Clarification>();
  const currentBinding=useRef(binding);currentBinding.current=binding;
  // A verified *answer*, not an instruction to the provider. At most one
  // short-lived local retry; no duplicate history, second call or durable handle.
  type Unsaved={question:string;base:AiDjSession;answer:ChatEntry;authority:string};
  const [unsaved,setUnsaved]=useState<Unsaved>();
  const [savingReply,setSavingReply]=useState(false);
  const canRecoverReply=!!unsaved&&unsaved.authority===catalogueAuthority&&
    unsaved.base===activeBase.current&&sessionId===unsaved.base.id&&entries.at(-1)?.id===unsaved.question;
  useEffect(()=>{if(unsaved&&!canRecoverReply)setUnsaved(undefined);},[unsaved,canRecoverReply]);
  const saveLocalReply=async(item:Unsaved)=>{
    const {base,answer,authority,question}=item;
    const live=()=>sessionIdRef.current===base.id&&activeBase.current===base&&
      !turnScope.current&&!branchTicket.current&&!modeWriting.current&&!noteWriteBusy.current&&
      evidenceView.current.visible&&!evidenceView.current.panel&&evidenceView.current.catalogueAuthority===authority&&
      evidenceView.current.entries.at(-1)?.id===question;
    if(!live()||!sessionWritable||actionLock.current)return;
    actionLock.current=true;setSavingReply(true);
    let checked=false;
    try{
      const [settings,config,raw]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(),readCataloguePrefs()]);
      await assertAiDjSessionCurrent(base.id,base);
      const now=aiDjAuthorityAtCommit(settings,config),policy=cataloguePolicyAtDisplay(raw);
      if(!live()||chatRunAuthority(now.settings,now.config)!==authority||!answer.catalogueEvidence||
         ![...answer.catalogueEvidence.byStep.values()].every(rows=>eligibleCatalogueResult(rows,policy.allowed,t=>policy.blocked(t)||latestMusic.current.isBlocked(t))))
        throw Error('Stale result');
      checked=true;
      const next=[...evidenceView.current.entries.map(e=>e.id!==question?e:{
        ...e,delivery:undefined,taskOutcome:undefined,trace:undefined,localActivity:undefined,catalogueEvidence:undefined,
      }),answer];
      const saved=await persist(next,base,base.id);
      if(sessionIdRef.current===base.id&&activeBase.current===saved){
        setEntries(next);setUnsaved(undefined);setError('');setErrorFix(false);latest();
      }
    }catch(error){
      if(sessionIdRef.current!==base.id)return;
      if(checked&&error instanceof DjArchiveWriteError){
        setError(vi?'Vẫn chưa ghi được. Hãy giải phóng dung lượng rồi lưu lại.':'Storage is still unavailable. Free space and save again.');
      }else{
        setUnsaved(undefined);
        setError(vi?'Hội thoại, nơi nhận hoặc nguồn đã đổi. Không ghi đè.':'Chat, destination or source changed. No overwrite.');
        await reconcileRef.current().catch(()=>undefined);
      }
    }finally{actionLock.current=false;setSavingReply(false);}
  };
  const finishFrom=!busy&&visible&&!panel&&sessionWritable&&!pickedItem&&!shareDraft&&!messageOnly&&
    !omittedSources.size&&!draft&&!editPending&&readiness?.ready&&!activeBase.current?.goalCheckpoint?
      publicAnswerSource(entries.at(-1),catalogueAuthority):undefined;
  useEffect(()=>{
    if(!binding)return;
    const current=recentPublicLists(entries,catalogueAuthority);
    if(!visible||panel||busy||sessionId!==binding.owner||draft!==binding.draft||pickedItem||messageOnly||omittedSources.size||
      current.length!==binding.lists.length||current.some((item,i)=>!sameList(item,binding.lists[i])))setBinding(undefined);
  },[binding,entries,catalogueAuthority,visible,panel,busy,sessionId,draft,pickedItem,messageOnly,omittedSources]);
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

  // Recover only the active session's exact public goal. A read never contacts the catalogue,
  // executes a tool, mutates music or resends an interrupted request.
  const activeGoalSession=sessions.find(s=>s.id===sessionId);
  const [recovered,setRecovered]=useState<{base:AiDjSession;ticket:DjPartialGoal}|undefined>();
  const [goalRead,setGoalRead]=useState<DjPartialGoal>();
  const [goalUnavailable,setGoalUnavailable]=useState<string>();
  const validateRecovered=useCallback(async(base:AiDjSession)=>{
    const cp=base.goalCheckpoint, row=cp&&base.turns[cp.requestIndex];
    if(!cp||row?.role!=='user'||row.messageOnly)return;
    const [settings,config,raw]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(),readCataloguePrefs()]);
    if(!await storedChatStillMatches(base))return;
    const now=aiDjAuthorityAtCommit(settings,config),policy=cataloguePolicyAtDisplay(raw);
    if(!now.config||!checkAiDjReadiness({settings:now.settings,config:now.config,policyVersion:AI_DJ_POLICY_VERSION,
      ...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID,AI_DJ_SEARCH_FEATURE_ID,{needsCatalogue:true})}).ready)return;
    const authority=chatRunAuthority(now.settings,now.config);
    const restored=restoreDjGoalCheckpoint(cp,{sessionId:base.id,requestIndex:cp.requestIndex,request:row.text,
      authority:JSON.stringify([authority,policy.revision??'']),sources:policy.allowed,blocked:t=>policy.blocked(t)||latestMusic.current.isBlocked(t)});
    return restored?{...restored,authority}:undefined;
  },[]);
  useEffect(()=>{
    let current=true;setRecovered(undefined);setGoalRead(undefined);setGoalUnavailable(undefined);
    if(visible&&!panel&&!busy&&sessionWritable&&activeGoalSession?.goalCheckpoint&&catalogueAuthority){
      void validateRecovered(activeGoalSession).then(ticket=>{if(!current)return;
        if(ticket)setRecovered({base:activeGoalSession,ticket});else setGoalUnavailable(activeGoalSession.revision);
      }).catch(()=>{if(current)setGoalUnavailable(activeGoalSession.revision);});
    }
    return ()=>{current=false;};
  },[activeGoalSession,visible,panel,busy,catalogueAuthority,sources,isBlocked,prefs.djCatalogueRevision,sessionWritable,validateRecovered]);
  const recoveredVisible=!!recovered&&recovered.base===activeGoalSession&&recovered.ticket.authority===catalogueAuthority&&!busy&&visible&&!panel;
  const reviewRecovered=async()=>{
    if(!recoveredVisible||!recovered)return;
    if(goalRead===recovered.ticket){setGoalRead(undefined);return;}
    try{
      const verified=await validateRecovered(recovered.base);
      if(!verified||!storedChatAtCommit(recovered.base)||activeBase.current?.revision!==recovered.base.revision||
        !evidenceView.current.visible||evidenceView.current.panel)throw Error();
      setGoalRead(recovered.ticket);
    }catch{setGoalRead(undefined);setRecovered(undefined);setGoalUnavailable(recovered.base.revision);}
  };

  const refreshReadiness = useCallback(async (): Promise<AiDjReadiness | null> => {
    const revision = ++readinessRevision.current;
    ++evidenceEpoch.current;setQueueAuthority(undefined);setCatalogueAuthority(undefined);setEvidenceAuthority(undefined);setEvidenceRecipient(undefined);setMusicRecipient(undefined);closeReplay();
    try {
      const [settings, config] = await Promise.all([
        loadAiPlatformSettings(),
        customProviderConfigRepository.load(),
      ]);
      if (revision !== readinessRevision.current) return null;
      setChatRecipient(config?.baseUrl);
      setResumeRoute(config && (settings.context??DEFAULT_CONTEXT_BUDGET).maxHistoryTurns>=2 ?
        JSON.stringify([settings.providerProfileId,config.baseUrl,config.modelId,config.apiFormat]) : undefined);
      const currentCatalogue=config && checkAiDjReadiness({settings,config,policyVersion:AI_DJ_POLICY_VERSION,
        ...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID,AI_DJ_SEARCH_FEATURE_ID,{needsCatalogue:true})}).ready
        ?chatRunAuthority(settings,config):undefined;
      setCatalogueAuthority(currentCatalogue);
      setEntries(es=>es.some(e=>e.catalogueEvidence && e.catalogueEvidence.authority!==currentCatalogue)
        ?es.map(e=>e.catalogueEvidence && e.catalogueEvidence.authority!==currentCatalogue?{...e,catalogueEvidence:undefined}:e):es);
      const allowedQueue = config && settings.masterEnabled && settings.enabledFeatureIds.includes(AI_DJ_AGENT_FEATURE_ID) &&
        settings.remoteDataCategories.includes('playback_context') && settings.consents.some(r =>
          r.providerId===settings.providerProfileId && r.featureId===AI_DJ_AGENT_FEATURE_ID &&
          r.policyVersion===AI_DJ_POLICY_VERSION && r.categories.includes('playback_context'));
      setQueueAuthority(allowedQueue ? chatRunAuthority(settings,config) : undefined);
      setReceiptLibrary(config&&settings.masterEnabled&&settings.enabledFeatureIds.includes(AI_DJ_AGENT_FEATURE_ID)&&
        settings.remoteDataCategories.includes('library')&&settings.consents.some(r=>r.providerId===settings.providerProfileId&&
        r.featureId===AI_DJ_AGENT_FEATURE_ID&&r.policyVersion===AI_DJ_POLICY_VERSION&&r.categories.includes('library'))?config.baseUrl:undefined);
      if(config&&settings.masterEnabled&&settings.enabledFeatureIds.includes(AI_DJ_AGENT_FEATURE_ID)&&
        settings.remoteDataCategories.includes('music_details')&&settings.consents.some(r=>r.providerId===settings.providerProfileId&&
        r.featureId===AI_DJ_AGENT_FEATURE_ID&&r.policyVersion===AI_DJ_POLICY_VERSION&&r.categories.includes('music_details')))setMusicRecipient(config.baseUrl);
      // Sharing a note is a settings decision, not a UI toggle that can drift from it.
      if(config && settings.masterEnabled&&settings.remoteDataCategories.includes('listening_history')&&settings.consents.some(r=>r.providerId===settings.providerProfileId&&r.featureId===AI_DJ_AGENT_FEATURE_ID&&r.policyVersion===AI_DJ_POLICY_VERSION&&r.categories.includes('listening_history'))){
        setEvidenceAuthority(chatRunAuthority(settings,config));setEvidenceRecipient(config.baseUrl);
      }
      const sharesMemory = aiDjCanShareNotes(settings,AI_DJ_POLICY_VERSION,AI_DJ_AGENT_FEATURE_ID);
      setShareMemory(sharesMemory);
      setShareRequested(aiDjLocalMemoryMode(settings)==='direct' && checkAiDjReadiness({
        settings,config,policyVersion:AI_DJ_POLICY_VERSION,
        ...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID,AI_DJ_SEARCH_FEATURE_ID,{sharesRequestedMemory:true})
      }).ready);
      if (settings.memory.inferredPreferences !== 'review') setEntries(items => items.some(e => e.suggestion) ? items.map(e => e.suggestion ? {...e,suggestion:undefined} : e) : items);
      const requirements = aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID, AI_DJ_SEARCH_FEATURE_ID, { sharesMemory });
      const next = checkAiDjReadiness({ settings, config, policyVersion: AI_DJ_POLICY_VERSION, ...requirements });
      setReadiness(next);
      setDraftAuthority(liveDraftAuthority(settings,config));
      return next;
    } catch {
      if (revision !== readinessRevision.current) return null;
      setShareRequested(false);setChatRecipient(undefined);setResumeRoute(undefined);setReceiptLibrary(undefined);
      const failed: AiDjReadiness = { ready: false, blockedBy: 'read_unavailable', action: undefined };
      setReadiness(failed);setDraftAuthority(undefined);
      return failed;
    }
  }, []);

  const allowChatMessages=async()=>{
    if(!chatRecipient||readiness?.blockedBy!=='consent_required'||grantingRef.current)return;
    const recipient=chatRecipient;grantingRef.current=true;setGranting(true);setGrantLine('');
    try{
      // Approve this displayed recipient, never a replacement route. Do not submit the draft.
      await grantAiDjChatPromptConsent(recipient);
      await refreshReadiness();
    }catch{await refreshReadiness();setGrantLine(vi?'Chưa lưu quyền Chat. Kiểm tra người nhận rồi thử lại.':'Chat access was not saved. Check the recipient and try again.');}
    finally{grantingRef.current=false;setGranting(false);}
  };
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
      if(e.key==='@holysic/preferences_v1'){
        // React preferences in a second tab may lag. Retire any batch whose source/blacklist changed.
        try{const policy=cataloguePolicyAtDisplay(null);setEntries(es=>retireIneligibleSearches(es,policy.allowed,policy.blocked));}catch{setEntries(es=>es.map(e=>e.catalogueEvidence?{...e,catalogueEvidence:undefined}:e));}
      }
      if(!e.key||['@holysic/ai/settings_v1','@holysic/ai/custom_provider_v1'].includes(e.key)){
        withdrawParked();setDraftAuthority(undefined);
      }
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

  // Read only recent candidates from the active transcript. Context budgeting and
  // each scope/recipient check still run independently of local retention.
  const send = useCallback(async (raw?: string,resume?:Resume,confirmItem=false,retry?:{authority:string;revision:string;messageOnly?:true},step?:DjPartialGoal|{answer:ChatEntry},useList?:ListUse<ChatEntry>) => {
    if(!sameAiConnection(link))return;
    if(resume&&!withoutDjMemorySources(entries).some(e=>e.id===resume.anchor&&e.role==='user'&&
        !e.messageOnly&&!e.fromFile&&!e.delivery&&!e.privateScopes?.length&&e.text===resume.text&&!readSharedMusicMessage(e.text)))return;
    // Capture before any storage or model I/O. An advancing queue must never retarget a request.
    const originMusic=latestMusic.current;
    const continuation=step && !('answer' in step) ? step : undefined;
    const answer=step && 'answer' in step ? step.answer : undefined;
    if(answer && (entries.at(-1)!==answer || !answer.interrupted || raw!==undefined || pickedItem || draft.length ||
        messageOnly || omittedSources.size || retry || resume || activeBase.current?.goalCheckpoint))return;
    const picked=pickedItem && pickedGrant?.item===pickedItem ? {...pickedItem,recipient:pickedGrant.recipient}:undefined;
    if(pickedItem && (!confirmItem || !picked || raw!==undefined || resume))return;
    const anchored=useList?.anchor;
    const finishing=!!useList?.finish;
    const message = finishing ? (vi?'Trả lời từ những bài đã tìm, không tìm lại.':'Answer from the existing results without searching again.') : answer ? (vi?'Viết tiếp câu trả lời bị ngắt.':'Continue the interrupted reply.') :
      (continuation?.request ?? raw ?? draft).trim();
    const shared=readSharedMusicMessage(message);
    // Only the last live, unedited preview can open this new request. No persistence/
    // recovery guesses at an old card; no loss of a draft or a one-turn exclusion.
    const recoveredRun=!!continuation&&recovered?.ticket===continuation&&recoveredVisible&&!recovered.base.goalExhausted&&continuation.proposal.tracks.length<continuation.target;
    const liveGoal=entries.at(-1)?.partialGoal;
    if(continuation && (resume||retry||pickedItem||raw!==undefined||messageOnly||omittedSources.size||draft.trim()||
      (!recoveredRun&&(liveGoal!==continuation||entries.at(-1)?.proposal!==continuation.proposal))))return;
    const transcriptText=continuation?remainingGoalLabel(continuation.target-continuation.proposal.tracks.length,vi):message;
    const isolated=!picked && (!!anchored || !!shared || (resume ? !!entries.find(e=>e.id===resume.anchor)?.messageOnly : (retry ? !!retry.messageOnly : messageOnly)));
    const restoreInput=()=>{
      if(shared){setShareDraft({text:shared,trimmed:false,omitted:false});setPanel('shared-music');}
      else if(!resume&&!continuation&&!answer&&!finishing)setDraft(message);
    };
    const boundary=isolated?{messageOnly:true as const}:{};
    if(retry && (activeBase.current?.revision!==retry.revision||pickedItem||draft.trim()!==message))return;
    if (actionLock.current || modeWriting.current || !sessionWritable || !message || !hydrated || busy || turnScope.current || noteWriteBusy.current || branchTicket.current) return;
    const view=evidenceView.current;
    const ordinary=!continuation&&!answer&&!resume&&!retry&&!messageOnly&&!pickedItem&&!shared&&!omittedSources.size&&raw===undefined;
    const liveLists=ordinary?recentPublicLists(view.entries,view.catalogueAuthority):[];
    if(useList){
      if(!ordinary||!view.visible||view.panel||view.sessionId!==sessionIdRef.current||draft!==useList.draft)return;
      const free=publicAnswerSource(view.entries.at(-1),view.catalogueAuthority);
      if(finishing?(!free||!sameList(free,useList.anchor)||!!draft||!!activeBase.current?.goalCheckpoint):
        (currentBinding.current?.draft!==draft||!currentBinding.current.lists.some(item=>sameList(item,useList.anchor))||
          !liveLists.some(item=>sameList(item,useList.anchor))))return;
    }else if(liveLists.length>1){
      const at=listOrdinal(message);
      if(at!==undefined){
        Keyboard.dismiss();setError('');setErrorFix(false);
        latest();setBinding({owner:sessionIdRef.current,draft,lists:liveLists,at});
        return;
      }
    }
    currentBinding.current=undefined;setBinding(undefined);setUnsaved(undefined);
    const feedback=!isolated&&!continuation&&!answer&&!retry&&!resume&&!picked&&!raw&&!omittedSources.size&&
      followUp.current?.session===sessionIdRef.current&&followUp.current.anchor===entries.at(-1)?.id&&
      followUp.current.text===message?followUp.current:undefined;
    followUp.current=undefined;
    retryable.current=null;setContextOpen(false);setLastContext(null);if(!shared){setDraft('');setEditPending(false);}
    setError('');
    setErrorFix(false);
    // This turn owns the transcript from here until it finishes; anything that replaces the
    // transcript (delete, new conversation, open another, Stop) takes that away and the late answer
    // is dropped instead of landing in someone else's conversation.
    const turnSessionId = sessionIdRef.current;
    const scope = openAiDjTurn(turnSessionId, ++turnToken.current);
    turnScope.current = scope;
    disconnectText.current=undefined;
    const aborter=new AbortController();controller.current=aborter;
    aborter.signal.addEventListener('abort',()=>{if(turnScope.current===scope)stream.clear();},{once:true});
    const ownsTurn = () => aiDjTurnIsCurrent(scope, {
      sessionId: sessionIdRef.current,
      liveToken: turnToken.current,
      open: turnScope.current === scope,
    });
    stream.clear();djStage.clear();
    setAutoAnnouncement('');
    setLivePhase('preparing');setLiveActivity(newTurnActivity());setPublicSummary('');
    setBusy(true);
    const turnBegan=Date.now();
    const libraryRead=createLibraryRead(()=>latestMusic.current,readPrivateLibrary);
    const turnId = nextId();
    const base=activeBase.current;
    const resumeAt=resume?entries.findIndex(e=>e.id===resume.anchor && e.role==='user' && e.text===message):-1;
    const sent=resume?entries.map((entry,index)=>index===resumeAt?{...entry,delivery:undefined}:entry)
      :finishing?[...entries]:[...entries,{id:turnId,role:'user' as const,text:transcriptText,...boundary}];
    let pendingSent:ChatEntry[]=sent.map((entry,index)=>index===(resume ? resumeAt : sent.length-1)
      ? {...entry,delivery:'unconfirmed' as const} : entry);
    // While searching only for the missing tracks, retain the proven prefix even if the
    // process dies between opening this turn and its first network handoff.
    const goalIndex=continuation ? base?.goalCheckpoint?.requestIndex : resume?resumeAt:sent.length-1;
    let durableGoal=continuation?base?.goalCheckpoint:undefined;
    let reservation:AiDjSession;
    let checkpointed = false;
    let handoffs = 0;
    try{
      // This is a compare-and-set, not a UI cache check: even a suspended tab with no
      // storage events cannot append or send an old transcript or alter other sessions.
      const visibleTurns=normalizeSession({...createSession(),turns:entries})!.turns;
      if(visibleTurns.length!==entries.length||JSON.stringify(visibleTurns)!==JSON.stringify(base?.turns??[]))throw new Error('Stale visible transcript');
      if(resume){
        if(resumeAt<0||turnSessionId!==resume.session.id||!sameAiDjSession(base,resume.session)||!branchVisible.current)
          throw new Error('Expired continuation');
        await assertAiDjSessionCurrent(turnSessionId,resume.session);reservation=resume.session;
      }else reservation=await persist(sent,base,turnSessionId,durableGoal);
      if(!ownsTurn())return;
      setEntries(sent);latest();
    }catch(error){
      if(ownsTurn()){turnScope.current=null;controller.current=null;setBusy(false);setPublicSummary('');restoreInput();
        await reconcileRef.current().catch(()=>undefined);
        setError(error instanceof DjArchiveWriteError
          ? (vi?'Chưa gửi. Không lưu được trên máy. Kiểm tra dung lượng rồi thử lại.':'Not sent. Cannot save on this device. Check available storage and try again.')
          : (vi?'Hội thoại đã thay đổi hoặc không lưu được. Hãy kiểm tra rồi gửi lại.':'Conversation changed or storage failed. Review it before sending again.'));}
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
      try{const rolled=await persist(entries,reservation,turnSessionId,base?.goalCheckpoint,base?.goalExhausted);if(sessionIdRef.current===turnSessionId){setEntries(entries);return rolled.revision;}}
      catch{await reconcileRef.current().catch(()=>undefined);}
    };
    let trace = newTurnActivity();
    let recoveryUsed=false, retriedSource=false;
    let requestAuthority:string|undefined;
    let verifyOfflineText:(()=>Promise<boolean>)|undefined;
    let interruptedRecipient:string|undefined;
    let interruptedEvidence:CatalogueEvidence|undefined;
    let heldPublicDraft:{proposal:AiDjAgentProposal;recipient:string;authority:string}|undefined;
    let inToolFrame=false;
    let suggestion: AiDjMemorySuggestion | undefined;
    let memoryToolAttempted=false;
    let memoryIssue:DjNoteIssue|undefined;
    let roleOffer:RolePreview|undefined,turnRoleStamp:string|undefined;
    let proposedSchedule:ScheduleEditIntent|undefined;
    let suggestedPlan:MusicSchedulePlan|undefined;
    let noteLookup:LocalNoteReceipt|undefined;
    let queueEvidence:QueueEvidence|undefined;
    let queueTimingEvidence:QueueTimingEvidence|undefined;
    let taskContinues=true;
    let directCommitted=false;
    let completedMemoryTool=false;
    let requestedWrite:{decision:DjMemoryDecision;preview:AiDjMemorySuggestion}|undefined;
    let previewPublished=false;
    const memoryAnchor=sent[resume?resumeAt:sent.length-1]?.id;
    // Keep the review on its originating user turn while other tools run. A render
    // from an old snapshot must not resurrect a dismissed card or erase a local
    // save receipt. Neither review capabilities nor receipt UI enter persisted turns.
    const preserveReview=(next:ChatEntry[],live:ChatEntry[]):ChatEntry[]=>{
      // During a slow answer the listener may also Undo/edit/dismiss an earlier
      // row. A captured transcript is not authority to resurrect those controls.
      const shown=new Map(live.map(row=>[row.id,row]));
      return next.map(e=>{
        const presented=shown.get(e.id);
        if(!presented||presented.role!==e.role||presented.text!==e.text)return e;
        if(previewPublished&&e.id===memoryAnchor)return {...presented,...e,suggestion:presented.suggestion};
        if(presented.suggestion===e.suggestion&&presented.reviewedNoteSaved===e.reviewedNoteSaved&&
            presented.reviewedSource===e.reviewedSource&&presented.semanticReceipt===e.semanticReceipt)return e;
        return {...e,suggestion:presented.suggestion,reviewedNoteSaved:presented.reviewedNoteSaved,
          reviewedSource:presented.reviewedSource,semanticReceipt:presented.semanticReceipt};
      });
    };
    let changedNotes = false;
    let recallStarted=false;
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
      restoreInput();
      setError(reason);
      setBusy(false);
      setPublicSummary('');
    };

    try {
      if(picked && pickedItem && !await aiDjPickedItemCurrent(pickedItem)){
        clearPickedRef.current();await refuse(vi?'Mục đã thay đổi hoặc bị chặn. Hãy chọn lại.':'The item changed or was blocked. Choose it again.');return;
      }
      const [settingsNow, configNow, currentNotes] = await Promise.all([
        loadAiPlatformSettings(), customProviderConfigRepository.load(), picked||isolated||continuation||answer?[]:loadAiDjMemoryNotes(),
      ]);
      if (!ownsTurn()) return;
      if (aborter.signal.aborted) throw { code: 'cancelled' };
      const pinned=chatRunAuthority(settingsNow,configNow);requestAuthority=pinned;
      const roleEligible=!continuation&&!picked&&!isolated&&!shared;
      const roleBook=roleEligible?await readDjRoles().catch(()=>undefined):undefined;
      const chosenRole=roleBook?activeRole(roleBook,reservation.responseMode,roleRecipient(settingsNow,configNow)):undefined;
      const attachedRole=answer?undefined:chosenRole;
      turnRoleStamp=answer?entries.at(-1)?.roleStamp:attachedRole?.revision;
      const guidanceRoute=roleEligible&&!resume&&!answer&&!retry&&!feedback&&!omittedSources.size&&
        roleBook&&!roleBook.defaultId&&(reservation.responseMode??'standard')==='standard'&&rhythm?.permit
          ?rhythmRoute(settingsNow,configNow,AI_DJ_POLICY_VERSION):undefined;
      // The existing fixed guide/quick formats are the only projection.
      // Do not override any custom role, selected mode, correction or private turn.
      const format=guidanceRoute?liveFormat(rhythm,guidanceRoute):undefined;
      const roleContext=format?{responseMode:format}:attachedRole?{responseMode:attachedRole.id,listenerRole:attachedRole.style}:
        !picked&&reservation.responseMode&&!validDjRoleId(reservation.responseMode)?{responseMode:reservation.responseMode}:{};
      if(!ownsTurn()||aborter.signal.aborted)throw {code:'cancelled'};
      const goalPolicy=!shared&&aiDjQueueGoal(message)?.exact?cataloguePolicyAtDisplay(await readCataloguePrefs()):undefined;
      const checkpointFor=(ticket:DjPartialGoal,idx:number)=>goalPolicy&&encodeDjGoalCheckpoint(
        {...ticket,authority:JSON.stringify([ticket.authority,goalPolicy.revision??''])},turnSessionId,idx);
      if(retry&&pinned!==retry.authority){await refuse(vi?'Nơi nhận hoặc quyền chia sẻ đã thay đổi. Xem lại bản nháp rồi bấm Gửi.':'The recipient or sharing settings changed. Review the draft before sending.');return;}
      const validatePartial=async()=>{
        if(!continuation)return;
        const stored=await readCataloguePrefs(),policy=cataloguePolicyAtDisplay(stored),end=aiDjAuthorityAtCommit(settingsNow,configNow);
        if(goalPolicy?.revision!==policy.revision)throw Error('Source policy changed');
        if(base?.goalCheckpoint){
          if(!restoreDjGoalCheckpoint(base.goalCheckpoint,{sessionId:turnSessionId,requestIndex:base.goalCheckpoint.requestIndex,
            request:continuation.request,authority:JSON.stringify([pinned,policy.revision??'']),sources:policy.allowed,blocked:policy.blocked}))throw Error('Expired recovered goal');
        }
        if(!partialGoalCurrent(continuation,recoveredRun?continuation.proposal:entries.at(-1)?.proposal,chatRunAuthority(end.settings,end.config),
          policy.allowed,t=>policy.blocked(t)||latestMusic.current.isBlocked(t)))throw Error('Expired partial preview');
      };
      if(continuation)try{await validatePartial();}catch{
        await refuse(vi?'Bản mix hoặc quyền truy cập đã thay đổi. Chưa gửi yêu cầu mới.':'The preview or access changed. No new request was sent.');return;
      }
      let verifyList:(()=>Promise<void>)|undefined;
      const requireAuthority=async()=>{
        if(!ownsTurn()||aborter.signal.aborted)throw {code:'cancelled'};
        try{const [liveSettings,liveConfig]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
          if(!ownsTurn()||aborter.signal.aborted||pinned!==chatRunAuthority(liveSettings,liveConfig))throw Error('Changed grant');
          await validatePartial();
          await verifyList?.();
          if(chosenRole&&turnRoleStamp)await requireDjRole(chosenRole,reservation.responseMode);
          if(format&&guidanceRoute&&rhythm){
            if((await readDjRoles()).defaultId)throw Error('Default role changed');
            await verifyFormat(rhythm,guidanceRoute,format);
          }
        }catch{aborter.abort();throw {code:'cancelled'};}
      };
      checkActiveAuthority.current=requireAuthority;
      // Offline recovery is a local save, never a new model request. The network
      // signal is dead, but the archive, role and permissions still have to match.
      if(!picked&&!shared&&!continuation&&!finishing&&!resume&&!anchored&&!isolated&&!omittedSources.size){
        verifyOfflineText=async()=>{
          if(chosenRole&&turnRoleStamp)await requireDjRole(chosenRole,reservation.responseMode);
          if(format&&guidanceRoute&&rhythm){
            if((await readDjRoles()).defaultId)return false;
            await verifyFormat(rhythm,guidanceRoute,format);
          }
          const [prefsNow,cfgNow]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
          const end=aiDjAuthorityAtCommit(prefsNow,cfgNow);
          return ownsTurn()&&disconnectText.current?.owner===aborter&&explicitlyStopped.current!==aborter&&
            aiDjStorageCurrent('sessions',sessionsVersion)&&aiDjStorageCurrent('notes',notesVersion)&&
            pinned===chatRunAuthority(end.settings,end.config);
        };
      }
      if(picked && configNow?.baseUrl!==picked.recipient){clearPickedRef.current();await refuse(vi?'Nơi nhận đã đổi. Chọn lại mục để xem nơi nhận mới.':'Recipient changed. Choose the item again to review the recipient.');return;}
      const listenerHere=()=>!('guestMode' in latestPrefs.current&&latestPrefs.current.guestMode!==false);
      const manualGrant = !answer && !continuation && !picked && !isolated && !omittedSources.has('notes') && listenerHere() &&
        aiDjCanShareNotes(settingsNow,AI_DJ_POLICY_VERSION,AI_DJ_AGENT_FEATURE_ID);
      const manualOwner=manualGrant?await getDjMemoryOwner(true):undefined;
      const sharesMemoryNow=!!manualOwner;
      const language = vi ? 'vi' : 'en';
      const sharedNotes = sharesMemoryNow ? selectMemoryNotes(currentNotes, AI_DJ_MEMORY_BLOCK_MAX_CHARS, language, message) : [];
      const block = buildMemoryBlock(sharedNotes, { share: sharesMemoryNow, language });
      const playback = !continuation && !isolated && !omittedSources.has('player') && settingsNow.remoteDataCategories.includes('playback_context') && settingsNow.consents.some(
        (receipt) => receipt.featureId === AI_DJ_AGENT_FEATURE_ID && receipt.providerId === settingsNow.providerProfileId &&
          receipt.policyVersion === AI_DJ_POLICY_VERSION && receipt.categories.includes('playback_context'));
      const hasGrant = (category:'library'|'music_details'|'listening_history'|'listener_profile'|'requested_memory'|'local_preference'|'playback_status') => !continuation && !isolated && settingsNow.remoteDataCategories.includes(category) &&
        settingsNow.consents.some(r => r.featureId === AI_DJ_AGENT_FEATURE_ID && r.providerId === settingsNow.providerProfileId &&
          r.policyVersion === AI_DJ_POLICY_VERSION && r.categories.includes(category));
      const shareLocalTime = !picked && !answer && !shared && hasGrant('local_preference');
      const shareStatus = playback && hasGrant('playback_status');
      const shareLibrary = !omittedSources.has('library') && hasGrant('library');
      const shareMusic=!omittedSources.has('listening')&&hasGrant('music_details');
      const shareRecall = !omittedSources.has('listening') && hasGrant('listening_history');
      const interruptionRoute = configNow ? JSON.stringify([settingsNow.providerProfileId,configNow.baseUrl,
        configNow.modelId,configNow.apiFormat]) : undefined;
      // The foreground profile is never a source for a public goal checkpoint,
      // an imported share, a selected item, an isolated turn or a replay.
      const profileGrant=!picked && !answer && !shared && !resume && !goalPolicy &&
        !omittedSources.has('profile') && hasGrant('listener_profile')
        ? settingsNow.consents.find(r=>r.providerId===settingsNow.providerProfileId &&
            r.featureId===AI_DJ_AGENT_FEATURE_ID && r.policyVersion===AI_DJ_POLICY_VERSION &&
            r.categories.includes('listener_profile'))?.grantedAt : undefined;
      const profileOwner=profileGrant ? await getDjMemoryOwner(true) : undefined;
      const readProfile=async()=>{
        try {
          if(!profileOwner||await getDjMemoryOwner()!==profileOwner)return;
          const stored=await readCataloguePrefs();
          if(djMemoryOwnerAtCommit(profileOwner)!==profileOwner)return;
          return currentListenerProfile(latestPrefs.current,
            Platform.OS==='web'?window.localStorage.getItem('@holysic/preferences_v1'):stored);
        } catch {return undefined;}
      };
      const verifiedProfile=profileGrant ? await readProfile() : undefined;
      const profileStamp=listenerProfileStamp(verifiedProfile,interruptionRoute,profileGrant,profileOwner);
      const listenerProfile=profileStamp?verifiedProfile:undefined;
      if(!ownsTurn()||aborter.signal.aborted)throw {code:'cancelled'};
      const rowText=finishing&&anchored?answerProjection(anchored):undefined;
      const pair = answer ? interruptedDjPair(entries,interruptionRoute,chosenRole?.revision) :
        rowText&&anchored?[{role:'user' as const,content:anchored.owner.text},{role:'assistant' as const,content:rowText}]:undefined;
      if ((answer||finishing) && (!pair || (settingsNow.context??DEFAULT_CONTEXT_BUDGET).maxHistoryTurns<2)) {
        await refuse(vi?'Nơi nhận hoặc ngữ cảnh đã đổi. Chưa gửi yêu cầu viết tiếp.':'Recipient or context changed. Nothing was sent.');
        void refreshReadiness();
        return;
      }
      // A more recent *list* supersedes an older card even if its permissions expired.
      // Never infer ordinal positions by concatenating batches or parsing model prose.
      const latestCard = anchored ? anchored.owner : answer || picked || continuation || isolated || omittedSources.has('history') || liveLists.length>1 ? undefined :
        [...entries].reverse().find(e=>e.proposal||e.libraryExpired||e.catalogueEvidence||
          e.trace?.steps.some(s=>s.tool==='dj-search-catalogue'));
      const ev=latestCard?.catalogueEvidence;
      const searches=latestCard?.trace?.steps.filter(s=>s.tool==='dj-search-catalogue'&&s.phase==='done'&&s.count);
      const batch=ev&&ev.authority===pinned&&ev.byStep.size===1&&searches?.length===1&&
          !latestCard?.proposal&&!latestCard?.libraryExpired&&!latestCard?.fromFile&&!latestCard?.fromSharedMusic&&
          !latestCard?.privateScopes?.length&&latestCard&&reusableAiDjCard(latestCard,{authorized:false,hasOrigins:false})?
        ev.byStep.get(searches[0].ordinal):undefined;
      const lastRows=anchored?anchored.rows:batch&&batch.length===searches?.[0].count&&eligibleCatalogueResult(batch,sources,latestMusic.current.isBlocked)?batch:undefined;
      const requireList=async()=>{
        const policy=cataloguePolicyAtDisplay(await readCataloguePrefs());
        if(!ownsTurn()||aborter.signal.aborted||!ev||ev.authority!==pinned||
           !evidenceView.current.entries.some(e=>e.id===latestCard?.id&&e.catalogueEvidence===ev)||
           !eligibleCatalogueResult(lastRows,policy.allowed,t=>policy.blocked(t)||latestMusic.current.isBlocked(t)))
          throw {code:'cancelled'};
      };
      if(anchored){
        verifyList=requireList;
        try{await requireList();}catch{
          await refuse(vi?'Danh sách hoặc nơi nhận đã đổi. Chưa gửi yêu cầu.':'The results or recipient changed. Nothing was sent.');return;
        }
      }
      const originCopy=playback&&originMusic.token===queuePlaybackToken()&&originMusic.currentTrack&&
        !latestMusic.current.isBlocked(originMusic.currentTrack)?scheduleCopy(originMusic.currentTrack):undefined;
      // An isolated card must not silently fall back to some older, unrelated playlist either.
      const candidate = latestCard?.proposal;
      const previous = latestCard && candidate && reusableAiDjCard(latestCard, {
        authorized: shareLibrary, recipient: configNow?.baseUrl, originRecipient: candidate.libraryRecipient,
        hasOrigins: !!candidate.libraryTrackIds?.length,
      }) ? candidate : undefined;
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
          const answer=recallAiDjListeningDay(question,source.history,t=>{try{return source.blocked(t)||latestMusic.current.isBlocked(t);}catch{uncertain=true;return true;}},turnBegan);
          if(uncertain)throw Error('Unreadable eligibility');return answer;
        }catch{if(!aborter.signal.aborted)recallFailure='unavailable';aborter.abort();throw {code:'cancelled'};}
      };
      const music=musicEvidenceHost(turnBegan,()=>latestMusic.current,requireAuthority,()=>{
        recallStarted=true;recallFailure='changed';aborter.abort();
      });
      const checkDay=async()=>{
        await music.verify();
        if(!readDay)return;
        const now=await fromDevice(readDay.absolute);
        if(dayStamp(now)!==readDay.stamp){recallFailure='changed';aborter.abort();throw {code:'cancelled'};}
      };
      const mode=aiDjLocalMemoryMode(settingsNow);
      const requestedGrant=settingsNow.consents.find(r=>r.featureId===AI_DJ_AGENT_FEATURE_ID&&
        r.providerId===settingsNow.providerProfileId&&r.policyVersion===AI_DJ_POLICY_VERSION&&r.categories.includes('requested_memory'));
      // Same recipient, model, format and local profile. A nickname is not an owner.
      const requestedRoute=interruptionRoute&&requestedGrant?JSON.stringify([
        interruptionRoute,settingsNow.memory.requestedSince??requestedGrant.grantedAt,requestedGrant.policyVersion]):undefined;
      const eligibleRequest=mode==='direct' && !answer && !resume && !shared && !picked && !goalPolicy &&
        !omittedSources.has('notes') && hasGrant('requested_memory');
      const memoryOwner=manualOwner??(eligibleRequest?(profileOwner??await getDjMemoryOwner(true)):undefined);
      const currentPartition=async()=>{
        if(!memoryOwner || await getDjMemoryOwner()!==memoryOwner)return;
        try {
          const stored=await readCataloguePrefs();
          return requestedMemoryPartition(requestedRoute,latestPrefs.current,
            Platform.OS==='web'?window.localStorage.getItem('@holysic/preferences_v1'):stored,djMemoryOwnerAtCommit(memoryOwner));
        } catch {return undefined;}
      };
      const requestedFor=eligibleRequest ? await currentPartition() : undefined;
      const requestedNotes=selectRequestedNotes(currentNotes,requestedFor,language,message);
      let corrected:{prior:AiDjMemoryNote;row:AiDjMemoryNote}|undefined;
      if(!ownsTurn()||aborter.signal.aborted)throw {code:'cancelled'};
      // Executing propose_write never mutates notes. The host, after a verified
      // successful tool event, may separately commit an expressly requested save.
      const settleRequestedWrite=async()=>{
        if(!completedMemoryTool||!requestedWrite)return;
        const pending=requestedWrite;requestedWrite=undefined;
        if(!ownsTurn()||aborter.signal.aborted)return;
        await ensureCurrent();await requireAuthority();
        const write=await confirmAiDjMemorySuggestion(pending.preview,pending.decision.quote,async()=>{
          if(!ownsTurn()||aborter.signal.aborted)throw Error('Conversation changed');
          await assertAiDjSessionCurrent(turnSessionId,reservation);
          if(requestedFor && await currentPartition()!==requestedFor)throw Error('Conversation changed');
          if(!ownsTurn()||aborter.signal.aborted)throw Error('Conversation changed');
        },pending.decision);
        if(!ownsTurn())return;
        if(write.ok){
          const row=write.notes[0];directCommitted=true;previewPublished=true;
          if(pending.preview.previous)corrected={prior:pending.preview.previous,row};
          setNotes(write.notes);
          if(branchVisible.current && !evidenceView.current.panel){
            const label=vi?'AI đã hiểu thêm về bạn.':'The DJ remembered something about you.';
            if(Platform.OS==='ios')AccessibilityInfo.announceForAccessibilityWithOptions?.(label,{queue:true});
            else setAutoAnnouncement(label);
          }
          setEntries(rows=>rows.map(e=>e.id===memoryAnchor?{...e,reviewedNoteSaved:true,semanticReceipt:{row,previous:pending.preview.previous,version:pending.preview.notesVersion}}:e));
          scrollToEnd();
        } else memoryIssue=write.reason;
      };
      const full: AiDjAgentInputV1 = {
        message, ...(continuation?{retainedGoalCount:continuation.proposal.tracks.length}:{}), ...roleContext, ...(resume?{resumeFromRewind:true}:{}), history:pair ? pair : continuation||picked||isolated||omittedSources.has('history')?[]:aiDjShareableHistory(withoutDjMemorySources(entries.slice(-AI_DJ_SESSION_MAX_TURNS)).filter(t=>t.role==='user'||(!t.dayEvidence&&!t.privateScopes?.includes('music_details')&&!t.privateScopes?.includes('listening_history')&&
          ((!omittedSources.has('player') && (!t.hasPlaybackStatus || shareStatus)) || !t.privateScopes?.includes('playback_context')) &&
          // Stored private prose has a recipient but not a renewable row receipt.
          !t.privateScopes?.includes('library'))),configNow?.baseUrl,interruptionRoute,shareLocalTime,attachedRole?.revision,profileStamp), contextBudget: settingsNow.context ?? DEFAULT_CONTEXT_BUDGET,
        ...(block ? { memory: block } : {}),
        ...(requestedNotes.length?{requestedPreferences:requestedNotes.map(n=>n.text)}:{}),
        context: pair ? {appLanguage:language,sources:[],continueText:true} : anchored ? {appLanguage:language,sources:[],hasPreviousProposal:true,scheduleEditMode:'offer' as const} : picked ? { appLanguage:language,sources:[],selectedItem:picked } : isolated ? {messageOnly:true,appLanguage:language,sources} : { appLanguage: language, sources,...(roleEligible&&!resume?{offerRole:true as const}:{}),...(!continuation?{scheduleEditMode:'offer' as const}:{}), shareLocalTime, ...(listenerProfile?{listenerProfile}:{}), sharePlayback: playback, shareLibrary, shareRecall, shareMusic, shareHistoryMemory:sharesMemoryNow, allowLocalNoteLookup:listenerHere() && !continuation && !omittedSources.has('notes') && (mode!=='off'||settingsNow.memory.useLocally), allowSuggestion:!continuation && !omittedSources.has('notes') && mode!=='off', hasPreviousLibrary:!!previous?.libraryTrackIds?.length, hasPreviousProposal: !!previous||!!lastRows },
      };
      const plan = prepareAiDjChatContext(full);
      if(feedback&&(plan.history.at(-1)?.role!=='assistant'||plan.history.at(-1)?.content!==entries.at(-1)?.text)){
        await refuse(vi?'Câu trước không còn trong ngữ cảnh được phép. Chọn lại ý muốn hỏi.':'The prior answer is not in the allowed context. Ask about a specific detail.');return;
      }
      const selectedRequested='requestedPreferences' in plan && plan.requestedPreferences ? requestedNotes : [];
      const disclosedNotes=[...(plan.memory?sharedNotes:[]),...selectedRequested];
      // A last-turn receipt, not a durable "read" event that can extend lifetime.
      let selectedAt=disclosedNotes.length?Date.now():undefined;
      const recallNotes=createNoteRecall(currentNotes,language,requestedFor);
      let lastNoteRead:NoteReadReceipt|undefined;
      const hasReleasedRequests=()=>disclosedNotes.some(n=>!!n.requestedFor);
      const suggest=!answer&&!continuation&&!picked&&!isolated&&!omittedSources.has('notes') ?
        suggestionSession.openTurn(message,currentNotes,requestedFor?{recipient:requestedFor,disclosed:selectedRequested}:undefined,turnBegan,issue=>{memoryIssue=issue;}) : undefined;
      let checkedNotes:readonly AiDjMemoryNote[]=[];
      // A turn can have both memory and listening-day evidence. Validate the web primary
      // synchronously after the final awaited day/item check as well as on the initial lease.
      const verifySharedNotesAtCommit = () => {
        if(listenerProfile&&(!profileOwner||djMemoryOwnerAtCommit(profileOwner)!==profileOwner)){
          aborter.abort();throw {code:'cancelled'};
        }
        if (!disclosedNotes.length) return;
        const latest = aiDjMemoryNotesAtCommit(checkedNotes);
        const end=aiDjAuthorityAtCommit(settingsNow,configNow);
        if (pinned!==chatRunAuthority(end.settings,end.config) ||
          (!listenerHere()||!memoryOwner||djMemoryOwnerAtCommit(memoryOwner)!==memoryOwner) ||
          disclosedNotes.some(note =>
          !latest.some(live => sameStoredAiDjMemoryNote(live,corrected?.prior===note?corrected.row:note)))) {
          changedNotes = true;
          aborter.abort();
          throw {code:'cancelled'};
        }
      };
      const verifySharedNotes = async () => {
        if(listenerProfile&&await getDjMemoryOwner()!==profileOwner)throw {code:'cancelled'};
        if(!disclosedNotes.length)return;
        if(hasReleasedRequests() ? await currentPartition()!==requestedFor : await getDjMemoryOwner()!==memoryOwner){
          changedNotes=true;throw {code:'cancelled'};
        }
        checkedNotes=await loadAiDjMemoryNotes();verifySharedNotesAtCommit();
      };
      const gate = {
        settings: settingsNow, config: configNow, policyVersion: AI_DJ_POLICY_VERSION,
        ...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID, AI_DJ_SEARCH_FEATURE_ID, { sharesRequestedMemory:!!selectedRequested.length, sharesListenerProfile:!!listenerProfile, sharesLocalTime:shareLocalTime, sharesMemory: !!plan.memory, needsCatalogue:!!shared }),
      };
      const stillReady = checkAiDjReadiness(gate);
      setReadiness(stillReady);
      if(!picked&&!isolated&&!continuation&&!answer){setShareMemory(sharesMemoryNow);setNotes(currentNotes);}
      if (!stillReady.ready) { await refuse(aiDjBlockMessage(stillReady.blockedBy ?? 'master_off', vi),aiDjSetupDoor(stillReady.blockedBy)); return; }
      // Available tools are not disclosures. The actual payload and tool use below
      // narrow this further, monotonically, for the entire turn.
      if (!picked && !listenerProfile && !disclosedNotes.length &&
          !previous?.libraryTrackIds?.length && !plan.history.some(turn=>turn.privateScopes?.length)) {
        interruptedRecipient = interruptionRoute && interruptionRoute.length<=500 ? interruptionRoute : undefined;
      }
      if(picked)clearPickedRef.current();
      const disclosure:ChatDisclosure & {windowNote?:string}={...boundary,phase:'prepared',clock:shareLocalTime,format,role:!!attachedRole,profile:!!listenerProfile,playerStyle:!!listenerProfile?.playerStyle,history:plan.history.length,notes:plan.memory?sharedNotes.length:0,requested:selectedRequested.length,picked:picked?.kind};
      const outsideWindow=!pair&&!continuation&&!picked&&!isolated&&!omittedSources.has('history')
        ? Math.max(0,entries.length-AI_DJ_SESSION_MAX_TURNS):0;
      const contextLine=(extra=0)=>{
        // A 1,000-message archive is not a 1,000-message prompt. Count what
        // remains usable after privacy and budget cuts, not just the last cut.
        if(outsideWindow){
          const n=Math.max(0,plan.history.length-extra);
          return vi?`Lượt này: ${n} tin cũ · Lịch sử trên máy còn nguyên.`
            :`This turn: ${n} prior messages · Local history is intact.`;
        }
        return describeContextPlan({trimmed:plan.trimmed||extra>0,droppedTurns:plan.droppedTurns+extra},vi)??'';
      };
      // The message budget is available with disclosure details. It isn't a
      // new alert every time the listener returns to a longer conversation.
      disclosure.windowNote=contextLine()||undefined;
      setLastContext({...disclosure});
      setNoteLine('');
      const publicPickerRows=new Map<string,Track>();
      const catalogueHandles=new Map<string,Track>(),resultsByStep=new Map<number,readonly CatalogueEvidenceItem[]>();
      let comparison:CatalogueComparison|undefined;
      const phrases = new Map<number, readonly string[]>();
      let activePhrases: readonly string[] = [];
      const queueRead=createNextRead();
      let nextPlan:NextPlan|undefined,observedQueue=false;
      let readPlayer:PlayerSnapshot|undefined,readPlayerAlbum:string|undefined,playerPlan:ChatEntry['playerPlan'];
      const readEligible=async()=>{
        const raw=await readCataloguePrefs();
        await requireAuthority();
        return nextEligible(cataloguePolicyAtDisplay(raw).blocked);
      };
      const seen = new Map<string, Track>();
      const remember = (rows: readonly Track[]) => {
        const safe = rows.filter((track) => !isBlocked(track));
        safe.forEach((track) => seen.set(track.id, track));
        return safe;
      };
      let lastOffered:AiDjAgentProposal|undefined, nextCheckpoint:DjGoalCheckpoint|undefined, checkpointDirty=false;
      let onlyPublic=!picked&&!isolated&&!attachedRole&&!listenerProfile&&!disclosedNotes.length&&!plan.history.length&&!previous&&!lastRows&&!suggestion&&!dayEvidence;
      const keepPublicProof=(p:AiDjAgentProposal)=>{
        const t=partialGoalForTurn(message,{reply:'',toolCallCount:0,goalStatus:aiDjQueueGoal(message)?.target===p.tracks.length?'ready':'partial',goalCount:p.tracks.length,
          proposal:p,searched:resultsByStep.size>0},pinned,sources,
          new Set([...publicPickerRows.keys(),...(continuation?.proposal.tracks.map(t=>t.id)??[])]),onlyPublic,true);
        const cp=t&&goalIndex!==undefined?checkpointFor(t,goalIndex):undefined;
        if(cp){nextCheckpoint=cp;checkpointDirty=true;}
      };
      const result = await runAiDjAgentTurn(
        { message, ...roleContext, ...(resume?{resumeFromRewind:true}:{}), context: full.context, history: plan.history, contextBudget: full.contextBudget!, ...(plan.memory ? { memory: plan.memory } : {}), ...(selectedRequested.length?{requestedPreferences:selectedRequested.map(n=>n.text)}:{}) },
        {
          ...music.host,
          publicWeb:true,
          ...(listenerProfile?{currentListenerProfile:readProfile}:{}),
          async verifyRequestedNotes(values){
            const released=disclosedNotes.filter(n=>n.requestedFor);
            if(!requestedFor || values.length!==released.length || values.some((v,i)=>v!==released[i].text))
              throw {code:'cancelled'};
            await verifySharedNotes();
          },
          ...(attachedRole?{roleSelection:{role:attachedRole,mode:reservation.responseMode}}:{}),
          async offerRole(draft,signal){
            if(!roleEligible||!ownsTurn()||aborter.signal.aborted||signal.aborted||!message.includes(draft.evidence))throw {code:'cancelled'};
            await requireAuthority();
            if(signal.aborted||draft.action==='revise'&&!attachedRole)throw {code:'cancelled'};
            roleOffer={name:draft.name,style:draft.style,...(draft.action==='revise'?{original:attachedRole?.id,revision:attachedRole?.revision}:{})};
          },
          onCatalogueDisclosed(track,handle){catalogueHandles.set(handle,track);if(publicPickerRows.size<48)publicPickerRows.set(track.id,track);},
          async search(queries, signal) {
            activePhrases = queries;
            const result = await searchAiDjCatalog([...queries], [...sources], signal, undefined, undefined, true, {
              // One extra idempotent GET across every query in this user turn.
              // Reserve synchronously so concurrent 503s cannot all win. A fresh
              // lease and the same enabled source are required after the wait.
              authorize:async()=>{
                if(!signal||recoveryUsed||signal.aborted||!latestMusic.current.isOnline||!ownsTurn())return false;
                recoveryUsed=true;
                await ensureCurrent();await requireAuthority();
                const policy=cataloguePolicyAtDisplay(await readCataloguePrefs());
                return ownsTurn()&&!signal.aborted&&!aborter.signal.aborted&&latestMusic.current.isOnline&&
                  policy.allowed.includes('itunes');
              },
              onRetry:()=>{retriedSource=true;},
            });
            const tracks = (result?.candidates || []).map((candidate) => candidate.track);
            if (result?.cancelled || signal?.aborted) throw {code:'cancelled'};
            const allowed = remember(tracks);
            const status = aiDjCatalogueToolStatus(result,allowed.length);
            const querySlots = new Map<Track, number[]>();
            for (const candidate of result?.candidates ?? []) {
              const slots = queries.flatMap((query, i) =>
                candidate.matches.some(match => match.query === query) ? [i + 1] : []);
              querySlots.set(candidate.track, slots);
            }
            return {tracks:allowed,status,querySlots};
          },
          async listeningDay() {
            recallStarted=true;
            await requireAuthority();
            const day = await fromDevice(message);
            if(day.dateLabel)readDay={absolute:day.dateLabel,stamp:dayStamp(day)};
            if (day.dateLabel && (day.status === 'ok' || day.status === 'empty' || day.status === 'partial')) {
              dayEvidence = {authority:pinned,date:day.dateLabel,playCount:day.playCount,countExact:day.countExact,
                sample:day.tracks.slice(0,3).map(t => t.title + ' · ' + (t.artists?.[0] || t.artist || ''))};

            }
            return day;
          },
          async savedTracks(args) {
            const live = latestMusic.current;
            const found = findAiDjSavedTracks(args,message,live.likedTracks,live.playlists,live.isBlocked);
            await libraryRead.capture(found);
            return {...found, tracks:remember(found.tracks)};
          },
          verifyLibraryRead:libraryRead.verify,
          async offerSchedule(op,signal){
            if(picked||(isolated&&!anchored)||continuation||signal.aborted||!ownsTurn())throw {code:'cancelled'};
            await ensureCurrent();await requireAuthority();
            if(signal.aborted||aborter.signal.aborted||!ownsTurn())throw {code:'cancelled'};
            suggestedPlan=scheduleProposalPlan(op,message);
            if(!suggestedPlan)throw {code:'policy_rejected'};
            if(op.kind==='play'&&op.reference){
              // Hints have no authority: local review, a fresh source probe and separate
              // opt-in are still required. No title, ID or stream leaves this callback.
              let pick=op.reference==='current'&&originMusic.token===queuePlaybackToken()&&
                latestMusic.current.currentTrack===originMusic.currentTrack?originCopy:undefined;
              if(op.reference==='last'&&op.position){
                if(lastRows){
                  verifyList=requireList;await requireAuthority();
                  pick=scheduleCopy(lastRows[op.position-1]?.track);
                }else if(previous&&!previous.libraryTrackIds?.length&&!latestCard?.privateScopes?.length&&
                    latestCard?.pickerAuthority===pinned){
                  const reviewed=resolveAiDjConfirmedTracks(previous,{...latestMusic.current,allowLibrary:false});
                  if(!reviewed.omitted)pick=scheduleCopy(reviewed.tracks[op.position-1]);
                }
              }
              linkScheduleSong(suggestedPlan,{origin:op.reference,position:op.position,pick});
            }
          },
          async offerScheduleEdit(op,signal){
            if(picked||isolated||continuation||signal.aborted||!ownsTurn())throw {code:'cancelled'};
            await ensureCurrent(); await requireAuthority();
            if(signal.aborted||aborter.signal.aborted||!ownsTurn())throw {code:'cancelled'};
            proposedSchedule=op;
          },
          async lookupPersonalNotes(query,signal,scope){
            lastNoteRead=undefined;
            if(!ownsTurn()||aborter.signal.aborted||signal.aborted||picked||isolated||continuation||omittedSources.has('notes'))throw {code:'cancelled'};
            const version=aiDjStorageVersion('notes');
            const stored=await loadAiDjMemoryNotes(); await ensureCurrent();await requireAuthority();
            if(!ownsTurn()||aborter.signal.aborted||signal.aborted||!aiDjStorageCurrent('notes',version))throw {code:'cancelled'};
            const current=aiDjMemoryNotesAtCommit(stored);
            const readable=listenerHere()&&aiDjNotesReadable(stored)&&aiDjNotesReadable(current)&&aiDjNotesReadable(currentNotes);
            // The local card is a separate, user-opened receipt. Even its count
            // must not influence the model's result or whether a page exists.
            const {matches,nearby}=rankNoteLookup(current,query);
            if(!readable||!noteLookup||matches.length||!noteLookup.matches.length)
              noteLookup={authority:pinned,version,query,matches:matches.slice(0,6),nearby,readable,disclosed:disclosedNotes,
                ...(!matches.length&&readable?{recent:rankNoteLookup(current,{view:'recent',continueTask:false}).matches.slice(0,3)}:{}),
                ...(memoryOwner?{owner:memoryOwner}:{})};
            if(!readable)return {status:'handled_on_device'};
            const page=recallNotes(query,{manual:scope.manual&&sharesMemoryNow,requested:scope.requested&&!!requestedFor},disclosedNotes);
            if(!page)throw {code:'policy_rejected'};
            if(page.selected.length){
              // Pin the exact rows from the original snapshot; don't quietly
              // substitute another tab's edit or re-authorize a forgotten fact.
              disclosedNotes.push(...page.selected);
              await verifySharedNotes();
              if(signal.aborted||aborter.signal.aborted||!ownsTurn())throw {code:'cancelled'};
              selectedAt=Date.now();
              lastNoteRead={query,...page};
              disclosure.requested=disclosedNotes.filter(n=>n.requestedFor).length;
              disclosure.notes=disclosedNotes.length-disclosure.requested;
              setLastContext({...disclosure});
            }
            return page.result;
          },
          suggestMemory(decision,signal) {
            if (!ownsTurn() || aborter.signal.aborted || signal.aborted || mode==='off' || !suggest || memoryToolAttempted) return;
            memoryToolAttempted=true;taskContinues=decision.continueTask;
            if(!aiDjNotesReadable(currentNotes)){memoryIssue='storage';return;}
            const review=suggest(decision,lastNoteRead);
            if(!review)return;
            if(mode==='direct' && isExplicitAiDjMemoryReview(review)){
              requestedWrite={decision,preview:review};return;
            }
            // Implicit facts and legacy review-only permissions use the same
            // non-blocking editable review. No fallback from provider prose.
            suggestion=review;previewPublished=true;
            setEntries(rows=>rows.map(row=>row.id===memoryAnchor?{...row,suggestion:review}:row));scrollToEnd();
          },
          previousLibraryOrigins: () => previous?.libraryTrackOrigins ?? [],
          previousLibraryRecipient: () => previous?.libraryRecipient,
          upcoming: async (signal,limit) => {
            if(!playback||signal?.aborted)return [];
            const eligible=await readEligible(),w=nextWindow(),rows=eligibleNext(w,eligible,limit);
            if(signal&&!signal.aborted&&rows.length){queueRead.remember(w,rows);observedQueue=true;}
            return rows.map(c=>w.queue[c.index]);
          },
          verifyQueueRead:async()=>{
            if(!observedQueue)return;
            const eligible=await readEligible();
            if(!queueRead.current(nextWindow(),eligible))throw {code:'cancelled'};
          },
          offerPlayer:async(cue,signal)=>{
            await requireAuthority();
            if(!shareStatus||signal.aborted||aborter.signal.aborted||!ownsTurn())throw {code:'cancelled'};
            const status=checkCue(cue,readPlayer,playerSnapshot());
            if(status==='preview'&&readPlayer){
              const positions=cue.phrase?cueMatches(cue.phrase,readPlayer.reading.durationSec,cue.occurrence):undefined;
              if(cue.action==='lyric'&&!positions?.length)return {status:!positions?'no_lyrics':cue.occurrence?'no_occurrence':'no_match'};
              playerPlan={cue,authority:pinned,source:readPlayer,claimed:false,positions,previewAlbum:readPlayerAlbum};
            }
            return {status};
          },
          offerNext:async(positions,signal)=>{
            const eligible=await readEligible();
            if(!playback||signal.aborted||aborter.signal.aborted||!ownsTurn())throw {code:'cancelled'};
            const w=nextWindow();
            if(w.ordered&&!localWindow(w))return {status:'stale'};
            const decision=queueRead.prepare(w,positions,pinned,eligible);
            nextPlan=decision.plan?{...decision.plan,stillOwned:queueWork.ticket()}:undefined;
            return {status:decision.status};
          },
          findUpcoming:async (query,signal,page)=>{
            if(!playback || signal?.aborted)return {status:'unavailable'};
            const policy=cataloguePolicyAtDisplay(await readCataloguePrefs());
            await requireAuthority();
            if(signal?.aborted)return {status:'unavailable'};
            const m=latestMusic.current;
            const matches:{row:DjQueueOccurrence; index:number}[]=[];
            const result=findUpcomingOccurrences(query,message,m.queue,m.currentTrack?m.queueIndex:-1,
              t=>!policy.blocked(t)&&!m.isBlocked(t)&&canCountUpcoming(t,m.isOnline,m.downloads),
              m.shuffle||m.repeatMode!=='OFF',(row,index)=>matches.push({row,index}),page);
            // Validation reads by the runtime must not silently replace the original target.
            if(signal&&!signal.aborted&&matches.length){
              queueRead.remember(nextWindow(),matches.map(({row,index})=>({position:row.position,index})));
              observedQueue=true;
            }
            if(signal)queueEvidence = m.currentTrack && matches.length ? {
              authority:pinned,scope:{queue:m.queue,currentIndex:m.queueIndex,token:queuePlaybackToken()},matches,
            } : undefined;
            return result;
          },
          upcomingDuration: async signal => {
            if (!playback || signal?.aborted) return;
            const policy=cataloguePolicyAtDisplay(await readCataloguePrefs());
            await requireAuthority();
            const m=latestMusic.current;
            const currentIndex=m.currentTrack?m.queueIndex:-1;
            const timing={
              ...upcomingTiming(m.queue,currentIndex,t=>!policy.blocked(t)&&!m.isBlocked(t)&&canCountUpcoming(t,m.isOnline,m.downloads)),
              variableOrder:m.shuffle||m.repeatMode!=='OFF',
            };
            if(signal&&!signal.aborted)queueTimingEvidence={authority:pinned,scope:{queue:m.queue,currentIndex,token:queuePlaybackToken()},timing};
            return timing;
          },
          previousSearchEdition: position => lastRows?.[position-1]?.row.edition,
          previousProposal: async () => {
            if(lastRows){
              verifyList=requireList;
              await requireAuthority();
              const found=remember(lastRows.map(r=>r.track));
              if(found.length!==lastRows.length)throw {code:'cancelled'};
              return found;
            }
            if (!previous) return [];
            if(previous.libraryTrackOrigins?.length||latestCard?.libraryRead){
              await libraryRead.reuse(latestCard?.libraryRead);
            }
            const reviewed = resolveAiDjConfirmedTracks(previous,{...latestMusic.current,allowLibrary:shareLibrary});
            return reviewed.omitted ? [] : remember(reviewed.tracks);
          },
          async nowPlaying() {
            const m=latestMusic.current, current=m.currentTrack;
            if(!playback || !current || m.isBlocked(current))return;
            if(m.token!==queuePlaybackToken())throw {code:'cancelled'};
            readPlayer=shareStatus&&m.currentTrack===originMusic.currentTrack&&m.token===originMusic.token?playerSnapshot():undefined;
            // UI-only album label, captured with this occurrence rather than looked up at tap.
            readPlayerAlbum=readPlayer?m.currentTrack?.album:undefined;
            return {title:current.title,artist:current.artist,...(shareStatus?djPlayerReading({
              isPlaying:m.isPlaying,isBuffering:m.isBuffering,isLive:current.isLive,
              durationSec:m.durationSec,trackDurationSec:current.durationEstimated?0:current.durationSec,positionSec:PlaybackClock.get(),
            }):{})};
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
          async offer(tracks, note, origins) {
            if (!tracks.length) return undefined;
            await libraryRead.verify();
            if(origins?.length){
              const current=resolveAiDjConfirmedTracks({tracks,libraryTrackOrigins:origins},{...latestMusic.current,allowLibrary:shareLibrary});
              if(current.omitted)return;
            }
            const built={proposalId:nextId(),tracks,...(note?{note}:{})};
            lastOffered=origins?.length?undefined:built;return built;
          },
        },
        aborter.signal,
        {
          assertCurrent:async(route)=>{
            if(route&&!chatRouteMatches(route,configNow)){aborter.abort();throw {code:'cancelled'};}
            await ensureCurrent();await requireAuthority();await verifySharedNotes();
            if(picked && pickedItem && !await aiDjPickedItemCurrent(pickedItem))throw {code:'cancelled'};
            await checkDay();verifySharedNotesAtCommit();
            if(route && completedMemoryTool && requestedWrite){
              await libraryRead.verify();
              await settleRequestedWrite();
            }
            // Before the next handoff, preserve only verified counts from public catalogue
            // reads. No partial model prose, playable rows, private context or capability.
            const receipt=route && onlyPublic && interruptedRecipient && !shared && !continuation &&
              !resume && !nextCheckpoint && !durableGoal ? pendingSearchReceipt(trace,!!heldPublicDraft) : undefined;
            const receiptChanged=receipt?.total!==pendingSent.find(e=>e.id===memoryAnchor)?.localActivity?.total;
            if (route && (!checkpointed||checkpointDirty||receiptChanged)) {
              const optionalSave=checkpointed && !checkpointDirty && !!receipt;
              if(checkpointDirty){durableGoal=nextCheckpoint;checkpointDirty=false;}
              const snapshot=receiptChanged ? pendingSent.map(e=>e.id===memoryAnchor?{...e,localActivity:receipt}:e) : pendingSent;
              try {
                reservation = await persist(snapshot,reservation,turnSessionId,durableGoal);
                pendingSent=snapshot;
              } catch(error) {
                // A full disk must not turn optional count telemetry into an aborted request.
                // Every lease and permission is revalidated below, including on this path.
                if(!optionalSave)throw error;
              }
              checkpointed = true;
              await ensureCurrent();await requireAuthority();await verifySharedNotes();
              if(picked && pickedItem && !await aiDjPickedItemCurrent(pickedItem))throw {code:'cancelled'};
              await checkDay();verifySharedNotesAtCommit();
            }
          },
          onStreamEvent: (event: AiStreamEvent) => {
            if (!ownsTurn() || aborter.signal.aborted) return;
            if (event.type === 'transport_handoff') {
              handoffs++;
              inToolFrame=false;
              if (!event.publicDjRound) {
                interruptedRecipient=undefined;
                interruptedEvidence=undefined;
              }
              const last=trace.steps.at(-1);
              const checking=shared && last?.tool==='dj-search-catalogue' && last.phase==='done' && (last.count??0)>0;
              setLivePhase(checking?'checking':'waiting');
              return;
            }
            if(event.type==='tool_started'){
              heldPublicDraft=undefined;
              retriedSource=false;
              setLivePhase('tool');
              if(!['dj-search-catalogue','dj-inspect-selection','dj-fit-selection','dj-compare-recordings','dj-propose-queue'].includes(event.toolId)){
                interruptedRecipient=undefined;
                interruptedEvidence=undefined;
                onlyPublic=false;if(durableGoal||nextCheckpoint){checkpointDirty=true;nextCheckpoint=undefined;}
              }
            }
            if(event.type==='tool_completed'&&event.toolId==='dj-propose-queue'){
              const r=event.result as {accepted?:boolean;proposalId?:string;trackCount?:number};
              if(onlyPublic&&lastOffered&&r?.accepted===true&&r.proposalId===lastOffered.proposalId&&r.trackCount===lastOffered.tracks.length){
                keepPublicProof(lastOffered);
                // Exact-count mixes have a separate durable goal checkpoint.
                // An ordinary reviewed list is useful for this run only. Keep
                // no title invented by the model, capability or playlist hint.
                if(!nextCheckpoint&&!durableGoal&&!continuation&&interruptedEvidence&&configNow?.baseUrl&&
                   !/(?:playlist|danh sách phát)/iu.test(message)&&
                   lastOffered.tracks.every(t=>[...resultsByStep.values()].some(rows=>rows.some(r=>r.track===t))))
                  heldPublicDraft={proposal:{...lastOffered,note:undefined},recipient:configNow.baseUrl,authority:pinned};
              }
            }
            if(event.type==='tool_completed'||event.type==='tool_failed')setLivePhase('preparing');
            if(event.type==='tool_completed'&&event.toolId==='dj-suggest-memory')completedMemoryTool=true;
            if(event.type==='public_summary_delta'){
              if(!libraryRead.active&&!noteLookup)setPublicSummary(old=>(old+event.delta).slice(0,1800));return;
            }
            if(event.type==='tool_started'){trace=startTool(trace,event.toolId);setLiveActivity(trace);}
            if(event.type==='tool_completed' && event.toolId==='dj-search-catalogue'){
              const step=trace.steps.find(s=>s.tool===event.toolId&&s.phase==='running');
              const batch=captureCatalogueResult(event.result,catalogueHandles);
              if(step&&batch){
                resultsByStep.set(step.ordinal,batch);
                // The tool finished even if the next remote request fails. Keep
                // public rows in memory only; the normal per-open policy still applies.
                if(interruptedRecipient && !isolated && !shared) {
                  interruptedEvidence={byStep:resultsByStep,authority:pinned};
                }
              }
              if(shared && step && activePhrases.length){
                const status=(event.result as {status?:string})?.status;
                if(batch || status==='empty' || status==='unavailable'){
                  phrases.set(step.ordinal,activePhrases);
                  if(!batch)resultsByStep.set(step.ordinal,[]);
                }
              }
            }
            if(event.type==='tool_completed' && event.toolId==='dj-compare-recordings'){
              comparison=captureCatalogueComparison(event.result,catalogueHandles,resultsByStep);
            }
            if(event.type==='tool_completed'||event.type==='tool_failed'){
              trace=finishTool(trace,event.toolId,event.type==='tool_failed',event.type==='tool_completed'?event.result:undefined,retriedSource);
              setLiveActivity(trace);
            }
            if (event.type === 'tool_started' || event.type === 'tool_call_delta' || event.type === 'tool_call') {
              inToolFrame=true;
              stream.clear();
            }
            const next = aiDjAgentActivity(event);
            if (!next) return;
            if (next.kind === 'writing') {
              // Render only assistant text, never a trailing fragment in a tool frame.
              if (!libraryRead.active && !noteLookup && !inToolFrame && !shared && !unresolvedReply(trace,vi) && !trace.steps.some(s=>s.tool==='dj-fit-selection') && !memoryToolAttempted && !aiDjQueueGoal(message) && !isAiDjDatedRecall(message)) stream.append(next.text);
              return;
            }

          },
        },true,continuation?.proposal.tracks
      );
      if (!ownsTurn()) return;
      retryable.current = null;
      setErrorFix(false);
      const output: AiDjAgentOutputV1 = result.value;
      // A web excerpt should never become next turn's prompt or a route back to personal tools.
      // Keep the answer readable, but only keep source links for the life of the host receipt.
      const researched=trace.steps.some(step=>webTool(step.tool));
      setLastContext(output.localMeasurement ? {phase:'local',history:0,notes:0} : {...disclosure,phase:'answered',windowNote:contextLine(output.droppedTurns)||undefined,...(output.privateScopes?.includes('memory')?{selectedNotes:disclosedNotes,selectedAt}:{}),web:researched,scopes:output.privateScopes,searched:output.searched});
      await settleRequestedWrite();
      if(!ownsTurn()||aborter.signal.aborted)return;
      const rejectedNote=trace.steps.some(s=>s.tool==='dj-suggest-memory'&&s.phase!=='done');
      const blocked=!output.goalStatus&&!output.proposal&&!directCommitted&&!suggestion&&unresolvedReply(trace,vi);
      // A malformed call can be rejected before the host sees it. If another
      // tool succeeded, report the failed save without replacing its music result.
      const issue=memoryIssue??(rejectedNote&&!memoryToolAttempted?'invalid':mode==='off'?'disabled':undefined);
      const memoryFeedback=blocked?undefined:reviewMemoryReply(output.reply,vi,{
        catalogueReadOnly:onlyPublic&&trace.total>0&&trace.total===trace.steps.length&&trace.steps.every(step=>
          step.tool==='dj-search-catalogue'&&step.phase==='done'&&!step.outcome&&!!step.count),
        memoryTurn:true,readOnlyRecall:!!noteLookup,attempted:memoryToolAttempted||rejectedNote,
        standalone:!taskContinues&&!output.proposal&&!output.goalStatus,hasCard:!!suggestion,saved:directCommitted,issue,
      });
      const verifiedReply=memoryFeedback?.text??(blocked||output.reply);
      // A provider that merely promised a save does not get the request or the
      // local failure/duplicate diagnosis back as ordinary history on the next turn.
      const noteSource=memoryToolAttempted||rejectedNote||(!blocked&&verifiedReply!==output.reply);
      const onlySaved=directCommitted&&!verifiedReply&&!output.proposal&&!dayEvidence;
      // No empty bubble, no provider-authored confirmation, no extra persisted status turn.
      // Other musical answers and proposals still render through the ordinary path.
      const partialGoal=partialGoalForTurn(message,output,pinned,sources,
        new Set([...publicPickerRows.keys(),...(continuation?.proposal.tracks.map(t=>t.id)??[])]),
        !picked&&!isolated&&!attachedRole&&!listenerProfile&&!disclosedNotes.length&&!plan.history.length&&!noteSource&&!suggestion&&!dayEvidence&&!noteLookup);
      const finishedGoal=output.goalStatus==='ready'?partialGoalForTurn(message,output,pinned,sources,
        new Set([...publicPickerRows.keys(),...(continuation?.proposal.tracks.map(t=>t.id)??[])]),onlyPublic,true):undefined;
      const verifiedGoal=partialGoal??finishedGoal;
      const finalGoal=onlyPublic&&verifiedGoal&&goalIndex!==undefined?checkpointFor(verifiedGoal,goalIndex):
        !output.proposal&&continuation&&onlyPublic?durableGoal:undefined;
      // A dedicated save is locally visible, not a second path for a stale
      // preference to survive edit/Undo or bypass the explicit sharing switch.
      // A combined save + music request is still a source. Keep it visible locally,
      // but do not give history a second route around expiry, edits or Undo.
      const sourceTurns=finishing?sent.map(t=>t.id===memoryAnchor?{...t,delivery:undefined,taskOutcome:undefined,
        trace:undefined,localActivity:undefined,catalogueEvidence:undefined,messageOnly:true as const}:t):noteSource||output.privateScopes?.includes('memory')
        ? sent.map(t=>t.id===memoryAnchor?{...t,scopeVersion:1 as const,
          ...(noteSource||disclosedNotes.some(n=>t.text.toLowerCase().includes(n.text.toLowerCase()))
            ? {messageOnly:true as const}:{})}:t) : sent;
      const answered=onlySaved?sourceTurns:[...sourceTurns,{ id: nextId(), role: 'assistant' as const, ...boundary, ...(picked?{}:{scopeVersion:1 as const}),
        ...(researched||noteSource||noteLookup?{messageOnly:true as const}:{}),
        ...(profileStamp && !output.localMeasurement && !researched ? {profileStamp}:{}),
        ...(turnRoleStamp&&!output.localMeasurement&&!researched?{roleStamp:turnRoleStamp}:{}),
        ...(roleOffer?{rolePreview:roleOffer}:{}),
        ...(shareLocalTime && !output.localMeasurement && !researched ? {clockRecipient:configNow?.baseUrl}:{}),
        ...(shareStatus && output.privateScopes?.includes('playback_context') ? {hasPlaybackStatus:true as const}:{}),
        ...(libraryRead.active?{libraryRead}:{}),
        text: verifiedReply,...(finishing&&anchored?{trace:anchored.owner.trace,catalogueEvidence:anchored.owner.catalogueEvidence}:{trace}),...(nextPlan?{nextPlan}:{}),...(playerPlan?{playerPlan}:{}),...(suggestedPlan?{scheduleProposal:suggestedPlan}:{}),...(proposedSchedule?{scheduleEdit:proposedSchedule}:{}), ...(noteLookup?{noteLookup}:{}), ...(queueEvidence?{queueEvidence}:{}), ...(queueTimingEvidence?{queueTimingEvidence}:{}), ...(output.goalStatus==='partial'?{taskOutcome:'partial' as const}:output.goalStatus==='ready'?{taskOutcome:'ready' as const}:{}), ...(partialGoal?{partialGoal}:{}),
        ...(shared ? {fromSharedMusic:true} : {}),
        ...(!picked&&(!isolated||shared)&&!output.privateScopes?.length&&resultsByStep.size?{catalogueEvidence:{byStep:resultsByStep,authority:pinned,comparison,...(shared?{phrases}:{})}}:{}),
        ...(!suggestion && !picked && !isolated && !omittedSources.has('notes') && !directCommitted && !noteLookup && noteSource && !memoryFeedback?.quiet?{localNotesDoor:true as const}:{}),
        suggestion:previewPublished?undefined:suggestion, dayEvidence, privateScopes:output.privateScopes, privateRecipient:output.privateScopes?.length ? configNow?.baseUrl : undefined, ...(output.proposal || (resultsByStep.size && (shared||!isolated&&!picked&&!output.privateScopes?.length)) ? { proposal: output.proposal, pickerCandidates:[...publicPickerRows.values()],pickerRecipient:configNow?.baseUrl,pickerAuthority:pinned,originalUniqueArtists:shared?undefined:aiDjQueueGoal(message)?.uniqueArtists } : {}) }];
      await ensureCurrent();await requireAuthority();await verifySharedNotes();await checkDay();verifySharedNotesAtCommit();
      await libraryRead.verify();
      try{
        await persist(answered,reservation,turnSessionId,finalGoal,!!(finalGoal&&continuation&&!output.proposal));
        if(ownsTurn()){
          if(libraryRead.active){
            try{await libraryRead.verify();}catch{
              if(ownsTurn())setEntries(answered.map(e=>e.libraryRead===libraryRead?{...e,libraryExpired:true,proposal:undefined,pickerCandidates:undefined}:e));
              return;
            }
            if(!ownsTurn())return;
          }
          // Commit the full, verified response before any local reveal. Do not
          // perform redacted/replaced phrases or stage a second provider stream.
          const final=answered.at(-1);
          if(!aborter.signal.aborted && final?.role==='assistant' && !dayEvidence && !final.privateScopes?.includes('listening_history') &&
            verifiedReply===output.reply && !output.localMeasurement && !output.goalStatus){
            djStage.finish(final.id,verifiedReply,result.cues??[],!!djSpokenFrame(stream.checkpoint()).text);
          }
          if(feedback&&verifiedReply&&output.reply===verifiedReply&&!output.localMeasurement&&!researched&&final?.role==='assistant')
            observeRhythm(rhythm,feedback.choice);
          setEntries(rows=>preserveReview(answered,rows));
          if(!shared)resetTurnBoundary();
        }
      }
      catch(failure){
        await reconcileRef.current().catch(()=>undefined);
        if(ownsTurn()){
          const resultRow:ChatEntry|undefined=answered.at(-1);
          // A purely public read, no private claims or application changes. Do
          // not retain plans, memory, control capabilities or prior-message text.
          if(failure instanceof DjArchiveWriteError&&checkpointed&&onlyPublic&&interruptedRecipient&&
            !suggestedPlan&&!continuation&&!answer&&!resume&&!roleOffer&&!memoryToolAttempted&&
            !researched&&!directCommitted&&!noteSource&&!libraryRead.active&&!finalGoal&&
            activeBase.current===reservation&&resultRow?.role==='assistant'&&!resultRow.proposal&&
            !resultRow.suggestion&&!resultRow.messageOnly&&!resultRow.privateScopes?.length&&
            resultRow.catalogueEvidence&&resultRow.trace?.steps.every(step=>step.phase==='done'&&step.tool==='dj-search-catalogue')){
            setEntries(rows=>preserveReview(pendingSent,rows));
            setErrorFix(false);setUnsaved({base:reservation,question:memoryAnchor!,answer:resultRow,authority:pinned});
            setError(vi?'Đã nhận câu trả lời nhưng máy chưa lưu được.':'Answer received, but local storage did not confirm.');
            return;
          }
          // Keep the persisted handoff marker visible and excluded from future
          // context. A disk-full final commit must not brick this conversation.
          setEntries(rows=>preserveReview(checkpointed?pendingSent:sent,rows));
          setError(vi?'Không lưu được câu trả lời. Kiểm tra dung lượng máy. DJ không tự gửi lại.':'Could not save the reply. Check storage. The DJ will not resend automatically.');
        }
      }
    } catch (e) {
      const code = (e as { code?: AiErrorCode } | undefined)?.code;
      if (!ownsTurn()) return;
      setLastContext(d=>d?.phase==='prepared'?{...d,phase:'unconfirmed'}:d);
      const refusedFirst = handoffs===1 && ['unauthorized','rate_limited','provider_request_rejected'].includes(code ?? '');
      const uncertain = handoffs>0 && !refusedFirst;
      const showFailure = () => {
        const status=(e as {providerStatus?:number}|undefined)?.providerStatus;
        const gateway=code==='provider_error' && status===502;
        const checked=trace.steps.some(step=>step.phase==='done');
        // A provider-text error can sit with the exact verified local receipt.
        // It stays a normal alert for other failures or if the action isn't visible.
        const anchor=uncertain&&checked&&directCommitted&&memoryAnchor&&
          (code==='provider_error'||code==='transport_error'||code==='incomplete_response'||
            code==='invalid_response'||code==='invalid_output'||code==='timeout')
          ? {session:turnSessionId,entry:memoryAnchor}:undefined;
        const displayFailure=(text:string)=>setError(text,anchor);
        if(uncertain && checked && (code==='invalid_response'||code==='invalid_output')){
          displayFailure(vi?'Lời đáp tiếp theo trống hoặc sai định dạng. Miu không tự lặp lại thao tác.'
            :'The follow-up was empty or malformed. Miu will not rerun the action automatically.');
          setErrorFix(false);return;
        }
        if (uncertain && (gateway || code==='transport_error')) {
          const reason=gateway
            ? (vi?'Cổng API báo lỗi HTTP 502.':'The API gateway returned HTTP 502.')
            : (vi?'Chưa nhận được phản hồi HTTP.':'No HTTP response received.');
          if(checked){
            displayFailure(reason+(vi?' DJ không tự chạy lại công cụ.':' DJ will not automatically rerun tools.'));
            setErrorFix(gateway);failureDoor.current='connection';return;
          }
          displayFailure(reason+(vi?' Chưa rõ máy chủ đã xử lý tin này chưa. DJ không tự gửi lại.'
            :' Delivery is uncertain. DJ will not resend automatically.'));
          setErrorFix(true);
          failureDoor.current='connection';
          return;
        }
        displayFailure(code==='timeout'
          ? (vi ? 'Đã hết thời gian chờ. Bạn có thể tăng thời hạn trong Cài đặt AI.'
                : 'The wait timed out. You can increase the timeout in AI settings.')
          : describeAiDjFailure(code, vi, status, (e as {validationPath?:string}|undefined)?.validationPath));
        setErrorFix(code==='timeout' || isSettingsFixableFailure(code));
        failureDoor.current=code==='timeout'?'behavior':code==='disabled'||code==='consent_required'?'privacy':'connection';
      };
      // No synthetic assistant message. A tool-confirmed, public read-only
      // preview may stay next to the interrupted question. Never restore an
      // operation after Stop/reload or across a stale authority/queue change.
      let localPreview:Partial<ChatEntry>|undefined;
      if(uncertain&&heldPublicDraft&&interruptedRecipient&&interruptedEvidence&&!aborter.signal.aborted&&
        ['incomplete_response','invalid_response','invalid_output','provider_error','transport_error','timeout'].includes(code??'')&&
        trace.steps.at(-1)?.phase==='done'&&trace.steps.at(-1)?.tool==='dj-propose-queue'){
        const held=heldPublicDraft,rows=[...interruptedEvidence.byStep.values()].flat();
        try{
          await ensureCurrent();await checkActiveAuthority.current?.();
          const policy=cataloguePolicyAtDisplay(await readCataloguePrefs());
          if(ownsTurn()&&!aborter.signal.aborted&&held.authority===evidenceView.current.catalogueAuthority&&
            eligibleCatalogueResult(rows,policy.allowed,t=>policy.blocked(t)||latestMusic.current.isBlocked(t)))
            localPreview={proposal:held.proposal,pickerRecipient:held.recipient,pickerAuthority:held.authority,
              pickerCandidates:rows.map(row=>row.track)};
        }catch{/* Count-only status, no stale preview. */}
      }
      const keepPending = () => {
        const active = activeBase.current;
        if (!ownsTurn() || !active || !sameAiDjSession(active,reservation)) return;
        const stopped=explicitlyStopped.current===aborter;
        const evidence=!aborter.signal.aborted && code!=='cancelled' && code!=='consent_required' ? interruptedEvidence : undefined;
        setEntries(rows=>preserveReview(pendingSent,rows).map(e=>{
          if(e.id!==memoryAnchor)return e;
          if(stopped)return {...e,taskOutcome:'stopped',...(trace.total?{trace:closeActivity(trace)}:{})};
          return !aborter.signal.aborted && trace.total
            ? {...e,taskOutcome:'interrupted',trace:closeActivity(trace),catalogueEvidence:evidence,...(evidence?localPreview:undefined)} : e;
        }));
        setErrorFix(false);
        setError('');
      };
      if(libraryRead.stale){
        stream.clear();setPublicSummary('');retryable.current=null;
        if(uncertain)keepPending();
        else{await rollback();if(!ownsTurn())return;restoreInput();}
        setError(vi?'Thư viện đã đổi hoặc không đọc được. Hãy hỏi lại để dùng bài hiện có.':'Saved tracks changed or are unavailable. Ask again for current results.');
        return;
      }
      const offline=disconnectText.current as DroppedReply|undefined;
      if(offline?.owner===aborter && offline.text && uncertain && checkpointed && handoffs===1 &&
        !trace.total && !libraryRead.active && !memoryToolAttempted && !changedNotes && !recallStarted &&
        !durableGoal && !suggestion && interruptedRecipient && verifyOfflineText){
        try{
          await ensureCurrent();
          if(await verifyOfflineText()){
            const partial:ChatEntry={id:nextId(),role:'assistant',text:offline.text,scopeVersion:1,
              interrupted:true,interruptedRecipient,...(turnRoleStamp?{roleStamp:turnRoleStamp}:{})};
            const completed=[...sent,partial];
            await persist(completed,reservation,turnSessionId);
            if(ownsTurn()){
              setEntries(completed);resetTurnBoundary();setErrorFix(false);setError('');
            }
            return;
          }
        }catch{
          await reconcileRef.current().catch(()=>undefined);
          if(!ownsTurn())return;
          keepPending();
          setError(vi?'Chưa lưu được đoạn trả lời. Hãy kiểm tra hội thoại trước khi gửi lại.':
            'Could not save the interrupted text. Review the conversation before sending again.');
          return;
        }
      }
      if (aborter.signal.aborted || code === 'cancelled') {
        retryable.current=null;
        const recallNotice=recallFailure==='changed'
          ? (vi?'Lịch sử đã thay đổi. Hãy hỏi lại để dùng dữ liệu hiện tại.':'History changed. Ask again to use current records.')
          : recallFailure==='unavailable'
            ? (vi?'Không xác minh được lịch sử trên máy. Đã dừng câu trả lời.':'Device history could not be verified. The answer was stopped.')
            : (vi?'Đã dừng câu trả lời.':'Answer stopped.');
        if (uncertain) {
          keepPending();
          if(changedNotes)setError(vi?'Ghi chú dùng trong lượt này đã thay đổi hoặc không đọc được. Đã dừng trước khi gửi bước tiếp theo.':'A note used in this turn changed or could not be read. Stopped before the next send.');
          // The question may already be with the provider. Keep that receipt separate
          // from the local reason we stopped before sending more listening data.
          else if(recallStarted&&explicitlyStopped.current!==aborter)setError(recallNotice);
          return;
        }
        if (!ownsTurn()) return;
        await rollback();if(!ownsTurn())return;
        restoreInput();
        setError(changedNotes ? (vi?'Ghi chú dùng trong lượt này đã thay đổi hoặc không đọc được. Hãy xem lại rồi gửi tiếp.':'A note used in this turn changed or could not be read. Review before sending again.') :
          recallNotice);
        return;
      }
      const checkpoint = stream.checkpoint();
      const prefix = publishedReply(checkpoint);
      stream.clear();
      if (!ownsTurn()) return;
      if (!localPreview && !finishing && !memoryToolAttempted && interruptedRecipient && prefix.trim() && (code==='incomplete_response' || code==='timeout' || code==='provider_error')) {
        try {
          await ensureCurrent();
          await checkActiveAuthority.current?.();
          if (!ownsTurn() || aborter.signal.aborted) return;
          const partial: ChatEntry = {id:nextId(),role:'assistant',text:prefix,scopeVersion:1,
            interrupted:true,interruptedRecipient,...boundary,...(turnRoleStamp?{roleStamp:turnRoleStamp}:{}),...(trace.total?{taskOutcome:'interrupted',trace:closeActivity(trace),catalogueEvidence:interruptedEvidence}:{})};
          const answered = [...sent,partial];
          await persist(answered,reservation,turnSessionId,durableGoal);
          if (ownsTurn()) {
            setEntries(answered);
            if(!shared)resetTurnBoundary();
            if (code==='timeout') showFailure();
            else { setErrorFix(false); setError(''); }
          }
          return;
        } catch {
          if (!ownsTurn()) return;
          if (aborter.signal.aborted) {
            if (uncertain) { keepPending(); return; }
            await rollback();
            if (ownsTurn()) restoreInput();
            return;
          }
        }
      }
      // A locally accepted proposal is not undone by failure in a different remote
      // step. Keep its card with this exact user turn, not in shareable transcript data.
      if(uncertain && suggestion && !aborter.signal.aborted && code!=='consent_required'){
        try{await ensureCurrent();await checkActiveAuthority.current?.();if(!ownsTurn()||aborter.signal.aborted)return;
          setEntries(rows=>preserveReview(pendingSent,rows));
          setErrorFix(false);setError(vi?'Phản hồi bị ngắt. Việc lưu ghi chú do bạn quyết định trên máy.':'Reply interrupted. Only your local action can save a note.');return;
        }catch{if(!ownsTurn())return;}
      }
      // Delivery and diagnosis are independent. An uncertain POST must never be replayed,
      // but the person still needs to know why the reply was not accepted. No provider body.
      if (uncertain) keepPending();
      // A failed note write and a later interrupted music response are independent.
      // Never imply the note was saved or resend either request under this path.
      if (uncertain && memoryIssue && !directCommitted && !aborter.signal.aborted && code!=='consent_required') {
        setErrorFix(false);
        setError(localMemoryReply(vi,false,memoryIssue)+(vi?' Phản hồi tiếp theo bị ngắt.':' The follow-up was interrupted.'));
        return;
      }
      // A verified search is still useful. Its one disclosure row gives the
      // relevant interruption state and opens the results, without a second alert.
      if (uncertain && (interruptedEvidence||finishing) && (code==='incomplete_response'||code==='provider_error'||code==='transport_error'||code==='timeout')) return;
      showFailure();
      if (uncertain) return;
      // A failed prompt is available to retry, but must not also be resent as a history turn.
      const revision=await rollback();if(!ownsTurn())return;
      restoreInput();
      retryable.current=!shared&&!continuation&&!resume&&!picked&&!answer&&revision&&requestAuthority&&retryableAiDjFailure(code as AiErrorCode|undefined)?
        {message,sessionId:turnSessionId,revision,authority:requestAuthority,...boundary}:null;
    } finally {
      // If another turn (or another conversation) took over, it owns `busy`/`activity` now; clearing
      // them here would stop its spinner and blank its streaming text.
      if (ownsTurn()) {
        disconnectText.current=undefined;checkActiveAuthority.current=null;turnScope.current = null;
        controller.current = null;
        setBusy(false);
        setPublicSummary('');
        stream.clear();
        scrollToEnd();
      }
    }
  }, [rhythm,link,refreshReadiness,recovered,recoveredVisible,messageOnly,omittedSources,pickedItem,pickedGrant,busy, hydrated, currentTrack, draft, entries, sessions.length, isBlocked, queue, queueIndex, persist, sources, scrollToEnd, searchAiDjCatalog, suggestionSession, vi]);

  useEffect(()=>{
    if(!resumeTicket || consumedResume.current===resumeTicket) return;
    consumedResume.current=resumeTicket;setResumeTicket(null);
    if(!visible||!branchVisible.current||sessionIdRef.current!==resumeTicket.session.id||
      !sameAiDjSession(activeBase.current,resumeTicket.session))return;
    void send(resumeTicket.text,resumeTicket);
  },[resumeTicket,visible,send]);

  useEffect(()=>onAiOffline(()=>{
    // Abort the transport, retaining this ownership long enough for the existing
    // cancel path to restore unsent input or keep exactly one uncertain receipt.
    const owner=controller.current;
    if(owner&&!owner.signal.aborted&&owner!==explicitlyStopped.current){
      const text=publishedReply(stream.checkpoint());
      if(text)disconnectText.current={owner,text};
    }
    owner?.abort();
    setResumeTicket(null);setPublicSummary('');setContextOpen(false);setBranchMenu(null);
    setPanel(null);setScheduleEdit(undefined);setScheduleProposal(undefined);
    stream.clear();djStage.clear();
  }),[]);
  const stop = () => {
    // Keep ownership so the cancelled branch can distinguish an unsent draft from a handoff.
    disconnectText.current=undefined;explicitlyStopped.current=controller.current;controller.current?.abort();
    setPublicSummary('');
    stream.clear();
  };

  // A per-object gate claims an explicit tap synchronously, before any asynchronous checks.
  // ConfirmationGate protects against replay, but "consumed" isn't
  // evidence that the queue was changed. Bind each face of the receipt.
  const queueActionIds=useRef(new WeakMap<object,string>());
  const queueCardStatus=(proposal:AiDjAgentProposal)=>{
    const state=confirmationGate.status(proposal,'queue');
    if(state!=='done')return state;
    const expected=queueActionIds.current.get(proposal);
    return expected&&entries.some(e=>e.queueReceipt?.id===expected&&e.queueReceipt.status==='applied')?'done':'unknown';
  };
  const undecidedSaves=useRef(new WeakSet<object>());
  const [confirmationGate] = useState(createAiDjConfirmationGate);
  const [selectionFor]=useState(createDraftSelectionCache);
  const revisionOwner=useRef(new WeakMap<readonly Track[],{p:AiDjAgentProposal;base:AiDjSession}>());
  const selectingSaves=useRef(new WeakSet<AiDjAgentProposal>());
  const actionsMounted = useRef(true);
  useEffect(() => { actionsMounted.current = true; return () => { actionsMounted.current = false; }; }, []);
  const [, refreshConfirmation] = useState(0);
  const actionView = { visible, sessionId, entries, likedTracks, playlists, isBlocked, queue, shuffle, repeatMode };
  const liveActionView = useRef(actionView);
  liveActionView.current = actionView;
  // The step metadata survives a reload; playable evidence is local to the completed turn.
  // Reading it neither spends a model request nor changes the current mix/player.
  const visibleCatalogueEvidence=(entry:ChatEntry)=>{
    const ev=entry.catalogueEvidence;
    return visible && !panel && ev?.authority===catalogueAuthority && !entry.privateScopes?.length ? ev : undefined;
  };
  const validateCatalogueRows=async(entry:ChatEntry,ev:CatalogueEvidence,rows:readonly CatalogueEvidenceItem[])=>{
    const valid=()=>sameAiConnection(link)&&actionsMounted.current&&sessionIdRef.current===sessionId&&evidenceView.current.visible&&!evidenceView.current.panel&&
      !branchTicket.current&&evidenceView.current.entries.some(e=>e.id===entry.id&&e.catalogueEvidence===ev)&&
      eligibleCatalogueResult(rows,sources,latestMusic.current.isBlocked);
    if(!valid())return false;
    const base=activeBase.current,epoch=evidenceEpoch.current;
    try{
      const [settings,config,raw]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(),readCataloguePrefs()]);
      await assertAiDjSessionCurrent(sessionId,base);
      const now=aiDjAuthorityAtCommit(settings,config),policy=cataloguePolicyAtDisplay(raw);
      return valid() && epoch===evidenceEpoch.current && sameAiDjSession(base,activeBase.current) &&
        chatRunAuthority(now.settings,now.config)===ev.authority && eligibleCatalogueResult(rows,policy.allowed,policy.blocked);
    }catch{return false;}
  };
  const searchEvidenceFor=(entry:ChatEntry)=>{
    const ev=visibleCatalogueEvidence(entry);
    if(!ev)return;
    const validStep=(ordinal:number)=>eligibleCatalogueResult(ev.byStep.get(ordinal),sources,latestMusic.current.isBlocked);
    return {revision:entry.id+':'+evidenceEpoch.current+':'+[...ev.byStep.keys()].filter(validStep).join(','),
      renderRows:(ordinal:number,shown:readonly {key:string}[],first:React.Ref<View>,collapse:()=>void)=>{
        const rows=ev.byStep.get(ordinal);
        // A result can become a real draft, never replace an accepted/edited card,
        // an import, a committed action, a private turn or a shared-text review.
        if(!rows?.length||entry.proposal||entry.fromSharedMusic||entry.fromFile||entry.messageOnly||
            entry.localAction||entry.queueReceipt||entry.playlistReceipt||!entry.pickerRecipient||
            rows.length!==shown.length||rows.some((r,i)=>shown[i]?.key!==r.row.key))return;
        const allowed=()=>!turnScope.current&&!branchTicket.current&&liveActionView.current.entries.includes(entry)&&
          entry.pickerAuthority===ev.authority&&localActionsAllowed;
        return <DjSearchTray key={entry.id+':'+ordinal} first={first} vi={vi} active={allowed()&&!busy&&!branchBusy}
          rows={rows} validate={track=>allowed()&&rows.some(r=>r.track===track)?validateCatalogueRows(entry,ev,rows):Promise.resolve(false)}
          commit={async(tracks,schedule,owned)=>{
            if(!allowed()||!owned()||!tracks.length||new Set(tracks.map(editionKey)).size!==tracks.length||
              !tracks.every(track=>rows.some(r=>r.track===track))||
              !await validateCatalogueRows(entry,ev,rows)||!allowed()||!owned())return false;
            if(schedule){
              if(tracks.length!==1)return false;
              const track=tracks[0],row=rows.find(r=>r.track===track)!.row;
              const plan=planForPickedSong(vi,scheduleCopy(track),row.title+' '+row.artist);
              setScheduleRequest('');setScheduleEdit(undefined);setScheduleProposal(plan);setPanel('schedules');
            }else{
              const updated={...entry,proposal:{proposalId:nextId(),tracks:[...tracks]},pickerCandidates:rows.map(r=>r.track)};
              const replace=(items:ChatEntry[])=>items.map(e=>e===entry?updated:e);
              liveActionView.current={...liveActionView.current,entries:replace(liveActionView.current.entries)};
              setEntries(replace);collapse();
            }
            return true;
          }}/>;
      },
      selected:entry.proposal?.tracks.map(editionKey),canOpen:validStep,read:async(ordinal:number)=>{
        const rows=ev.byStep.get(ordinal);
        if(rows && await validateCatalogueRows(entry,ev,rows))return rows.map(r=>r.row);
      }};
  };
  const sharedResultsFor=(entry:ChatEntry,previousText:string)=>{
    const ev=visibleCatalogueEvidence(entry);
    if(!ev?.phrases || !entry.messageOnly || !entry.pickerAuthority)return null;
    const incomplete=new Set(entry.trace?.steps.filter(step=>step.outcome==='partial'||step.outcome==='unavailable').map(step=>step.ordinal));
    const groups=sharedSearchGroups(ev,incomplete).filter(group=>!group.items.length||
      eligibleCatalogueResult(group.items,sources,isBlocked));
    const current=entry.proposal;
    const editable=()=>!turnScope.current && !branchTicket.current && liveActionView.current.entries.includes(entry) &&
      (!current || (!current.timedMix && !current.libraryTrackIds?.length && !selectingSaves.current.has(current) &&
        (['save','play','queue'] as const).every(mode=>confirmationGate.status(current,mode)==='ready')));
    const imported=readSharedMusicMessage(previousText);
    return <DjSharedSearchResults vi={vi} groups={groups} tracks={current?.tracks??[]}
      active={!busy && !branchBusy && editable()}
      revise={imported&&!shareDraft&&!busy&&!pickedItem&&!branchBusy ? ()=>openShareReview(imported) : undefined}
      validate={track=>{
        const row=groups.flatMap(group=>group.items).find(item=>item.track===track);
        return row ? validateCatalogueRows(entry,ev,[row]) : Promise.resolve(false);
      }}
      choose={async(group,track)=>{
        if(!editable())return false;
        const tracks=chooseSharedRecording(current?.tracks??[],group,track);
        if(!tracks)return false;
        const rows=[...ev.byStep.values()].flat().filter(row=>tracks.includes(row.track));
        if(tracks.some(t=>!rows.some(row=>row.track===t)) || !await validateCatalogueRows(entry,ev,rows) || !editable())return false;
        const updated={...entry,proposal:{proposalId:nextId(),tracks}};
        const replace=(items:ChatEntry[])=>items.map(e=>e===entry?updated:e);
        liveActionView.current={...liveActionView.current,entries:replace(liveActionView.current.entries)};
        setEntries(replace);
        return true;
      }}/>;
  };
  const recordingComparisonFor=(entry:ChatEntry)=>{
    const ev=visibleCatalogueEvidence(entry),comparison=ev?.comparison;
    if(!ev || !comparison || !eligibleCatalogueResult(comparison.rows,sources,isBlocked))return null;
    return <DjRecordingComparison vi={vi} active={!busy && !branchBusy} comparison={comparison}
      validate={track=>comparison.rows.some(row=>row.track===track) ? validateCatalogueRows(entry,ev,comparison.rows) : Promise.resolve(false)}/>;
  };
  const queueScopeCurrent=(scope:QueueScope)=>{
    const m=latestMusic.current;
    return scope.queue===m.queue && scope.currentIndex===(m.currentTrack?m.queueIndex:-1) && scope.token===queuePlaybackToken();
  };
  const queueTimingCurrent=(e:QueueTimingEvidence,blocked=latestMusic.current.isBlocked)=>{
    const m=latestMusic.current;
    if(!queueScopeCurrent(e.scope) || e.timing.variableOrder!==(m.shuffle||m.repeatMode!=='OFF'))return false;
    const timing=upcomingTiming(m.queue,e.scope.currentIndex,t=>!blocked(t)&&!m.isBlocked(t)&&canCountUpcoming(t,m.isOnline,m.downloads));
    return timing.known===e.timing.known && timing.unknown===e.timing.unknown && timing.skipped===e.timing.skipped;
  };
  const queueEvidenceCurrent=(e:QueueEvidence)=>{
    const m=latestMusic.current;
    return queueScopeCurrent(e.scope) &&
      e.matches.every(({index})=>!m.isBlocked(m.queue[index])&&canCountUpcoming(m.queue[index],m.isOnline,m.downloads));
  };
  const openQueueMatch=async(entry:ChatEntry,index?:number)=>{
    const evidence=index===undefined?entry.queueTimingEvidence:entry.queueEvidence;
    if(!evidence)return;
    const owned=()=>sameAiConnection(link)&&actionsMounted.current && sessionId===sessionIdRef.current && evidenceView.current.visible &&
      !evidenceView.current.panel && !branchTicket.current && evidenceView.current.entries.includes(entry);
    try {
      const [settings,config,raw]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(),readCataloguePrefs()]);
      if(!owned())return;
      if(evidence.authority!==chatRunAuthority(settings,config) || !queueScopeCurrent(evidence.scope))throw Error('Changed queue');
      const policy=cataloguePolicyAtDisplay(raw);
      if (index===undefined) {
        if(!entry.queueTimingEvidence || !queueTimingCurrent(entry.queueTimingEvidence,policy.blocked))throw Error('Changed queue');
        PlayerPaneBus.request('queue');
      } else {
        const m=latestMusic.current,t=m.queue[index];
        if(!entry.queueEvidence || !queueEvidenceCurrent(entry.queueEvidence) ||
          !t || policy.blocked(t) || m.isBlocked(t) || !canCountUpcoming(t,m.isOnline,m.downloads))throw Error('Changed queue');
        PlayerPaneBus.request({kind:'queue',focus:{...evidence.scope,index}});
      }
      setIsPlayerOpen(true);
      onClose();
    } catch {
      if(owned())setError(vi?'Hàng chờ hoặc quyền đã đổi. Hãy tìm lại trong hàng chờ.':'Queue or permissions changed. Search the queue again.');
    }
  };
  const ownsPicker=(entryId:string,proposal:AiDjAgentProposal)=>sameAiConnection(link)&&actionsMounted.current && !branchTicket.current &&
    !turnScope.current && liveActionView.current.visible && liveActionView.current.sessionId===sessionIdRef.current &&
    liveActionView.current.entries.some(e=>e.id===entryId && e.proposal===proposal) &&
    !(['play','queue','save'] as const).some(m=>confirmationGate.status(proposal,m)==='busy');
  const validatePicker=async(entry:ChatEntry,p:AiDjAgentProposal,tracks:readonly Track[],needsCatalogue=false)=>{
    if(!ownsPicker(entry.id,p))return false;
    try{
      if(entry.libraryRead)await entry.libraryRead.verify().catch(()=>{retireLibraryRead(entry.libraryRead!);throw Error('changed_library');});
      const [settings,config]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
      if(!entry.pickerRecipient || config?.baseUrl!==entry.pickerRecipient || !checkAiDjReadiness({settings,config,
        policyVersion:AI_DJ_POLICY_VERSION,...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID,AI_DJ_SEARCH_FEATURE_ID,{needsCatalogue})}).ready)return false;
      const priv=!!(p.libraryTrackIds?.length||p.libraryTrackOrigins?.length);
      if(priv){if(!p.libraryRecipient)return false;await checkAiDjLibraryAccess(p.libraryRecipient);}
      await assertAiDjSessionCurrent(sessionId,sessions.find(s=>s.id===sessionId));
      return entry.libraryRead?.current()!==false && ownsPicker(entry.id,p) && !resolveAiDjConfirmedTracks({...p,tracks},{...liveActionView.current,allowLibrary:priv}).omitted;
    }catch{return false;}
  };
  // A row choice is a local occurrence; the provider never receives the selected list.
  // Check the actual route, policy and transcript, not the fact that an editor is still visible.
  const copyMatchesNow=(proof:SavedDraftCopy)=>{
    try{return savedCopyMatches(proof,Platform.OS==='web'?JSON.parse(window.localStorage.getItem(PLAYLIST_KEY)??'[]'):latestMusic.current.playlists);}
    catch{return false;}
  };
  const retireCopy=(entry:ChatEntry)=>{
    if(!entry.copyProof)return;
    setEntries(es=>es.map(e=>e.id===entry.id&&e.playlistReceipt?.id===entry.playlistReceipt?.id&&e.proposal===entry.proposal&&(!e.copyProof||e.copyProof===entry.copyProof)?{...e,copyExpired:true,copyProof:undefined,proposal:undefined}:e));
    setReceiptHint({id:entry.copyProof.receipt.id,text:vi?'Playlist hoặc quyền đã đổi. Bản gốc không bị sửa.':'The playlist or access changed. The original was not modified.'});
  };
  const checkCopy=async(entry:ChatEntry)=>{
    const proof=entry.copyProof;if(!proof)return true;
    try{const bytes=await AsyncStorage.getItem(PLAYLIST_KEY);
      if(savedCopyMatches(proof,JSON.parse(bytes??'[]'))&&copyMatchesNow(proof))return true;
    }catch{/* Missing or ambiguous records cannot be opened as a fresh public draft. */}
    retireCopy(entry);return false;
  };
  const validateCollab=async(entry:ChatEntry,p:AiDjAgentProposal,tracks:readonly Track[],remote=false,route?:AiTransferBinding)=>{
    const base=activeBase.current,priv=new Set([...(p.libraryTrackIds??[]),...(p.libraryTrackOrigins??[]).map(o=>o.trackId)]);
    if(!base||!entry.pickerAuthority||!visible||panel||!evidenceView.current.visible||evidenceView.current.panel||
      !await validatePicker(entry,p,tracks,remote)||!await checkCopy(entry)||!storedChatAtCommit(base))return false;
    try{
      const [settings,cfg,observed]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(),readCataloguePrefs()]);
      const now=aiDjAuthorityAtCommit(settings,cfg),policy=cataloguePolicyAtDisplay(observed);
      return ownsPicker(entry.id,p)&&evidenceView.current.visible&&!evidenceView.current.panel&&sameAiDjSession(activeBase.current,base)&&
        storedChatAtCommit(base)&&(!entry.copyProof||copyMatchesNow(entry.copyProof))&&entry.pickerAuthority===chatRunAuthority(now.settings,now.config)&&(!route||chatRouteMatches(route,now.config))&&
        tracks.every(t=>!policy.blocked(t)&&(priv.has(t.id)||policy.allowed.some(a=>a===t.source)));
    }catch{return false;}
  };
  const discardPartialBeforeEdit=async(entryId:string,old:AiDjAgentProposal)=>{
    if(actionLock.current||!ownsPicker(entryId,old))return false;
    const source=activeBase.current;
    if(source?.goalCheckpoint && liveActionView.current.entries.at(-1)?.proposal===old){
      try{await persist(liveActionView.current.entries,source,source.id);}
      catch{await reconcileRef.current().catch(()=>{});return false;}
    }
    return !actionLock.current&&ownsPicker(entryId,old);
  };
  const dismissPreview=async(entry:ChatEntry)=>{
    if(!entry.proposal||!await discardPartialBeforeEdit(entry.id,entry.proposal))return;
    setEntries(items=>items.map(e=>e.id===entry.id?{...e,proposal:undefined,partialGoal:undefined}:e));
  };
  const applyPicker=async(entryId:string,old:AiDjAgentProposal,tracks:readonly Track[])=>{
    if(!await discardPartialBeforeEdit(entryId,old))return;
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
      if(!owned()||!await discardPartialBeforeEdit(entry.id,original))return;
      const patch=(items:ChatEntry[])=>items.map(e=>e.id===entry.id&&e.proposal===original?{...e,proposal:revised}:e);
      liveActionView.current={...liveActionView.current,entries:patch(liveActionView.current.entries)};
      setEntries(patch);setError('');
    }catch{if(owned())setError(vi?'Không thể dùng bài kết hoặc bản xem trước này. Hãy chọn lại từ đề xuất mới.':'This closer or preview is no longer available. Choose from a fresh proposal.');}
  };
  const acceptProposal = async (proposal: AiDjAgentProposal, mode: AiDjConfirmAction,restored?:{base:AiDjSession;ticket:DjPartialGoal},
      selection?:{entry:ChatEntry;parent:AiDjAgentProposal;indices:readonly number[]}) => {
    const anchor=selection?.parent??proposal;
    if(selection&&(mode!=='save'||!selection.entry.pickerAuthority||selectionFor(anchor,selection.indices)!==proposal||
      undecidedSaves.current.has(anchor)))return;
    if(actionLock.current||selectingSaves.current.has(anchor))return;
    const owner = sessionId, cardBase=sessions.find(x=>x.id===sessionId);
    const expectedQueue = {queue:liveActionView.current.queue,index:queueIndex,token:queuePlaybackToken()};
    const permitted=queueWork.ticket();
    const sameTarget=()=>sourceEntry?.libraryRead?.current()!==false&&permitted()&&expectedQueue.queue===liveActionView.current.queue&&
      expectedQueue.index===latestMusic.current.queueIndex&&expectedQueue.token===queuePlaybackToken();
    if(restored&&(!recoveredVisible||recovered!==restored||goalRead!==restored.ticket||mode!=='save'||
        proposal!==restored.ticket.proposal||proposal.tracks.length!==restored.ticket.target))return;
    const ownsCard = () => !turnScope.current&&!branchTicket.current && sameAiConnection(link) && actionsMounted.current && liveActionView.current.visible && sessionIdRef.current === owner &&
      liveActionView.current.sessionId === owner && (restored?evidenceView.current.visible&&!evidenceView.current.panel:liveActionView.current.entries.some((entry) => entry.proposal === anchor && (!selection||entry.id===selection.entry.id)));
    if (!ownsCard()) return;
    const sourceEntry = liveActionView.current.entries.find(e => e.proposal === anchor);
    if (sourceEntry?.fromSharedMusic||sourceEntry?.role==='user'&&sourceEntry.delivery&&sourceEntry.proposal) {
      if (!await validateCollab(sourceEntry, anchor, proposal.tracks, true)) {
        if (ownsCard()) setError(vi ? 'Quyền hoặc nguồn nhạc đã đổi. Chưa áp dụng bản nháp.' :
          'Permissions or music sources changed. The draft was not applied.');
        return;
      }
      if (!ownsCard() || selectingSaves.current.has(anchor)) return;
    }
    const complete = confirmationGate.begin(proposal, mode);
    if (!complete) return;
    if(mode==='save')selectingSaves.current.add(anchor);
    refreshConfirmation((n) => n + 1);
    let applied = false;
    try {
      if(restored&&(!await validateRecovered(restored.base)||!storedChatAtCommit(restored.base))){
        setError(vi?'Bản đã giữ không còn hợp lệ; chưa lưu playlist.':'This retained draft changed. No playlist saved.');return;}
      if(proposal.timedMix){
        const entry=liveActionView.current.entries.find(e=>e.proposal===anchor);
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
      if(sourceEntry?.libraryRead){
        try{await sourceEntry.libraryRead.verify();}catch{retireLibraryRead(sourceEntry.libraryRead);return;}
        if(!ownsCard())return;
      }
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
        const originalEntry=selection?.entry??liveActionView.current.entries.find(e=>e.proposal===anchor);
        const origin=originalEntry?.copyProof;
        const title=(originalEntry?.fromSharedMusic ? (vi?'Gửi cho DJ':'Send to DJ') + ' · ' + safe[0].title :
          origin?(vi?'Bản sao · ':'Copy · ')+origin.name:
          (sessions.find((entry) => entry.id === owner)?.title || '').trim() || (vi ? 'Gợi ý từ DJ' : 'From the DJ')).slice(0,80);
        // Claim a stable local result before touching the Library. A recovered/ambiguous
        // claim only supports inspection of this ID; it never redelivers the playlist write.
        const claim=newChatPlaylistReceipt(safe.length);
        const receipt:ChatEntry={id:nextId(),role:'assistant',text:'Saved playlist receipt',playlistReceipt:claim,messageOnly:true,scopeVersion:1,
          ...(isPrivate?{privateScopes:['library'],privateRecipient:proposal.libraryRecipient}:{})};
        const currentEntries=liveActionView.current.entries;
        const pending=[...currentEntries,receipt],recorded=await persist(pending,cardBase,owner);
        if(!ownsCard())return;
        setEntries(pending);setError('');applied=true;
        const saved=await saveChatPlaylist(claim,title.slice(0,80),vi?`AI DJ · ${safe.length} bài, bạn đã duyệt`:
          `AI DJ · ${safe.length} tracks, reviewed by you`,proposal,()=>reviewGuard(recorded,{...receipt,libraryRead:sourceEntry?.libraryRead},ownsCard,restored?.base,selection?{entry:selection.entry,proposal}:undefined),origin?rows=>savedCopyMatches(origin,rows):undefined);
        if(!ownsCard())return;
        if(saved==='not_applied'){
          // The same locked transaction verified the primary stayed unchanged; no ambiguity.
          try{await persist(currentEntries,recorded,owner,cardBase?.goalCheckpoint,cardBase?.goalExhausted);if(ownsCard()){setEntries(currentEntries);applied=false;
            setError(vi?'Không lưu được playlist trên thiết bị. Chưa có thay đổi; bạn có thể thử lại.':
              'Could not save this playlist on your device. Nothing changed; you can try again.');}}
          catch{await reconcileRef.current().catch(()=>undefined);}
          return;
        }
        if(saved==='unknown'){undecidedSaves.current.add(proposal);if(selection)undecidedSaves.current.add(anchor);setReceiptHint({id:claim.id,text:vi?'Hãy kiểm tra, không cần lưu lại.':'Check the result without saving again.'});return;}
        // Only verified public proposals mint a local digest. It neither embeds the
        // contents of the playlist nor confers permission to use any provider later.
        const publicCopyV1=!isPrivate&&!originalEntry?.privateScopes?.length&&originalEntry?.pickerAuthority&&
          !proposal.timedMix?publicCopyDigest(claim,title,safe):undefined;
        const done={...claim,status:'saved' as const,...(publicCopyV1?{publicCopyV1}:{})};
        const settled=pending.map(e=>e===receipt?{...e,playlistReceipt:done}:e);
        try{
          await persist(settled,recorded,owner);
          if(ownsCard()){
            setEntries(settled);setReceiptHint(undefined);
            if(publicCopyV1&&sourceEntry&&!sourceEntry.messageOnly&&!sourceEntry.fromSharedMusic&&!origin&&!restored&&
              !omittedSources.size&&anchor.tracks.length>1)
              observeRhythm(rhythm,selection&&safe.length<anchor.tracks.length?'some':'whole',publicCopyV1);
          }
        }
        catch{await reconcileRef.current().catch(()=>undefined);}
        scrollToEnd();
      } else if (mode === 'play') {
        // Modes belong to the listener; don't turn them off or start a sequence that can't honor its pinned closer.
        const live=liveActionView.current;
        if(timed&&(live.shuffle||live.repeatMode==='ONE')){
          const modes=[live.shuffle?(vi?'phát ngẫu nhiên':'Shuffle'):'',live.repeatMode==='ONE'?(vi?'lặp một bài':'Repeat One'):''].filter(Boolean).join(vi?' và ':' and ');
          setError(vi?`Hãy tắt ${modes} để phát đúng thứ tự và đến bài kết. Bạn vẫn có thể lưu playlist.`:
            `Turn off ${modes} to play in order and reach the closer. You can still save the playlist.`);return;
        }
        if(!sameTarget()){
          setError(vi?'Hàng chờ đã đổi. Hãy kiểm tra trước khi phát.':'Queue changed. Review before playing.');return;
        }
        const outcome = await playTrack(safe[0], safe);
        applied = outcome === 'started';
        if (!ownsCard()) return;
        if (!applied) { setError(vi ? 'Không phát được bài này. Hãy thử lại.' : 'Could not start playback. Try again.'); return; }
        if(applied&&sourceEntry&&!sourceEntry.messageOnly&&!sourceEntry.fromSharedMusic&&!sourceEntry.privateScopes?.length&&!omittedSources.size)observeRhythm(rhythm,'start');
        setError(''); setIsPlayerOpen(true); closeChat();
      } else {
        const append = unqueuedDjEditions(expectedQueue.queue,safe);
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
        let authorized: (()=>boolean)|undefined;
        try {
          if (isPrivate) await checkAiDjLibraryAccess(proposal.libraryRecipient!);
          const settings = await loadAiPlatformSettings();
          await assertAiDjSessionCurrent(owner,recorded);
          await sourceEntry?.libraryRead?.verify();
          const eligible = resolveAiDjConfirmedTracks(proposal,{...liveActionView.current,allowLibrary:isPrivate});
          if(settings.masterEnabled&&settings.enabledFeatureIds.includes('ai-dj')&&!eligible.omitted){
            // A second tab can retire the chat, recipient or exact source
            // while the local claim is being stored. Re-check at commit too.
            const currentReview=await reviewGuard(recorded,{
              ...receipt,libraryRead:sourceEntry?.libraryRead,
              ...(isPrivate?{privateScopes:['library'] as const,privateRecipient:proposal.libraryRecipient}:{}),
            },ownsCard,undefined,sourceEntry?.pickerAuthority?{entry:sourceEntry,proposal}:undefined);
            authorized=()=>{try{return sameTarget()&&currentReview();}catch{return false;}};
          }
        } catch { /* The operation was never handed to the queue. */ }
        if (!ownsCard()) return;
        // This operation may already affect playback once handed to the queue owner.
        // An uncertain receipt must never unlock a second write from the same button.
        applied = true;
        queueActionIds.current.set(proposal,queueReceipt.id);
        const status = authorized?.() ? await appendReviewedQueue(queueReceipt.id,expectedQueue,append,authorized) : 'not_applied';
        applied = status!=='not_applied';
        if (!ownsCard() || status==='unknown') return;
        if(status==='applied'&&sourceEntry&&!sourceEntry.messageOnly&&!sourceEntry.fromSharedMusic&&!sourceEntry.privateScopes?.length&&!omittedSources.size)observeRhythm(rhythm,'append');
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
      if(mode==='save')selectingSaves.current.delete(anchor);
      complete(applied);
      if (ownsCard()) refreshConfirmation((n) => n + 1);
    }
  };

  const reviewGuard=async(base:AiDjSession,e:ChatEntry,stillHere:()=>boolean,restoreBase?:AiDjSession,selection?:{entry:ChatEntry;proposal:AiDjAgentProposal})=>{
    const [initial,config]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load()]);
    const observed=restoreBase||selection?await readCataloguePrefs():null;
    if(!await storedChatStillMatches(base))throw Error('Changed chat');
    const version=sessionsVersion;
    const read=selection?.entry.libraryRead??e.libraryRead;
    if(read)await read.verify().catch(()=>{retireLibraryRead(read);throw Error('expired_library');});
    return ()=>{
      if(read?.current()===false||!stillHere()||!branchVisible.current||branchTicket.current||!aiDjStorageCurrent('sessions',version)||
        !sameAiDjSession(base,activeBase.current)||!storedChatAtCommit(base))return false;
      const live=aiDjAuthorityAtCommit(initial,config);
      if(!live.settings.masterEnabled||!live.settings.enabledFeatureIds.includes(AI_DJ_AGENT_FEATURE_ID))return false;
      if(selection){try{
        const p=cataloguePolicyAtDisplay(observed),privateIds=new Set([...(selection.proposal.libraryTrackIds??[]),...(selection.proposal.libraryTrackOrigins??[]).map(o=>o.trackId)]);
        if((selection.entry.copyProof&&!copyMatchesNow(selection.entry.copyProof))||selection.entry.pickerAuthority!==chatRunAuthority(live.settings,live.config)||
            selection.proposal.tracks.some(t=>p.blocked(t)||(!privateIds.has(t.id)&&!p.allowed.some(a=>a===t.source))))return false;
      }catch{return false;}}
      if(restoreBase){
        try{const cp=restoreBase.goalCheckpoint, p=cataloguePolicyAtDisplay(observed);
          if(!cp||!restoreDjGoalCheckpoint(cp,{sessionId:restoreBase.id,requestIndex:cp.requestIndex,
            request:restoreBase.turns[cp.requestIndex]?.text??'',authority:JSON.stringify([chatRunAuthority(live.settings,live.config),p.revision??'']),
            sources:p.allowed,blocked:t=>p.blocked(t)||latestMusic.current.isBlocked(t)}))return false;}catch{return false;}
      }
      if(!e.privateScopes?.length)return true; // An already-saved local playlist never requires a provider call.
      return e.privateScopes.length===1&&e.privateScopes[0]==='library'&&!!e.privateRecipient&&
        live.config?.baseUrl===e.privateRecipient&&live.settings.modelId===live.config.modelId&&
        live.settings.remoteDataCategories.includes('library')&&live.settings.consents.some(r=>
        r.providerId===live.settings.providerProfileId&&r.featureId===AI_DJ_AGENT_FEATURE_ID&&r.policyVersion===AI_DJ_POLICY_VERSION&&r.categories.includes('library'));
    };
  };

  // This two-stage local receipt is not a command. If the process stops
  // between the app write and receipt, a later render can only say “check”.
  // Never run a write from a restored assistant message.
  const commitLocal=(entry:ChatEntry,kind:LocalAction['kind']):AppendCommit=>async(count,undo,run)=>{
    const base=activeBase.current,owner=sessionIdRef.current,plan=entry.nextPlan,p=entry.proposal;
    const before=entry.localAction;
    const owns=()=>sameAiConnection(link)&&actionsMounted.current&&branchVisible.current&&
      sessionIdRef.current===owner&&liveActionView.current.sessionId===owner&&liveActionView.current.visible&&
      !turnScope.current&&!branchTicket.current&&!evidenceView.current.panel&&latestMusic.current.isOnline&&
      liveActionView.current.entries.some(v=>v.id===entry.id&&v.localAction===before&&
        (kind==='order'?!!plan&&v.nextPlan===plan:!!p&&v.proposal===p&&ownsPicker(entry.id,p)&&!selectingSaves.current.has(p)));
    if(!base||!owns()||actionLock.current||!sessionWritable||entry.scopeVersion!==1||entry.fromFile||
      (undo?before?.kind!==kind||before.state!=='applied'||before.count!==count:
        before!==undefined&&before.state!=='undone'))return 'not_applied';
    actionLock.current=true;
    setBranchBusy(true);
    const patch=(rows:ChatEntry[],action?:LocalAction)=>rows.map(e=>e.id===entry.id?{...e,localAction:action}:e);
    let status:AppendStatus='not_applied',recorded:AiDjSession|undefined;
    const pending:LocalAction={kind,count,state:undo?'reversing':'pending'};
    try{
      const initial=liveActionView.current.entries;
      recorded=await persist(patch(initial,pending),base,owner,base.goalCheckpoint,base.goalExhausted);
      const reserved=recorded;
      const valid=()=>owns()&&sameAiDjSession(activeBase.current,reserved);
      if(valid()){
        status='unknown';
        try{
          status=await run(async()=>{
            if(!valid())return ()=>false;
            if(kind==='append'&&p){
              const library=!!(p.libraryTrackIds?.length||p.libraryTrackOrigins?.length);
              return reviewGuard(reserved,{...entry,privateScopes:library?['library']:undefined,privateRecipient:p.libraryRecipient},
                valid,undefined,{entry,proposal:p});
            }
            if(!plan||plan.authority!==queueAuthority)return ()=>false;
            const [settings,config,raw]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(),readCataloguePrefs()]);
            if(!await storedChatStillMatches(reserved))return ()=>false;
            const expected=undo?{...plan.window,queue:plan.after}:plan.window;
            return ()=>{
              if(!valid()||!plan.stillOwned?.()||!storedChatAtCommit(reserved)||!aiDjStorageCurrent('sessions',sessionsVersion)||
                !sameWindow(nextWindow(),expected)||!localWindow(expected))return false;
              const current=aiDjAuthorityAtCommit(settings,config);
              return chatRunAuthority(current.settings,current.config)===plan.authority&&
                validNextChoices(plan,nextEligible(cataloguePolicyAtDisplay(raw).blocked));
            };
          });
        }catch{/* A dispatched operation must not be replayed if observation failed. */}
      }
      let final:LocalAction|undefined=pending;
      if(status!=='unknown'){
        final=status==='applied'?{kind,count,state:undo?'undone':'applied'}:before;
        recorded=await persist(patch(initial,final),reserved,owner,base.goalCheckpoint,base.goalExhausted);
      }
      if(owner===sessionIdRef.current&&sameAiDjSession(activeBase.current,recorded)){
        liveActionView.current={...liveActionView.current,entries:patch(liveActionView.current.entries,final)};
        setEntries(rows=>patch(rows,final));
      }
      return status;
    }catch{
      if(recorded&&sessionIdRef.current===owner&&sameAiDjSession(activeBase.current,recorded))
        setEntries(rows=>patch(rows,pending));
      await reconcileRef.current().catch(()=>undefined);
      return recorded?'unknown':'not_applied';
    }finally{
      actionLock.current=false;
      if(!branchTicket.current)setBranchBusy(false);
    }
  };
  const playlistAction=(entry:ChatEntry,inline:boolean)=>{
    const p=entry.proposal;
    if(!p||!!p.playlistHint!==inline||!entry.pickerAuthority||entry.scopeVersion!==1||entry.fromFile||entry.copyProof||
        entry.messageOnly||entry.fromSharedMusic||p.timedMix||(!entry.localAction&&!playlists.some(ownedDestination)))return null;
    return <DjToPlaylist vi={vi} hint={p.playlistHint} proposal={p} playlists={playlists}
      settled={!!entry.localAction&&entry.localAction.state!=='undone'}
      disabled={busy||branchBusy||!isOnline||!!panel||!visible||!sessionWritable||
        entry.localAction?.state==='pending'||entry.localAction?.state==='reversing'} commit={commitLocal(entry,'append')}/>;
  };
  // Player controls are deliberately short-lived. Only a tap on the latest
  // turn may invoke the normal player actions; history cannot replay them.
  const playerCue=(entry:ChatEntry)=>{
    const plan=entry.playerPlan;
    if(!plan||entry!==entries.at(-1)||plan.authority!==queueAuthority||!visible||panel||!isOnline||
      !localActionsAllowed||entry.fromFile||entry.scopeVersion!==1)return null;
    return <DjPlayerCue vi={vi} plan={plan} album={plan.previewAlbum} disabled={busy||branchBusy||!sessionWritable}
      open={()=>{setIsPlayerOpen(true);closeChat();}}
      apply={async(at)=>{
        const base=activeBase.current,owner=sessionIdRef.current;
        const owns=()=>!plan.claimed&&sameAiConnection(link)&&actionsMounted.current&&branchVisible.current&&
          owner===sessionIdRef.current&&liveActionView.current.sessionId===owner&&liveActionView.current.visible&&
          !evidenceView.current.panel&&!branchTicket.current&&!turnScope.current&&!actionLock.current&&
          liveActionView.current.entries.at(-1)?.playerPlan===plan;
        if(!base||!owns())return 'changed';
        const [settings,config,raw]=await Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(),readCataloguePrefs()]);
        if(!await storedChatStillMatches(base))return 'changed';
        const current=aiDjAuthorityAtCommit(settings,config),m=latestMusic.current,now=playerSnapshot();
        if(!owns()||!sameAiDjSession(base,activeBase.current)||!storedChatAtCommit(base)||
          !aiDjStorageCurrent('sessions',sessionsVersion)||chatRunAuthority(current.settings,current.config)!==plan.authority||
          !m.currentTrack||cataloguePolicyAtDisplay(raw).blocked(m.currentTrack)||!localWindow(nextWindow()))return 'changed';
        const status=checkCue(plan.cue,plan.source,now);
        if(status!=='preview')return status;
        const {action,amount}=plan.cue;
        if(action==='lyric'){
          if(at===undefined||!plan.positions?.includes(at)||!plan.cue.phrase||
            !cueMatches(plan.cue.phrase,now?.reading.durationSec,plan.cue.occurrence)?.includes(at))return 'changed';
          plan.claimed=true;plan.selected=at;seekTo(at);
          return 'received';
        }
        plan.claimed=true;
        if(isSeek(plan.cue))seekTo(destination(plan.cue,now!.reading.positionSec!,now!.reading.durationSec));
        else setSleepTimer(action==='sleep'?amount:action==='end_of_track'?'end_of_track':null);
        return 'received';
      }}/>;
  };
  const queueAction=(entry:ChatEntry)=>{
    const plan=entry.nextPlan,receipt=entry.localAction;
    if(!plan||plan.authority!==queueAuthority||!visible||panel||!isOnline||
      (receipt&&receipt.state!=='applied'))return null;
    const applied=receipt?.state==='applied';
    const expected=applied?{...plan.window,queue:plan.after}:plan.window;
    return <DjNextPlan vi={vi} plan={plan} applied={applied} disabled={busy||branchBusy||!sessionWritable}
      stale={!plan.stillOwned?.()||!sameWindow(nextWindow(),expected)||!validNextChoices(plan,nextEligible())}
      apply={()=>commitLocal(entry,'order')(plan.choices.length,applied,async guard=>applyDjOrder(plan,applied,await guard()))}
      open={()=>{PlayerPaneBus.request('queue');setIsPlayerOpen(true);closeChat();}}/>;
  };

  // Only application of an actually reviewed revision updates an eligible public
  // recovery checkpoint. Marking songs or opening/comparing a suggestion never writes.
  const applyCollaborative=async(entry:ChatEntry,p:AiDjAgentProposal,rows:readonly Track[])=>{
    if(actionLock.current)return;
    const binding=revisionOwner.current.get(rows),base=activeBase.current;
    if(!base||!binding||binding.p!==p||!sameAiDjSession(binding.base,base)||p.timedMix||
       rows.length!==p.tracks.length||!await validateCollab(entry,p,[...p.tracks,...rows])||!sameAiDjSession(activeBase.current,base))return;
    const updated:AiDjAgentProposal={...p,tracks:rows,note:undefined};
    let resultingBase=base;
    const last=liveActionView.current.entries.at(-1),cp=base.goalCheckpoint;
    if(!entry.copyProof&&cp&&last?.proposal===p){
      const ticket=await validateRecovered(base),policy=cataloguePolicyAtDisplay(await readCataloguePrefs());
      if(!ticket||ticket.authority!==entry.pickerAuthority||ticket.proposal.tracks.length!==p.tracks.length||
        !ticket.proposal.tracks.every((t,i)=>t.id===p.tracks[i].id)||!await validateCollab(entry,p,rows)||!storedChatAtCommit(base)||
        !sameAiDjSession(activeBase.current,base))return;
      const nextCp=encodeDjGoalCheckpoint({...ticket,proposal:updated,authority:JSON.stringify([ticket.authority,policy.revision??''])},base.id,cp.requestIndex);
      if(!nextCp)return; // Do not report a durable Apply if the new selection cannot safely replace the old checkpoint.
      try{resultingBase=await persist(liveActionView.current.entries,base,base.id,nextCp,base.goalExhausted);}
      catch{await reconcileRef.current().catch(()=>{});return;}
    }
    if(actionLock.current||!ownsPicker(entry.id,p)||!sameAiDjSession(resultingBase,activeBase.current))return;
    revisionOwner.current.set(p.tracks,{p:updated,base:resultingBase}); // Undo is bound to the new revision.
    const patch=(items:ChatEntry[])=>items.map(e=>e.id===entry.id&&e.proposal===p?{...e,proposal:updated,
      partialGoal:e.partialGoal?{...e.partialGoal,proposal:updated}:undefined}:e);
    liveActionView.current={...liveActionView.current,entries:patch(liveActionView.current.entries)};
    setEntries(patch);return updated;
  };
  const collaborativeEditor=(entry:ChatEntry,close:()=>void)=>{
    const p=entry.proposal!;
    const validate=async(rows:readonly Track[],remote=false,route?:AiTransferBinding)=>{
      const ok=await validateCollab(entry,p,rows,remote,route);
      if(!ok&&entry.copyProof&&ownsPicker(entry.id,p))retireCopy(entry);
      return ok;
    };
    return <DjCollaborativeDraft vi={vi} active={visible&&!panel&&!branchBusy&&!busy&&!pickedItem} proposal={p} close={close}
      canRevise={!p.timedMix&&!!sources.length}
      picks={!p.timedMix&&!entry.copyProof&&!entry.messageOnly&&!entry.fromSharedMusic&&!entry.privateScopes?.length&&
        !p.libraryTrackIds?.length&&!p.libraryTrackOrigins?.length&&!omittedSources.size&&rhythm?.owner?
          {rhythm,validate:()=>validate(p.tracks)}:undefined}
      validateReplacement={async(track,plan)=>{
        const binding=revisionOwner.current.get(plan.tracks);
        const exact=plan.changes.some(c=>c.after===track&&plan.tracks[c.index]===track&&p.tracks[c.index]===c.before);
        if(!binding||binding.p!==p||!exact||p.libraryTrackIds?.includes(track.id)||p.libraryTrackOrigins?.some(o=>o.trackId===track.id)||
           !sameAiDjSession(binding.base,activeBase.current))return false;
        return await validate([track])&&sameAiDjSession(binding.base,activeBase.current);
      }}
      validateSample={async track=>p.tracks.includes(track)&&!p.libraryTrackIds?.includes(track.id)&&
        !p.libraryTrackOrigins?.some(o=>o.trackId===track.id)&&await validate([track])}
      saveState={indices=>{
        const sel=selectionFor(p,indices);
        return !sel?'none':undecidedSaves.current.has(p)||undecidedSaves.current.has(sel)?'unknown':
          selectingSaves.current.has(p)?'busy':confirmationGate.status(sel,'save');
      }}
      save={async indices=>{
        const sel=selectionFor(p,indices);if(!sel)return;
        if(!await validate(sel.tracks)){setError(vi?'Lựa chọn hoặc nguồn đã đổi. Chưa lưu playlist.':'Selection or sources changed. No playlist saved.');return;}
        await acceptProposal(sel,'save',undefined,{entry,parent:p,indices});
      }}
      revise={async(keepIndices,text,signal)=>{
        const start=activeBase.current;
        const validateRoute=async(route?:AiTransferBinding)=>{
          if(signal.aborted||!sameAiDjSession(start,activeBase.current)||!await validate(p.tracks,true,route)||!sameAiDjSession(start,activeBase.current))throw Error('Expired draft');
        };
        const retained=!!(!entry.copyProof&&start?.goalCheckpoint&&liveActionView.current.entries.at(-1)?.proposal===p);
        // Retainable drafts must not offer a change that can only be applied by
        // dropping their recovery record. Respect all existing source permissions.
        const result=await requestDjDraftRevision({proposal:p,keepIndices,text,vi,sources:retained?sources.filter(s=>s==='itunes'):sources,signal,validate:validateRoute,
          search:searchAiDjCatalog,isBlocked:t=>latestMusic.current.isBlocked(t)||(retained&&!isRetainableDjRecording(t)),uniqueArtists:entry.originalUniqueArtists});
        if(start&&result.changes.length&&!signal.aborted&&sameAiDjSession(activeBase.current,start))revisionOwner.current.set(result.tracks,{p,base:start});
        return result;
      }}
      apply={async(expected,tracks)=>{
        if(expected!==p||p.timedMix||tracks.length!==p.tracks.length||!await validate([...p.tracks,...tracks]))return;
        return applyCollaborative(entry,p,tracks);
      }}
    />;
  };
  // Adopt only the local projection of a grounded checkpoint. This does not reissue its
  // request, add an event to the provider history, or create a playlist. Explicitly
  // applied edits replace that same grounded public checkpoint, with the original grant.
  const editRecovered=async()=>{
    const r=recovered;if(!r||!recoveredVisible||goalRead!==r.ticket||!await validateRecovered(r.base)||
      !storedChatAtCommit(r.base)||!evidenceView.current.visible||evidenceView.current.panel||
      sessionIdRef.current!==r.base.id||turnScope.current||branchTicket.current||activeBase.current?.revision!==r.base.revision)return;
    const p=r.ticket.proposal,cfg=await customProviderConfigRepository.load();
    if(!cfg||!storedChatAtCommit(r.base)||!evidenceView.current.visible||evidenceView.current.panel||
       turnScope.current||branchTicket.current||sessionIdRef.current!==r.base.id||!sameAiDjSession(r.base,activeBase.current))return;
    const newEntry:ChatEntry={id:nextId(),role:'assistant',text:vi?'Bản nháp đã giữ trên máy.':'Draft retained on this device.',
      messageOnly:true,scopeVersion:1,proposal:p,pickerCandidates:p.tracks,pickerRecipient:cfg.baseUrl,
      initiallyEditing:true,pickerAuthority:r.ticket.authority,originalUniqueArtists:aiDjQueueGoal(r.ticket.request)?.uniqueArtists};
    setEntries(es=>es.at(-1)?.proposal?es:[...es,newEntry]);
  };
  // Resolve only an app-owned receipt by ID in the already loaded Library. No catalogue
  // lookup, source text or automatic sharing. Opening the editor does the primary read.
  const eligibleCopyRows=useMemo(()=>{
    const result=new Map<string,typeof playlists[number]>();
    if(!catalogueAuthority||!chatRecipient)return result;
    for(const e of entries){if(e.copyExpired||e.privateScopes?.length||!e.playlistReceipt?.publicCopyV1)continue;
      const row=publicCopyRow(e.playlistReceipt,playlists);
      if(row&&row.tracks.every(t=>sources.some(s=>s===t.source)&&!isBlocked(t)))result.set(e.id,row);
    }return result;
  },[catalogueAuthority,chatRecipient,entries,playlists,sources,isBlocked,prefs.blacklist]);
  const copyCanShow=(e:ChatEntry)=>eligibleCopyRows.has(e.id)&&(!e.copyProof||e.copyProof.authority===catalogueAuthority);
  const openSavedCopy=async(entry:ChatEntry)=>{
    const row=eligibleCopyRows.get(entry.id),r=entry.playlistReceipt,base=activeBase.current,ticket=++receiptInspections.current;
    if(!row||!r||!catalogueAuthority||!chatRecipient)return;
    const proof:SavedDraftCopy={receipt:r,name:row.name,tracks:row.tracks,authority:catalogueAuthority,recipient:chatRecipient};
    const binding={...entry,copyProof:proof};
    const owns=()=>ticket===receiptInspections.current&&actionsMounted.current&&evidenceView.current.visible&&!evidenceView.current.panel&&
      sameAiDjSession(activeBase.current,base)&&!turnScope.current&&!branchTicket.current&&!searchState.current.shown&&liveActionView.current.entries.includes(entry);
    if(!proof||!base||!owns()||!copyCanShow(entry))return;
    try{
      const [cfg,settings,raw]=await Promise.all([customProviderConfigRepository.load(),loadAiPlatformSettings(),readCataloguePrefs()]);
      await assertAiDjSessionCurrent(base.id,base);
      if(!owns()||!await checkCopy(binding)||!owns())return;
      const now=aiDjAuthorityAtCommit(settings,cfg),policy=cataloguePolicyAtDisplay(raw);
      if(chatRunAuthority(now.settings,now.config)!==proof.authority||!storedChatAtCommit(base)||!copyMatchesNow(proof)||
          proof.tracks.some(t=>policy.blocked(t)||!policy.allowed.some(a=>a===t.source))){retireCopy(binding);return;}
      const copy:AiDjAgentProposal={proposalId:'copy:'+entry.id,tracks:[...proof.tracks]};
      setEntries(es=>es.map(e=>e===entry?{...e,copyProof:proof,proposal:copy,pickerAuthority:proof.authority,pickerRecipient:proof.recipient}:e));
      setReceiptHint(undefined);
    }catch{if(owns())retireCopy(binding);}
  };
  const closeSavedCopy=(entry:ChatEntry)=>{
    ++receiptInspections.current;
    setEntries(es=>es.map(e=>e.id===entry.id&&e.proposal===entry.proposal?{...e,proposal:undefined,copyProof:undefined}:e));
  };
  const inspectSavedPlaylist=async(entry:ChatEntry)=>{
    const receipt=entry.playlistReceipt,base=activeBase.current,owner=sessionIdRef.current;
    if(!receipt||!base||turnScope.current||branchTicket.current)return;
    const ticket=++receiptInspections.current;
    const here=()=>ticket===receiptInspections.current&&actionsMounted.current&&liveActionView.current.visible&&
      !turnScope.current&&!branchTicket.current&&!evidenceView.current.panel&&!searchState.current.shown&&owner===sessionIdRef.current&&liveActionView.current.entries.includes(entry);
    try{
      const guard=await reviewGuard(base,entry,here),open=receipt.status==='saved';
      const outcome=await inspectDjPlaylist(receipt,open,guard);
      if(!here())return;
      if(outcome==='verified'&&open){setReceiptHint(undefined);closeChat();return;}
      if(outcome==='verified'){
        const next=liveActionView.current.entries.map(e=>e===entry?{...e,playlistReceipt:{...receipt,status:'saved' as const}}:e);
        const saved=await persist(next,base,owner);if(here()&&sameAiDjSession(activeBase.current,saved)){setEntries(next);setReceiptHint(undefined);}
        return;
      }
      setReceiptHint({id:receipt.id,text:outcome==='missing'?(vi?'Không tìm thấy playlist này trong Thư viện.':'This playlist is not in your Library.'):
        (vi?'Chưa thể mở đúng playlist. Không có thay đổi nào.':'Could not verify this playlist. Nothing was changed.')});
    }catch{if(here())setReceiptHint({id:receipt.id,text:vi?'Chưa thể kiểm tra playlist này.':'Could not check this playlist.'});}
  };

  const inspectQueueReceipt = async (entry: ChatEntry) => {
    const receipt = entry.queueReceipt;
    if (!receipt || receipt.status!=='unknown') return;
    const base = activeBase.current, owner = sessionId;
    const stillReadable=()=>!!base&&owner===sessionIdRef.current&&base===activeBase.current&&
      evidenceView.current.visible&&!evidenceView.current.panel&&!turnScope.current&&!actionLock.current&&
      !branchTicket.current&&!modeWriting.current&&liveActionView.current.entries.includes(entry);
    if(!stillReadable())return;
    const status = await readQueueAppendReceipt(receipt.id,receipt.count).catch(()=>'unknown' as const);
    if(!stillReadable())return;
    if (status==='unknown') {
      setNoteLine(vi?'Chưa xác nhận được lượt này. Mở hàng chờ kiểm tra trước khi thêm lại.'
        :'No confirmation is available for this action. Open the current queue to check.');
      return;
    }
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
  const rememberMessage = async (source:ChatEntry) => {
    if(actionLock.current||!sessionWritable||branchTicket.current||turnScope.current||noteWriteBusy.current||modeWriting.current||!hydrated)return;
    const owner=sessionId,base=activeBase.current,at=entries.indexOf(source);
    if(!base||at<0||!branchVisible.current||source.role!=='user'||source.fromFile||readSharedMusicMessage(source.text))return;
    const whole=source.text.trim();
    let clipped=whole.slice(0,AI_DJ_MEMORY_MAX_NOTE_LENGTH).trimEnd();
    if(/[\ud800-\udbff]$/.test(clipped))clipped=clipped.slice(0,-1).trimEnd();
    const note=createMemoryNote(clipped);
    if(!note){setNoteLine(vi?'Không lưu được câu này.':'That message cannot be kept.');return;}
    if(base.goalCheckpoint?.requestIndex===at){
      setNoteLine(vi?'Hãy hoàn tất hoặc bỏ bản mix đang chờ trước khi lưu câu này.':'Finish or dismiss the pending mix before keeping this message.');
      return;
    }
    // A manually saved message may already have an ordinary, untagged
    // answer. Keep both readable, but close the transcript replay path
    // before committing the note. If storage fails between writes, leave
    // the safer projection in place. No request, receipt or playlist replay.
    const ticket={},epoch=aiDjStorageVersion('sessions');
    branchTicket.current=ticket;setBranchBusy(true);
    const current=()=>branchTicket.current===ticket&&branchVisible.current&&owner===sessionIdRef.current&&aiDjStorageCurrent('sessions',epoch);
    try{
      await assertAiDjSessionCurrent(owner,base);
      if(!current()||!sameAiDjSession(base,activeBase.current))return;
      const protectedRows=entries.map((row,i)=>{
        if(row.messageOnly||row.fromFile||row.playlistReceipt||row.queueReceipt)return row;
        if(i!==at&&!(i===at+1&&row.role==='assistant'))return row;
        return {...row,messageOnly:true as const};
      });
      if(protectedRows.some((v,i)=>v!==entries[i])){
        const saved=await persist(protectedRows,base,owner,base.goalCheckpoint,base.goalExhausted);
        if(!current())return;
        setEntries(protectedRows);retryable.current=null;followUp.current=undefined;
        if(!storedChatAtCommit(saved))throw Error('Changed conversation');
      }
      if(!await saveNotes({kind:'add',note,baseNotes:notes})||!current())return;
      setNoteLine(clipped.length<whole.length
        ? (vi?'Đã lưu phần đầu câu này. Cặp tin gốc chỉ còn để đọc trên máy.':'Kept the beginning. The original exchange stays on device.')
        : (vi?'Đã lưu vào điều DJ nhớ. Cặp tin gốc chỉ còn để đọc trên máy.':'Saved to DJ notes. The original exchange stays on device.'));
    }catch{
      if(current()){
        setNoteLine(vi?'Chưa lưu ghi chú. Hãy kiểm tra lại hội thoại.':'Note not saved. Check this conversation and try again.');
        await reconcileRef.current().catch(()=>undefined);
      }
    }finally{
      if(branchTicket.current===ticket){branchTicket.current=null;setBranchBusy(false);}
    }
  };

  const applyMode=async(next:ConversationMode)=>{
    const id=sessionIdRef.current,base=activeBase.current;
    if(actionLock.current||modeWriting.current||turnScope.current||branchTicket.current||!hydrated||!sessionWritable||pickedItem)return false;
    modeWriting.current=true;
    try{
      if((base?.responseMode??'standard')===next){await assertAiDjSessionCurrent(id,base);return true;}
      // Dropping the only customization on an untouched blank chat must not leave an invisible chat.
      const emptyReset=next==='standard'&&base&&!base.turns.length&&!base.rewound;
      const all=await mutateAiDjSession(id,base,emptyReset?undefined:{...(base??{...createSession(),id,title:deriveSessionTitle([],vi)}),responseMode:next,updatedAt:Date.now()},sessionsVersion);
      if(id!==sessionIdRef.current||!sameAiDjSession(activeBase.current,base))return false;
      activeBase.current=all.find(s=>s.id===id);setSessions(all);return true;
    }catch{await reconcileRef.current().catch(()=>undefined);return false;}
    finally{modeWriting.current=false;}
  };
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
      const text=entry.role==='user' ? readSharedMusicMessage(entry.text) ?? entry.text : entry.text;
      // Expo's web legacy fallback can report success if execCommand returns false.
      // Prefer an acknowledged write or an honest selectable-text fallback.
      if(Platform.OS==='web'){
        if(typeof navigator==='undefined'||typeof navigator.clipboard?.writeText!=='function')throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(text);
      }else if(!await Clipboard.setStringAsync(text))throw new Error('Clipboard unavailable');
      if(stillHere()){closeOptions();setNoteLine(vi?'Đã sao chép văn bản.':'Text copied.');}
    }catch{if(stillHere()){closeOptions();setNoteLine(vi?'Không thể sao chép. Hãy chọn văn bản để sao chép thủ công.':'Could not copy. Select the text to copy it manually.');}}
  };
  const localActionsAllowed = !messageOnly && !pickedItem && !editPending;
  const journalAllowed=localActionsAllowed&&!omittedSources.size&&journalDjAvailable()&&!!readiness?.ready&&!branchBusy&&hydrated&&!busy;
  useEffect(()=>{
    if(panel!=='journal')journalBase.current=undefined;
    else if(!visible||!journalAllowed)setPanel(null);
  },[panel,visible,journalAllowed]);
  // Only the visibly labelled manual shortcuts remain; no natural-language memory
  // request is consumed in front of the provider when Chat is available.
  const memoryAction=localActionsAllowed ? chatMemoryAction(draft,{online:readiness?.ready===true,sharedRecall:(shareMemory||shareRequested)&&!omittedSources.has('notes')}) : undefined;
  const playerAction = localActionsAllowed ? chatPlayerAction(draft) : undefined;
  const canUsePlayerAction = localActionsAllowed && hydrated && !panel && !busy && !branchBusy;
  const hasQueue=canUsePlayerAction && (!!currentTrack || queue.length>0);
  const suggestions=vi
    ? ['Nhạc không lời để tập trung', hasQueue ? 'Hàng chờ còn bao lâu?' : 'Gợi ý vài bản jazz nhẹ']
    : ['Instrumental music for focus', hasQueue ? 'How long is the queue?' : 'Suggest some mellow jazz'];

  // This starter is local, remains editable and never auto-sends.
  const learnedStarter=localActionsAllowed&&!omittedSources.size&&rhythm?.owner?
    rhythmStarter(rhythm,vi,hasQueue):undefined;
  if(learnedStarter)suggestions[0]=learnedStarter;

  const runPlayerAction = (action: ChatPlayerAction) => {
    if (!canUsePlayerAction) return;
    const timing = upcomingTiming(queue, currentTrack ? queueIndex : -1, track =>
      !isBlocked(track) && canCountUpcoming(track, isOnline, downloads)
    );
    if (playerAction) setDraft('');
    setLastContext({phase:'local', history:0, notes:0});
    setNoteLine(queueTimingReply(timing, shuffle, repeatMode, vi));
  };
  const finderShortcut = !pickedItem && !editPending ? listeningFinderRequest(draft) : undefined;
  const finderAction = !sessionWritable||!readiness?.ready ? finderShortcut : undefined;
  const openFinder=()=>{
    if(!finderShortcut||busy||branchBusy||!hydrated||panel)return;
    if(messageOnly || omittedSources.has('listening')){setNoteLine(vi?'Lịch sử nghe đang tắt cho tin này.':'Listening history is off for this message.');return;}
    Keyboard.dismiss();setFinderClues(finderShortcut);setPanel('listening-finder');
  };
  const [finderClues,setFinderClues]=useState<ListeningClues>();
  useEffect(()=>{if(!visible && panel==='listening-finder'){setPanel(null);setFinderClues(undefined);}},[visible,panel]);
  // A timing phrase is a local shortcut, never a reason to hijack Send.
  // Keep the local-only path when no provider is ready, and one contextual
  // choice above the composer otherwise (no extra permanent control).
  const historyShortcut=localActionsAllowed && !finderShortcut ? scheduleHistoryRequest(draft) : undefined;
  const scheduleShortcut=localActionsAllowed && !finderShortcut && !historyShortcut && musicScheduleRequest(draft);
  const useLocalSchedule=!readiness?.ready || !sessionWritable;
  const historyAction=useLocalSchedule ? historyShortcut : undefined;
  const scheduleAction=useLocalSchedule && scheduleShortcut;
  const reviewLocalSchedule=()=>{
    if((!scheduleShortcut&&!historyShortcut)||busy||branchBusy||!hydrated||panel)return;
    Keyboard.dismiss();
    if(historyShortcut){
      setScheduleHistory({query:historyShortcut});
      setDraft('');setNoteLine('');setPanel('schedule-history');return;
    }
    setScheduleProposal(undefined);setScheduleEdit(undefined);setScheduleRequest(draft);setPanel('schedules');
  };
  const scheduleComposer=useRef<{id:string;empty:boolean;panel:typeof panel}>({id:'',empty:false,panel:null});
  scheduleComposer.current={id:sessionId,panel,empty:!!(visible&&localActionsAllowed&&!draft&&!busy&&!branchBusy&&hydrated&&!editPending&&!pickedItem)};
  const askAboutPrompt = scheduleComposer.current.empty ? (text:string)=>{
    const current=scheduleComposer.current;
    if(!current.empty||current.id!==sessionId||current.panel!==panel||!text.trim()||text.length>500)return;
    retryable.current=null;
    setDraft(old=>old||text);setPanel(null);
    setNoteLine(vi?'Đã đưa vào ô chat. Sửa rồi bấm Gửi khi bạn muốn.':'In the composer. Edit and send when you choose.');
  }:undefined;
  const composerDisabled = !!panel || busy || branchBusy || !hydrated || !draft.trim() ||
    (!finderAction && !memoryAction && !playerAction && !scheduleAction && !historyAction && (!sessionWritable || !readiness?.ready ||
      (!!pickedItem && pickedGrant?.item !== pickedItem)));
  const localActionLabel = finderAction ? (vi?'Tìm trên máy':'Find on device') : historyAction ? (vi?'Tra kết quả lịch':'Find schedule results') : scheduleAction ? (vi ? 'Duyệt lịch' : 'Review schedule') : playerAction
    ? (vi ? 'Tính trên máy' : 'Check on device')
    : memoryAction?.kind === 'draft'
    ? (vi ? 'Xem lại ghi chú' : 'Review note')
    : (vi ? 'Mở ghi chú' : 'Open notes');
  const submitComposer = () => {
    if (composerDisabled) return;
    if (finderAction) {openFinder();return;}
    if (historyAction||scheduleAction) {reviewLocalSchedule();return;}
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
    setNoteLine(memoryAction.kind==='draft'?(vi?'Bản nháp trên máy. Kiểm tra nội dung rồi bấm Thêm ghi chú để lưu.':'Local draft. Review the text, then choose Add note to save.'):'');
    setPanel('memory');
  };
  const undoSemanticNote=async(entry:ChatEntry)=>{
    const receipt=entry.semanticReceipt;
    if(!receipt||typeof receipt==='string'||noteWriteBusy.current)return;
    const owner=sessionIdRef.current;noteWriteBusy.current=true;
    try{
      const latest=await mutateAiDjMemoryNote(receipt.previous
        ? {kind:'correct',base:receipt.row,note:receipt.previous}
        : {kind:'remove',base:receipt.row},receipt.version);
      if(owner!==sessionIdRef.current)return;
      setNotes(latest);setEntries(rows=>rows.map(e=>e.id===entry.id?{...e,reviewedNoteSaved:undefined,semanticReceipt:'undone'}:e));
    } catch(e){
      if(owner!==sessionIdRef.current)return;
      if(e instanceof AiDjMemoryConflict)setEntries(rows=>rows.map(r=>r.id===entry.id?{...r,reviewedNoteSaved:undefined,semanticReceipt:'changed'}:r));
      else setError(vi?'Chưa hoàn tác được trên máy. Hãy kiểm tra Bộ nhớ.':'Undo could not be confirmed. Check Memory.');
    } finally {noteWriteBusy.current=false;}
  };
  const {width:windowWidth,height:windowHeight,fontScale}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  const [inputFocused,setInputFocused]=useState(false);
  const room=useDjRoomViewport(visible&&online&&panel!=='schedules',windowWidth,windowHeight,insets.bottom,
    !ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off');
  const compactRoom=room.roomHeight<465;
  const lowMenu=contextOpen&&compactRoom;
  const narrowDock=room.roomHeight<180;
  const sessionTitle=activeGoalSession?.title;
  const showTitle=sessionTitle && (entries.length>2 || !!readSharedMusicMessage(entries[0]?.text??'') ||
    sessionTitle!==deriveSessionTitle(entries,vi));
  const title=showTitle&&sessionTitle ? sessionTitle : vi?'Nói với DJ':'Talk to the DJ';
  const emptyRoom=entries.length===0 && !busy && !shareDraft && !pickedItem && !!readiness?.ready &&
    sessionWritable && !editPending && !error;
  const currentStyle=activeBase.current?.responseMode??'standard';
  const [introVoice,setIntroVoice]=useState<Awaited<ReturnType<typeof getMiuIntroVoice>>>();
  const personalWelcome=visible&&online&&hydrated&&emptyRoom&&!panel&&!messageOnly&&!omittedSources.size&&currentStyle==='standard';
  useEffect(()=>{
    if(!personalWelcome){setIntroVoice(undefined);return;}
    let generation=0;
    const check=()=>{
      const own=++generation;
      void getMiuIntroVoice().then(value=>{if(own===generation)setIntroVoice(value);});
    };
    const roleOff=onDjRoleChange(check),introOff=watchMiuIntro(check);
    check();
    return ()=>{++generation;roleOff();introOff();};
  },[personalWelcome,sessionId,catalogueAuthority]);
  // Keep Miu beside the title outside the transcript and the keyboard.
  const compactInvite=inputFocused||!!draft.trim();
  const welcome=mascot&&emptyRoom&&!compactInvite&&windowHeight>=540&&fontScale<1.7;
  const tightHeader=windowWidth<430||windowWidth/fontScale<310;
  // In a short wide room use the width, not another row above the score.
  // The full title remains the description of the Conversations target.
  const shortWideHeader=windowWidth>=480&&room.roomHeight<390;
  const headerInset=tightHeader?3:10;
  const sleeveSize=windowWidth<355?42:48;
  const miuSize=sleeveSize-7;
  // Leave the whole masthead to a long saved title on phones. The imprint
  // identifies a fresh room, but isn't another line to read above every chat.
  const roomImprint=room.roomHeight>=530&&windowWidth/fontScale>=290&&
    (!showTitle||windowWidth>=620||(!tightHeader&&title.length<21));
  // Only a deliberate line break opens the writing surface. Don't switch
  // layout on every automatic wrap or during keyboard/chrome changes.
  const writingPad=!panel&&!busy&&!contextOpen&&!pickedItem&&room.roomHeight>=560&&draft.trim().includes('\n');
  const chromeMotion=Platform.OS==='web'&&!ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off'
    ? roomSurfaceTransition : undefined;
  const sendVerb=vi?'Gửi':'Send';
  const hasLocalComposerAction=!!(finderAction||memoryAction||playerAction||scheduleAction||historyAction);
  const namedComposerAction=hasLocalComposerAction?localActionLabel:editPending?(vi?'Gửi bản sửa':'Send edit'):undefined;
  const sendLabel=hasLocalComposerAction?localActionLabel:pickedItem
    ? (vi?'Gửi câu hỏi kèm mục này':'Send question with this item') : namedComposerAction??sendVerb;
  // The scope list scrolls above the editor, never on top of it. Short
  // keyboard windows still leave enough room to see the last response.
  const menuHeight=Math.max(89,Math.min(330,room.roomHeight*(compactRoom ? .43 : .47)));
  // The displayed text, receipt and expression must observe the same revocation.
  const canShowMusic=(entry:ChatEntry)=>!!entry.privateScopes?.includes('music_details')&&
    !!musicRecipient&&musicRecipient===entry.privateRecipient&&
    (!entry.privateScopes?.includes('library')||receiptLibrary===musicRecipient);
  const privateReplyHidden=(entry:ChatEntry)=>
    entry.libraryExpired || entry.libraryRead?.stale ||
    entry.privateScopes?.includes('library')&&(!receiptLibrary||entry.privateRecipient!==receiptLibrary)||
    entry.privateScopes?.includes('music_details')&&!canShowMusic(entry)||
    entry.dayEvidence&&!visibleEvidence.has(entry.id)||
    entry.privateScopes?.includes('listening_history')&&
      (!evidenceRecipient||entry.privateRecipient!==evidenceRecipient);
  const tail=entries.at(-1);
  const savedReplyNotice=errorNotice.anchor?.session===sessionId&&errorNotice.anchor.entry===tail?.id&&
    tail?.trace?.total&&!tail.libraryRead&&tail.delivery==='unconfirmed'&&tail.taskOutcome==='interrupted'&&
    (tail.reviewedNoteSaved&&typeof tail.semanticReceipt!=='string'||tail.semanticReceipt==='undone')
    ? errorNotice.anchor:undefined;
  // A fresh mix can also have a saved checkpoint. Only show the recovery
  // gesture when the recovery row itself is present, not over a new draft.
  const showGoalRecovery=!hasNewer&&!tail?.proposal&&!!activeGoalSession?.goalCheckpoint&&!busy&&!panel&&!pickedItem&&!messageOnly;
  const reviewMix=!hasNewer&&!!tail?.proposal&&!tail.playlistReceipt&&!privateReplyHidden(tail);
  const exceptionLabel=messageOnly?(vi?'Chỉ dùng tin này':'This message only'):(vi?'Bỏ '+omittedSources.size+' nguồn cho tin này':'Excluded sources for this message: '+omittedSources.size);
  // The exception belongs to this editor, not account permissions. Use a
  // short visible label when the keyboard leaves little room for the reply.
  const exceptionText=compactRoom&&windowWidth/fontScale<360&&!messageOnly
    ? (vi?'Bỏ '+omittedSources.size+' nguồn':omittedSources.size+' excluded '+(omittedSources.size===1?'source':'sources'))
    : exceptionLabel;
  const leavePanel=()=>{
    if (historyOpen && historyNavigation.current?.saving()) return;
    if(historyOpen)historyPick.current=undefined;
    setRolePreview(undefined);setPanel(null);
    if (Platform.OS==='web') requestAnimationFrame(()=>{
      (panel==='history'?historyButton:contextButton).current?.focus();
    });
  };
  const backToChat=()=>{
    if(historyOpen && historyNavigation.current?.dismissAction())return;
    if(panel==='schedules' && scheduleBack.current?.back(leavePanel))return;
    if(panel==='schedule-history' && historyBack.current){historyBack.current();return;}
    leavePanel();
  };
  const nestedHistory=historyOpen && historyManaging;
  const nestedSchedule=panel==='schedules'&&(scheduleView==='runs'||scheduleView==='editor');
  const showContext=!!readiness?.ready;
  const shortcutHint = vi ? 'Ctrl/⌘ + Enter để gửi' : 'Ctrl/⌘ + Enter to send';
  const blocked=readiness && !readiness.ready;
  // On web the outgoing sheet owns a focus trap until its animation ends.
  // Home can freeze first. Release just that portal on the Settings handoff;
  // the session, draft and any in-flight turn still live in this component.
  if(Platform.OS==='web' && !visible && activeTab==='settings')return null;
  // When reading older messages, reuse the empty composer's inactive arrow
  // instead of covering the message options directly above it.
  const jumpInComposer=away&&!panel&&!busy&&!draft&&!editPending&&!pickedItem;
  const visibleWindowNote=readiness?.ready?lastContext?.windowNote:undefined;
  const privacyDetails=(<Tap style={styles.privacyNote} accessibilityRole="button" accessibilityLabel={vi?'Cài đặt AI & Quyền riêng tư':'AI & Privacy settings'}
    accessibilityHint={visibleWindowNote} aria-describedby={visibleWindowNote?'dj-window-note-detail':undefined}
    onPress={()=>openChatSettings(blocked && readiness.blockedBy!=='read_unavailable' ? aiDjSetupDoor(readiness.blockedBy) : undefined)}>
            <Ionicons name="shield-checkmark-outline" size={16} color={UI.text2}/>
            <View style={{flex:1,minWidth:0,gap:3}}>
              <Text style={styles.privacyTitle}>{vi?'Cài đặt AI & Quyền riêng tư':'AI & Privacy settings'}</Text>
              {readiness?.ready && chatRecipient && <Text testID="dj-settings-recipient" style={styles.sessionTitle}>{chatRecipient}</Text>}
              {readiness?.ready && <Text testID="dj-chat-disclosure" style={styles.privacyText}>{lastContext?describeChatDisclosure(vi,lastContext):
               (vi?'Tin nhắn gửi tới endpoint bạn chọn.':'Messages go to your chosen endpoint.')}</Text>}
              {visibleWindowNote && <Text testID="dj-context-window-note" nativeID="dj-window-note-detail"
                style={styles.privacyText}>{visibleWindowNote}</Text>}
            </View><Ionicons name="chevron-forward" size={13} color={UI.text2}/>
          </Tap>);
  if(!online)return null;
  return (
    <SheetModal
      visible={visible}
      onClose={closeChat}
      canGestureClose={()=>{if(contextOpen){closeContext();return false;}if(menuId.current){closeOptions();return false;}if(panel){backToChat();return false;}return true;}}
      title={vi ? 'Nói với DJ' : 'Talk to the DJ'}
      subtitle={busy?(vi?'DJ đang trả lời. Bạn có thể đóng và quay lại; bấm Dừng để huỷ.':'The DJ is working. You can leave and return; press Stop to cancel.'):undefined}
      closeLabel={vi ? 'Đóng' : 'Close'}
      headerContent={<View style={[styles.sessionBar,tightHeader&&styles.tightBar,!panel&&roomImprint&&styles.roomMasthead,
        {paddingLeft:insets.left+headerInset,paddingRight:insets.right+headerInset}]} testID="dj-header">
          {panel ? <>
            <Tap onPress={backToChat} style={styles.backLink} accessibilityRole="button"
              accessibilityLabel={nestedHistory?(vi?'Về lịch sử':'Back to history'):nestedSchedule?(vi?'Về lịch':'Back to schedules'):(vi?'Về hội thoại':'Back to conversation')}>
              <Ionicons name="chevron-back" size={20} color={UI.text}/>
              <Text numberOfLines={1} style={styles.backText}>{nestedHistory?(vi?'Lịch sử':'History'):nestedSchedule?(vi?'Lịch':'Schedules'):(vi?'Hội thoại':'Chat')}</Text>
            </Tap>
            {panel==='shared-music' && <Tap onPress={discardSharedDraft} accessibilityRole="button" style={styles.headerIcon}
              accessibilityLabel={vi?'Bỏ đoạn nhập':'Discard shared text'}>
              <Ionicons name="trash-outline" color={UI.text2} size={19}/>
            </Tap>}
          </> : <>
            <Tap onPress={closeChat} style={styles.headerIcon} feedback="opacity" accessibilityRole="button" accessibilityLabel={vi?'Đóng':'Close'}>
              <Ionicons name="close-outline" size={23} color={UI.text2}/>
            </Tap>
            <Tap ref={historyButton} accessibilityRole="button" accessibilityLabel={vi?'Danh sách cuộc trò chuyện':'Conversations'}
              aria-describedby={showTitle?'dj-current-title':undefined}
              accessibilityHint={(showTitle?title+'. ':'')+(vi?'Xem hoặc tìm lại hội thoại':'Browse or search conversations')}
              style={[styles.sessionTitleWrap,tightHeader&&styles.tightTitleWrap]} feedback="opacity"
              onPress={()=>{Keyboard.dismiss();setHistoryNotice('');setPanel('history');}}>
              {mascot&&!welcome&&<View testID="dj-room-miu-sleeve" pointerEvents="none" aria-hidden
                style={[styles.sleeve,{width:sleeveSize,height:sleeveSize}]}>
                <DjChatCompanion performance={djStage} animate={miuMotion} busy={busy}
                  source={stream} log={liveActivity} phase={livePhase} id={tail&&!privateReplyHidden(tail)?tail.id:undefined} size={miuSize}
                  rest={tail?.taskOutcome==='stopped'?'stopped':tail?.interrupted||tail?.taskOutcome==='interrupted'||
                    tail?.delivery==='unconfirmed'?'interrupted':error?'failed':inputFocused||draft?'listening':
                    reviewMix?'review':showGoalRecovery&&recoveredVisible?'recover':'idle'}/>
              </View>}
              <View style={styles.mastheadCopy}>
                {roomImprint&&<Text style={styles.roomImprint} numberOfLines={1} aria-hidden>MIU / HOLYSIC</Text>}
                <Text nativeID="dj-current-title" numberOfLines={shortWideHeader?1:2}
                  style={[styles.brand,{fontFamily:DISPLAY_SERIF},(tightHeader||shortWideHeader)&&styles.shortBrand]}>{title}</Text>
              </View>
              <Ionicons name="chevron-down" size={tightHeader?11:13} color={UI.text2}/>
            </Tap>
          </>}
          {panel==='find'&&<Text numberOfLines={1} style={{flex:1,textAlign:'right',paddingRight:12,fontSize:14,color:UI.text2}}>{title}</Text>}
          {historyOpen && busy && <Tap onPress={stop} testID="dj-stop-run" style={styles.headerIcon}
            accessibilityRole="button" accessibilityLabel={vi?'Dừng':'Stop'}>
            <Ionicons name="stop-circle-outline" size={25} color={UI.gold}/>
          </Tap>}
          {((historyOpen&&!busy&&!historyManaging)||(!panel&&!!entries.length))&&<Tap onPress={newSession} style={styles.headerIcon} feedback="opacity"
            accessibilityRole="button" accessibilityLabel={vi?'Cuộc trò chuyện mới':'New conversation'}>
            <Ionicons name="create-outline" size={20} color={UI.text2}/>
          </Tap>}
          {!panel&&!pickedItem&&<Tap ref={contextButton} feedback="opacity" testID="dj-context-menu" accessibilityRole="button"
            accessibilityLabel={vi?'Tuỳ chọn Chat':'Chat options'} aria-expanded={contextOpen} accessibilityState={{expanded:contextOpen}}
            onPress={()=>{
              if(contextOpen){closeContext();return;}
              backToException.current=false;
              if(menuId.current)closeOptions(false);
              Keyboard.dismiss();setContextOpen(true);
            }}
            style={styles.headerIcon}>
            <View style={[styles.optionGlyph,contextOpen&&styles.activeOptionGlyph]}>
              <Ionicons name="ellipsis-horizontal" size={21} color={contextOpen?UI.gold:UI.text2}/>
            </View>
          </Tap>}
        </View>}
    >
      <View ref={room.ref} onLayout={room.onLayout} collapsable={false}
        style={[styles.column,{paddingLeft:insets.left,paddingRight:insets.right,paddingBottom:room.overlap}]}>
        {!panel&&!pickedItem&&contextOpen&&<ScrollView testID="dj-chat-options" style={[styles.moreSheet,{maxHeight:menuHeight}]}
          {...sourceKeys} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.optionList}>
          {!busy&&<>
          {activeGoalSession&&entries.length>0&&<Tap testID="dj-find-thread" accessibilityRole="button" style={styles.optionRow}
            onPress={()=>{setContextOpen(false);setPanel('find');}}>
            <Ionicons name="search-outline" size={18} color={UI.text2}/>
            <Text style={styles.optionLabel}>{vi?'Tìm trong cuộc trò chuyện':'Find in this chat'}</Text>
          </Tap>}
          {showContext&&<View style={styles.scopeRows}>
            {!messageOnly&&<Tap ref={scopeEntryButton} testID="dj-context-sources" accessibilityRole="button"
              aria-expanded={sourceOptions} aria-controls={sourceOptions?'dj-turn-sources':undefined}
              accessibilityState={{expanded:sourceOptions}}
              onPress={()=>setSourceOptions(v=>!v)} style={styles.optionRow}>
              <Ionicons name="layers-outline" size={18} color={UI.text2}/>
              <Text style={styles.optionLabel}>{vi?'Nguồn cho tin này':'Sources for this message'}</Text>
              <Ionicons name={sourceOptions?'chevron-up':'chevron-down'} size={15} color={UI.text2}/>
            </Tap>}
            {!messageOnly&&sourceOptions&&<View nativeID="dj-turn-sources" style={styles.scopeSources}>
              <Text style={styles.scopeHint}>{vi?'Bỏ nguồn cho lượt này, không đổi quyền đã lưu.':'Exclude sources for this turn without changing saved permissions.'}</Text>
              {([
                ['profile',vi?'Tên gọi và kiểu trình phát':'Preferred name and player style'],
                ['history',vi?'Lịch sử Chat':'Chat history'],['notes',vi?'Ghi chú':'Notes'],
                ['player',vi?'Đang phát và hàng chờ':'Player and queue'],
                ['library',vi?'Thư viện':'Library'],['listening',vi?'Lịch sử nghe':'Listening history'],
              ] as const).map(([source,label])=>{
                const excluded=omittedSources.has(source);
                return <Tap key={source} accessibilityRole="checkbox" aria-checked={excluded}
                  accessibilityLabel={(vi?'Bỏ ':'Exclude ')+label} accessibilityState={{checked:excluded}}
                  style={styles.scopeChoice} onPress={()=>{
                    retryable.current=null;
                    setOmittedSources(previous=>{
                      const next=new Set(previous);
                      if(next.has(source))next.delete(source);else next.add(source);
                      return next;
                    });
                  }}>
                  <Ionicons name={excluded?'checkbox-outline':'square-outline'} size={19} color={excluded?UI.gold:UI.text2}/>
                  <Text style={[styles.optionLabel,styles.scopeLabel]}>{(vi?'Bỏ ':'Exclude ')+label}</Text>
                </Tap>;
              })}
            </View>}
            <Tap ref={messageOnly?scopeEntryButton:undefined} testID="dj-context-isolate" accessibilityRole="button"
              accessibilityLabel={messageOnly?(vi?'Dùng lại ngữ cảnh thường':'Use normal context again'):(vi?'Chỉ dùng tin này':'Use only this message')}
              accessibilityHint={vi?'Không dùng tin cũ, ghi chú, trạng thái phát hoặc thư viện cho lượt này. Không đổi quyền đã lưu.':'Leaves out earlier messages, notes, playback and library for this turn. Does not change saved permissions.'}
              onPress={()=>{setMessageOnly(!messageOnly);retryable.current=null;closeContext();}} style={styles.optionRow}>
              <Ionicons name="lock-closed-outline" size={17} color={messageOnly?UI.gold:UI.text2}/>
              <Text style={styles.optionLabel}>{messageOnly?(vi?'Dùng lại nguồn đã chọn':'Use selected sources again'):(vi?'Chỉ dùng tin này':'This message only')}</Text>
            </Tap>
          </View>}
          <Tap accessibilityRole="button" style={styles.optionRow} onPress={()=>{setContextOpen(false);onOpenComposer();}}>
            <Ionicons name="list-outline" size={18} color={UI.text2}/><Text style={styles.optionLabel}>{vi?'Soạn một bản mix':'Design a mix'}</Text>
          </Tap>
          {localActionsAllowed && <Tap testID="ai-dj-workbench-open" accessibilityRole="button" style={styles.optionRow}
            onPress={() => { setContextOpen(false); onOpenWorkbench(); }}>
            <Ionicons name="albums-outline" size={18} color={UI.text2}/>
            <View style={{flex: 1}}>
              <Text style={styles.optionLabel}>{vi ? 'Công thức & bản mix nháp' : 'Mix recipes & drafts'}</Text>
              {!!mixStatus && <Text style={{fontSize: 12, color: UI.text2}}>{mixStatus}</Text>}
            </View>
          </Tap>}
          {localActionsAllowed&&<Tap accessibilityRole="button" accessibilityLabel={vi?'Lịch DJ':'DJ schedules'} style={styles.optionRow}
            onPress={()=>{setContextOpen(false);setScheduleProposal(undefined);setScheduleEdit(undefined);setScheduleRequest('');setPanel('schedules');}}><Ionicons name="calendar-outline" size={17} color={UI.text2}/><Text style={styles.optionLabel}>{vi?'Lịch DJ':'DJ schedules'}</Text></Tap>}
          {journalAllowed&&<Tap accessibilityRole="button" testID="dj-open-journal" style={styles.optionRow}
            onPress={()=>{journalBase.current=activeBase.current;setContextOpen(false);setPanel('journal');}}>
            <Ionicons name="book-outline" size={17} color={UI.text2}/><Text style={styles.optionLabel}>{vi?'Tìm ngày trong nhật ký':'Find dates in journal'}</Text>
          </Tap>}
          <Tap accessibilityRole="button" testID="dj-open-memory" accessibilityLabel={vi?'Điều DJ nhớ':'What the DJ remembers'}
            style={styles.optionRow} onPress={()=>{setContextOpen(false);setPanel('memory');}}>
            <Ionicons name="bookmark-outline" size={17} color={UI.text2}/><Text style={styles.optionLabel}>{vi?'Điều DJ nhớ':'What the DJ remembers'}</Text>
          </Tap>
          <Tap accessibilityRole="button" testID="dj-open-roles" accessibilityLabel={vi?'Vai trò của DJ':'DJ roles'}
            disabled={branchBusy||!hydrated||!sessionWritable} onPress={()=>{setRolePreview(undefined);setContextOpen(false);setPanel('style');}} style={styles.optionRow}>
            <Ionicons name="options-outline" size={17} color={UI.text2}/>
            <View style={styles.optionBody}>
              <Text style={styles.optionLabel}>{vi?'Vai trò của DJ':'DJ roles'}</Text>
              <Text style={styles.panelHint}>{responseStyleLabel(vi,currentStyle)}</Text>
            </View><Ionicons name="chevron-forward" size={14} color={UI.text2}/></Tap>
          {Platform.OS==='web'&&windowWidth>=650&&<Text style={styles.panelHint}>{shortcutHint}</Text>}
          </>}
          {privacyDetails}
        </ScrollView>}
        {Platform.OS!=='ios'&&<Text testID="dj-auto-memory-announcer" aria-live="polite" accessibilityLiveRegion="polite"
          style={{position:'absolute',width:1,height:1,overflow:'hidden',fontSize:1}}>{visible&&!panel?autoAnnouncement:''}</Text>}
        {visible&&panel==='find'&&activeGoalSession&&<DjThreadSearch key={sessionId} vi={vi} source={activeGoalSession}
          onPick={index=>{
            if(branchVisible.current&&evidenceView.current.panel==='find'&&sessionIdRef.current===activeGoalSession.id&&
              sameAiDjSession(activeBase.current,activeGoalSession)&&!turnScope.current){
              openSession(activeGoalSession,index);
            }
          }}/>}
        {visible&&panel==='style'&&<AiDjConversationMode key={sessionId} vi={vi} mode={currentStyle} preview={rolePreview}
          onSaved={()=>{if(rolePreview)setEntries(es=>es.map(e=>e.rolePreview===rolePreview?{...e,rolePreview:undefined}:e));setRolePreview(undefined);}}
          disabled={busy||branchBusy||!hydrated||!sessionWritable} apply={applyMode} onClose={backToChat}/>}

        {visible&&replayId&&activeReplay&&visibleEvidence.has(replayId)&&!panel?
          <ScrollView style={{flex:1,minHeight:0}} keyboardShouldPersistTaps="handled"><ListeningDayReplay key={replayId} day={activeReplay.date} onClose={closeReplay}
            assertCurrent={()=>guardReplay(replayId,activeReplay,sessionId,replayEpoch,replayTicket)}/></ScrollView> : historyOpen ? (
          <DjConversationList ref={historyNavigation} key={sessionsVersion} vi={vi}
            rows={listedSessions} hits={matchingSessions} currentId={sessionId} running={busy}
            hasDraft={!!draft || !!pickedItem} pendingDraft={id=>sameDjDraftLease(parked.get(id)?.lease,draftLease)} writable={sessionWritable && hydrated && !branchBusy}
            query={historyQuery} notice={historyNotice} pendingSearch={!!historyQuery.trim() && !verifiedSearch}
            failedSearch={!!verifiedSearch?.failed} onQuery={q=>{historyPick.current=undefined;setHistoryNotice('');setHistoryQuery(q);}}
            onRetry={()=>{historyPick.current=undefined;setHistoryNotice('');setCheckedSearch(undefined);setSearchRefresh(n=>n+1);}}
            onOpen={hit=>void openHit(hit)} onEdit={editHistory} onManage={setHistoryManaging}>
            {!!listedSessions.length && <View style={styles.historyFoot}>
              <Text style={styles.panelHint}>{vi
                ? `${listedSessions.length} cuộc trò chuyện trên máy · ${entries.length} tin trong cuộc hiện tại. Không tự xoá theo thời gian. DJ chỉ nhận phần ngữ cảnh được phép.`
                : `${listedSessions.length} chats on device · ${entries.length} messages in this chat. No automatic expiry. The DJ receives only permitted context.`}</Text>
            </View>}
          </DjConversationList>
        ) : null}

        {visible && panel==='shared-music' && shareDraft && <DjSharedMusicReview vi={vi}
          value={shareDraft.text} onChange={text=>setShareDraft({...shareDraft,text})}
          truncated={shareDraft.trimmed} omitted={shareDraft.omitted} recipient={chatRecipient}
          ready={!!catalogueAuthority} hasSources={!!sources.length} disabled={busy||branchBusy||!hydrated||!sessionWritable}
          error={error} onSettings={()=>onOpenSettings(aiDjSetupDoor(readiness?.blockedBy??'consent_required'))}
          onSend={()=>{
            const outgoing=makeSharedMusicMessage(shareDraft.text);
            if(!outgoing || !catalogueAuthority || !sources.length || turnScope.current || modeWriting.current || noteWriteBusy.current || branchTicket.current)return;
            discardSharedDraft();
            void send(outgoing);
          }}/>}
        {visible&&journalAllowed&&panel==='journal'&&<ScrollView ref={journalScroll} style={{flex:1,minHeight:0}}
          contentContainerStyle={styles.panel} keyboardShouldPersistTaps="handled">
          <JournalDj key={sessionId} scrollUp={()=>journalScroll.current?.scrollTo({y:0,animated:false})}
            current={()=>evidenceView.current.visible&&evidenceView.current.panel==='journal'&&sessionId===sessionIdRef.current&&
              !branchTicket.current&&!turnScope.current&&sameAiDjSession(journalBase.current,activeBase.current)&&
              (!journalBase.current||storedChatAtCommit(journalBase.current))}/>
        </ScrollView>}
        {visible && panel==='listening-finder' && localActionsAllowed && finderClues && <ListeningFinder initial={finderClues} onClose={()=>setPanel(null)}/>}
        {visible && panel==='schedules' && localActionsAllowed ? <MusicSchedulePanel vi={vi} request={scheduleRequest} proposal={scheduleProposal} onAskDj={askAboutPrompt}
          onRetireProposal={()=>{
            setEntries(es=>es.map(e=>scheduleProposal&&e.scheduleProposal===scheduleProposal?{...e,scheduleProposal:undefined}:e));
            setScheduleProposal(undefined);setScheduleRequest('');
          }} editIntent={scheduleEdit} onRetireEdit={()=>{setEntries(es=>es.map(e=>scheduleEdit&&e.scheduleEdit===scheduleEdit?{...e,scheduleEdit:undefined}:e));setScheduleEdit(undefined);}}
          initialRunReview={scheduleRunReview} onRetireRunReview={()=>setScheduleRunReview(undefined)}
          onReturnToRun={position=>{setScheduleHistory(position);setPanel('schedule-history');}}
          navigation={scheduleBack} onViewChange={setScheduleView}/> : null}
        {visible && panel==='schedule-history' && localActionsAllowed ?
          <MusicScheduleHistory vi={vi} outerBack requestBack={historyBack} initial={scheduleHistory.query}
            initialOpened={scheduleHistory.opened} initialShown={scheduleHistory.shown} initialNotice={scheduleHistory.notice} onAskDj={askAboutPrompt} onClose={leavePanel}
            onReviewSchedule={review=>{
              setScheduleRequest('');setScheduleProposal(undefined);setScheduleEdit(undefined);
              setScheduleRunReview(review);setPanel('schedules');
            }}/>:null}
        {memoryOpen ? (
          <ScrollView ref={notePanel} testID="dj-memory-panel" style={{flex:1,minHeight:0}} contentContainerStyle={styles.panel} keyboardShouldPersistTaps="handled">
            <Text style={styles.panelTitle}>
              {(vi ? 'Điều DJ nhớ' : 'What the DJ remembers') + ` · ${notes.length}/${AI_DJ_MEMORY_MAX_NOTES}`}
            </Text>
            <Text style={styles.panelHint}>
              {shareRequested
                ? (vi ? 'DJ dùng lại điều bạn trực tiếp nhờ nhớ từ khi bật chia sẻ, với cùng mô hình. Điều DJ tự nhận ra vẫn chỉ nằm trên máy.'
                    : 'DJ can reuse details you explicitly ask to keep after enabling sharing, with the same model. Inferred notes stay on this device.')
                : shareMemory
                ? vi ? 'DJ có thể gửi ghi chú phù hợp nếu còn chỗ trong ngữ cảnh. Quyền được kiểm lại trước mỗi lần gửi.' : 'Relevant notes may be shared if they fit the context budget. Permission is checked before each send.'
                : vi ? 'Đang tắt: ghi chú không được gửi đi. Bật trong AI & Quyền riêng tư.' : 'Off: notes are not sent. Enable in AI & Privacy.'}
            </Text>
            <View style={styles.noteRow}>
              <TextInput
                ref={noteInput} accessibilityLabel={vi?'Nội dung ghi chú':'Note text'} value={noteDraft}
                editable={!noteSaving} onChangeText={text => { if (!noteDraft && !editingNote) newDraftBase.current=notes; setNoteDraft(text); }}
                placeholder={vi ? 'Điều bạn muốn Miu nhớ' : 'What should Miu remember?'}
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
            <DjMemoryNotebook vi={vi} notes={notes} busy={noteSaving}
              shareManual={shareMemory} shareRequested={shareRequested} selected={lastContext?.selectedNotes} selectedAt={lastContext?.selectedAt}
              editing={editingNoteId||(noteDraft.trim()?'new':undefined)}
              onEdit={note=>{
                setEditingNote(note);setNoteDraft(note.text);setNoteConflict(null);setNoteLine('');
                notePanel.current?.scrollTo({y:0,animated:false});
                requestAnimationFrame(()=>noteInput.current?.focus());
              }}
              onConfirm={async(note,period)=>{
                if(await saveNotes({kind:'confirm',base:note,period}))
                  setNoteLine(vi?'Đã cập nhật thời hạn.':'Updated the note lifetime.');
              }}
              onRemove={async note=>{
                if(!await saveNotes({kind:'remove',base:note}))return;
                setEntries(items=>items.map(e=>e.semanticReceipt && typeof e.semanticReceipt==='object' && e.semanticReceipt.row.id===note.id
                  ? {...e,semanticReceipt:undefined,reviewedNoteSaved:undefined}:e));
                setNoteLine(vi?'Đã xoá ghi chú trên máy. Tin nhắn cũ vẫn còn.':'Note deleted on this device. Existing messages were kept.');
                if(editingNoteId===note.id){setEditingNote(null);setNoteConflict(null);setNoteDraft('');}
              }}/>
            {!!noteLine&&<Text accessibilityLiveRegion="polite" style={styles.panelHint}>{noteLine}</Text>}
          </ScrollView>
        ) : null}

        <View style={panel?{display:'none'}:{flex:1,minHeight:0,position:'relative'}}>
        <ScrollView testID="dj-transcript" ref={scroll} style={{flex:1,minHeight:0}}
          contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false}
          // Freeze BEFORE the first native delta. A queued stream commit must
          // not pull against the finger. RN Web reports drag on programmatic
          // scrolling, so the offset check below is authoritative there.
          onScrollBeginDrag={Platform.OS==='web'?undefined:()=>{dragging.current=true;}}
          onScrollEndDrag={Platform.OS==='web'?undefined:()=>{dragging.current=false;}}
          onMomentumScrollBegin={Platform.OS==='web'?undefined:()=>{dragging.current=true;}}
          onMomentumScrollEnd={Platform.OS==='web'?undefined:()=>{dragging.current=false;}}
          onLayout={({nativeEvent:{layout}})=>{
            const widthChanged=viewportWidth.current>0&&layout.width!==viewportWidth.current;
            viewportWidth.current=layout.width;
            if(Platform.OS==='web'&&widthChanged&&!panel&&branchVisible.current&&!pendingAnchor.current&&!pageMotion.current){
              const node=scroll.current?.getScrollableNode() as HTMLElement|undefined;
              const focus=node?.ownerDocument.activeElement as HTMLElement|undefined;
              // Reflow can move a keyboard-focused control outside this viewport
              // without a new focus event. Reveal only that control, without
              // calling focus again or interfering with ordinary reading.
              if(node&&focus&&focus!==node&&focus.tabIndex>=0&&node.contains(focus)&&focus.matches(':focus-visible')){
                const item=focus.getBoundingClientRect(), room=node.getBoundingClientRect();
                const delta=item.top<room.top+4?item.top-room.top-4:
                  item.bottom>room.bottom-4?item.bottom-room.bottom+4:0;
                if(delta&&item.height>0&&item.height<=room.height-8){
                  const top=Math.max(0,Math.min(node.scrollHeight-node.clientHeight,node.scrollTop+delta));
                  if(Math.abs(top-node.scrollTop)>0.5){
                    follow(false);resizeFocusOffset.current=top;node.scrollTop=top;
                  }
                }
              }
            }
            // Keyboard and multiline input shrink the viewport without adding a
            // message. Follow only a live tail, never a history/search position.
            if(!panel&&!contextOpen&&(entries.length||busy))scrollToEnd();
          }}
          scrollEventThrottle={16} onScroll={({nativeEvent:e})=>{
            if(panel||!branchVisible.current||readingPlace.current)return;
            const resizedTo=resizeFocusOffset.current;resizeFocusOffset.current=undefined;
            const movedForFocus=resizedTo!==undefined&&Math.abs(resizedTo-e.contentOffset.y)<=2;
            if(!hasNewer&&!pageMotion.current&&!pendingAnchor.current&&!movedForFocus){
              const intent=tailIntent(e,previousOffset.current,previousHeight.current,dragging.current,previousViewport.current);
              if(intent!==undefined)follow(intent);
            }
            previousOffset.current=Math.max(0,e.contentOffset.y);
            previousHeight.current=e.contentSize.height;previousViewport.current=e.layoutMeasurement.height;
          }} onContentSizeChange={()=>{
            if(panel||(!entries.length&&!busy))return;
            const tail=sessionId+':'+(entries.at(-1)?.id??'')+':'+(readiness?.blockedBy??'');
            const changed=tail!==measuredTail.current;measuredTail.current=tail;
            // Inspecting the live timeline must not chase its own growing
            // contents. An unanswered search request still needs to be visible.
            if(busy&&inspectingProgress.current&&!currentDjWebRequest())return;
            if(busy||changed||djStage.get()?.shown!==undefined)scrollToEnd();
          }} contentContainerStyle={[styles.content,emptyRoom && styles.emptyContent]}
          // RN Web treats even programmatic scrolling as a drag. Never blur
          // a multiline draft while bringing its last line into view.
          keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS==='ios'?'interactive':Platform.OS==='web'?'none':'on-drag'}>

          {emptyRoom && <DjChatWelcome vi={vi} voice={personalWelcome?introVoice:undefined} compact={compactInvite}
            animate={miuMotion} companion={welcome?<DjMiu size={118} animate={miuMotion} action="idle" room/>:undefined}
            starters={draft.trim()||contextOpen?[]:suggestions} queueTiming={hasQueue}
            onStarter={(suggestion,queueTime)=>{
              if(queueTime){runPlayerAction({kind:'queue-time'});return;}
              if(busy||branchBusy||draft.trim())return;
              setDraft(suggestion);retryable.current=null;
              requestAnimationFrame(()=>branchInput.current?.focus());
            }}/>}

          {pageStart>0&&<Tap testID="dj-older-messages" accessibilityRole="button" style={styles.historyPage}
            onPress={()=>turnPage('older')}>
            <Ionicons name="chevron-up" size={16} color={UI.gold}/>
            <Text style={styles.historyPageText}>{vi?'Tin trước':'Earlier messages'} · {Math.max(1,pageStart-pageSize+1)}–{pageStart}</Text>
          </Tap>}
          {entries.slice(pageStart,pageEnd).map((entry, offset) => {
            const entryIndex=pageStart+offset;
            const prose=entry.role==='assistant' && !entry.trace?.total && canReuseChatText(entry) &&
              !entry.interrupted && !entry.playlistReceipt && !entry.queueReceipt;
            const showMusic=canShowMusic(entry);
            // A recoverable mix already has its own review action. Put the
            // missing-answer status on the message, not the verified work.
            const retained=entry.delivery==='unconfirmed'&&recoveredVisible&&activeGoalSession?.goalCheckpoint?.requestIndex===entryIndex;
            const hidden=privateReplyHidden(entry);
            const sourcesOnly=entry.trace?.steps.some(step=>webTool(step.tool));
            const answer=entry.role==='assistant' && !entry.interrupted && !entry.playlistReceipt && !entry.queueReceipt
              ? entry.fromFile?<Text selectable style={styles.userText}>{entry.text}</Text>
                : hidden?<AiDjMarkdown text={entry.libraryExpired||entry.libraryRead?.stale
                  ? (vi?'Thư viện đã thay đổi. Hãy hỏi lại để dùng các bài hiện có.':'Your library changed. Ask again to use current tracks.')
                  : entry.privateScopes?.includes('library')
                    ? (vi?'Nội dung từ Thư viện đang ẩn.':'This private library reply is hidden.')
                    : (vi?'Để bảo vệ lịch sử nghe, nội dung này đang ẩn.':'This private listening reply is hidden.')}/>
                : tail===entry&&!busy?<DjPresentedAnswer performance={djStage} vi={vi} id={entry.id} text={entry.text} sourcesOnly={sourcesOnly}/>
                : <AiDjMarkdown sourcesOnly={sourcesOnly} text={entry.text}/> : null;
            const savedMemory=entry.reviewedNoteSaved===true&&typeof entry.semanticReceipt!=='string';
            const finishReply=entryIndex===entries.length-1&&finishFrom?.owner===entry?finishFrom:undefined;
            const receipt=entry.trace?.total && !(hidden&&entry.libraryRead)
              ? <DjToolReceipt animate={miuMotion} vi={vi} log={entry.trace} showMusic={showMusic}
                  outcome={retained&&entry.taskOutcome!=='stopped'?undefined:entry.taskOutcome}
                  evidence={searchEvidenceFor(entry)} reveal={revealReadingTarget}
                  notice={savedReplyNotice?.entry===entry.id?error:undefined}/> : null;
            return (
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
              style={[styles.threadRow,anchor===entry.id&&{borderLeftColor:UI.gold,borderLeftWidth:2,paddingLeft:5}]}>
              <View style={[styles.threadBody,entry.role==='user'&&styles.listenerTurn]}
                testID={entry.role==='user'?'dj-thread-user':'dj-thread-reply'}>
                {entry.fromFile&&entryIndex===pageStart&&<Text style={styles.panelHint} testID="dj-file-history">
                  {vi?'Đoạn nhập từ tệp · Chỉ trên máy':'Imported excerpt · Device only'}
                </Text>}
                {(entry.role==='user'||canReuseChatText(entry))&&<AiDjMessageOptions vi={vi} user={entry.role==='user'}
                  leading={entry.role==='user'?<Text selectable style={styles.userText}>{readSharedMusicMessage(entry.text)??entry.text}</Text>:undefined}
                  expanded={branchMenu===entry.id} disabled={branchBusy} count={entries.length-entryIndex}
                  hasUnsent={!!draft.trim()||!!pickedItem} reveal={revealReadingTarget}
                  toggle={restore=>{
                    if(menuId.current===entry.id){closeOptions();return;}
                    menuFocus.current=restore;menuId.current=entry.id;setBranchMenu(entry.id);
                  }}
                  fork={sessionWritable&&!busy&&!draft.length&&!editPending&&!pickedItem&&!shareDraft&&!messageOnly&&
                    !omittedSources.size&&canReuseChatText(entry)&&!entry.fromFile&&!entry.delivery&&
                    (entry.role==='assistant'||entry.text.length<=2000&&!readSharedMusicMessage(entry.text))?
                    ()=>void forkAt(entry,entryIndex):undefined}
                  copy={canReuseChatText(entry)?()=>void copyEntry(entry,entryIndex):undefined}
                  rephrase={prose&&entryIndex===entries.length-1&&readiness?.ready&&sessionWritable&&!draft&&!busy&&
                    !entry.interrupted&&!entry.messageOnly&&!entry.privateScopes?.length&&entry.scopeVersion===1&&
                    localActionsAllowed&&!omittedSources.size&&hydrated?choice=>{
                      if(sessionIdRef.current!==sessionId||menuId.current!==entry.id||draft||turnScope.current)return;
                      const text=choice==='brief'?(vi?'Tóm gọn câu trả lời vừa rồi giúp mình.':'Sum up your last answer, please.'):
                        (vi?'Giải thích kỹ hơn ý vừa rồi giúp mình.':'Explain the last point in more detail, please.');
                      closeOptions(false);setDraft(text);retryable.current=null;
                      followUp.current={session:sessionId,anchor:entry.id,choice,text};
                      requestAnimationFrame(()=>branchInput.current?.focus());
                    }:undefined}
                  remember={entry.role==='user'&&!busy&&!noteSaving&&sessionWritable&&!entry.fromFile&&!readSharedMusicMessage(entry.text)?()=>{closeOptions();void rememberMessage(entry);}:undefined}
                  edit={entry.role==='user'&&sessionWritable&&(!readSharedMusicMessage(entry.text)||!shareDraft)?()=>void rewindAt(entry.id,'edit'):undefined}
                  rewind={entry.role==='user'&&sessionWritable?()=>void rewindAt(entry.id,'rewind'):undefined}/>}
                {entry.role==='assistant'&&!entry.fromFile&&!canReuseChatText(entry)&&<DjTurnByline vi={vi}/>}
                {entry.playlistReceipt ? <View testID="dj-playlist-receipt">
                  {(!entry.privateScopes?.length||(!!receiptLibrary&&entry.privateRecipient===receiptLibrary))&&readiness&&
                    !['master_off','feature_off','read_unavailable'].includes(readiness.blockedBy??'') ? <>
                    <Text style={styles.noteText}>{entry.playlistReceipt.status==='saved'
                      ?(vi?`Đã tạo playlist gồm ${entry.playlistReceipt.count} bài.`:`Created a playlist with ${entry.playlistReceipt.count} tracks.`)
                      :(vi?'Chưa xác nhận đã lưu playlist.':'Playlist save unconfirmed.')}</Text>
                    <Tap testID="dj-open-saved-playlist" accessibilityRole="button" style={styles.retryButton} disabled={busy||branchBusy}
                      onPress={()=>void inspectSavedPlaylist(entry)}><Text style={styles.settingsLinkText}>{entry.playlistReceipt.status==='saved'
                        ?(vi?'Mở playlist vừa lưu':'Open saved playlist'):(vi?'Kiểm tra playlist':'Check playlist')}</Text></Tap>
                    {copyCanShow(entry)&&(entry.proposal?<View testID="dj-saved-copy-board">
                      <Text style={styles.panelHint}>{vi?'Đang chỉnh bản sao. Playlist gốc vẫn nguyên.':'Editing a copy. The original playlist stays unchanged.'}</Text>
                      {collaborativeEditor(entry,()=>closeSavedCopy(entry))}
                    </View>:<Tap testID="dj-edit-saved-copy" accessibilityRole="button" style={styles.retryButton} disabled={busy||branchBusy}
                      onPress={()=>void openSavedCopy(entry)}><Text style={styles.settingsLinkText}>{vi?'Chỉnh bản sao':'Edit a copy'}</Text></Tap>)}
                    {receiptHint?.id===entry.playlistReceipt.id&&<Text accessibilityLiveRegion="polite" style={styles.panelHint}>{receiptHint.text}</Text>}
                  </>:<Text style={styles.panelHint}>{vi?'Xác nhận trên máy đang ẩn.':'Local receipt unavailable.'}</Text>}
                </View> : entry.queueReceipt ? <View testID="dj-queue-receipt">
                  <Text style={styles.noteText}>{entry.queueReceipt.status==='applied'
                    ? vi ? `Đã thêm ${entry.queueReceipt.count} bài vào hàng chờ.` : `Added ${entry.queueReceipt.count} tracks to the queue.`
                    : entry.queueReceipt.status==='not_applied' ? vi?'Chưa thêm bài. Hãy xem lại đề xuất và hàng chờ.':'No tracks were added. Review the proposal and queue.'
                    : vi?'Chưa xác nhận đã xếp.':'Queue change unconfirmed.'}</Text>
                  {entry.queueReceipt.status==='unknown' && <Tap style={styles.retryButton} accessibilityRole="button"
                    onPress={()=>void inspectQueueReceipt(entry)}>
                    <Text style={styles.settingsLinkText}>{vi?'Kiểm tra lại':'Check again'}</Text>
                  </Tap>}
                  <Tap style={styles.retryButton} accessibilityRole="button" onPress={()=>{
                    PlayerPaneBus.request('queue');setIsPlayerOpen(true);closeChat();
                  }}><Text style={styles.settingsLinkText}>{vi?'Mở hàng chờ':'Open queue'}</Text></Tap>
                </View> : entry.interrupted ? <>
                  <AiDjMarkdown text={entry.text}/>
                  <View style={styles.recoveryLine} testID="dj-recovered-text">
                  <View style={{flexGrow:1,flexShrink:1,flexBasis:136,gap:3}}>
                    <Text style={styles.recoveryHeading}>{vi?'Lời đáp bị ngắt':'Reply interrupted'}</Text>
                    <Text style={styles.recoveryHint}>{vi?'Đã lưu phần này trên máy.':'This part is saved on your device.'}</Text>
                  </View>
                  {entryIndex===entries.length-1 && !busy && !branchBusy && !draft && !editPending && !shareDraft &&
                    !pickedItem && !messageOnly && !omittedSources.size && sessionWritable && readiness?.ready &&
                    !activeGoalSession?.goalCheckpoint && interruptedDjPair(entries,resumeRoute,entry.roleStamp) &&
                    <Tap testID="dj-continue-text" style={styles.resumeReply} accessibilityRole="button"
                      accessibilityHint={vi?'Gửi lại câu hỏi và đoạn trả lời dở cho cùng mô hình. Không chạy lại công cụ.':'Send the question and unfinished text to the same model. No tools will run.'}
                      onPress={()=>void send(undefined,undefined,false,undefined,{answer:entry})}>
                      <Text style={styles.resumeLabel}>{vi?'Viết tiếp':'Continue writing'}</Text>
                      <Ionicons name="arrow-forward" color={UI.gold} size={16}/>
                    </Tap>}
                  </View>
                </> : answer}
                {entry.reviewedNoteSaved && !entry.semanticReceipt && <View testID="dj-memory-saved" style={styles.memoryReceipt}>
                  <Ionicons name="checkmark-circle-outline" size={18} color={UI.gold}/>
                  <Text style={styles.receiptText}>{vi?'Đã lưu trên máy':'Saved on this device'}</Text>
                  <Tap accessibilityRole="button" accessibilityLabel={vi?'Xem bộ nhớ đã lưu':'View saved memory'} onPress={()=>setPanel('memory')} style={styles.receiptLink}><Text style={styles.receiptLinkText}>{vi?'Xem bộ nhớ':'View memory'}</Text><Ionicons name="chevron-forward" size={13} color={UI.gold}/></Tap>
                </View>}
                {entry.reviewedNoteSaved && entry.semanticReceipt && typeof entry.semanticReceipt!=='string' && <View testID="dj-auto-memory-receipt" style={styles.autoReceipt}>
                  <Tap accessibilityRole="button" accessibilityLabel={vi?'Đã nhớ. Xem bộ nhớ trên máy':'Remembered. View local memory'} accessibilityHint={vi?'Mở ghi chú đã lưu':'Open saved notes'}
                    onPress={()=>setPanel('memory')} style={styles.autoReceiptTap}>
                    <DjMemoryMark animate={miuMotion&&busy&&entryIndex===entries.length-1}/><Text style={styles.autoReceiptText}>{entry.semanticReceipt.previous
                      ? (vi?'Đã sửa ghi nhớ':'Memory updated') : (vi?'Đã nhớ':'Remembered')}</Text>
                  </Tap>
                  <Tap accessibilityRole="button" accessibilityLabel={vi?'Hoàn tác lưu ghi chú':'Undo saved note'} style={styles.autoReceiptTap}
                    onPress={()=>void undoSemanticNote(entry)}><Text style={styles.autoReceiptUndo}>{vi?'Hoàn tác':'Undo'}</Text></Tap>
                </View>}
                {savedMemory&&receipt}
                {entry.delivery === 'unconfirmed' && !(canRecoverReply&&unsaved?.question===entry.id) && (retained||!visibleCatalogueEvidence(entry)) && <>
                  {!(savedMemory&&receipt)&&<Text style={styles.panelHint}>{entry.taskOutcome==='stopped'?(vi?'Đã dừng chờ. Yêu cầu có thể đã tới mô hình.':'Stopped waiting. The request may have reached the model.'):(entry.trace?.steps.some(step=>step.phase==='done')||retained)?
                    (vi?'Chưa nhận được câu trả lời cuối.':'Final reply not received.'):entry.taskOutcome==='unconfirmed'?
                    (vi?'Chưa xác nhận được lời đáp cuối. Kiểm tra kết quả trước khi gửi lại.':'Final reply unconfirmed. Check results before sending again.'):(vi?'Chưa xác nhận':'Delivery unconfirmed')}</Text>}
                  {!busy && !pickedItem && (readSharedMusicMessage(entry.text)?!shareDraft:!draft.trim()) && !(entryIndex===entries.length-1&&recoveredVisible) && <Tap accessibilityRole="button" style={savedMemory?styles.composeInterrupted:styles.retryButton}
                    accessibilityLabel={vi?'Soạn lượt mới với câu này':'Draft a new turn with this question'}
                    accessibilityHint={vi?'Mở câu hỏi trong ô soạn. Không tự gửi hoặc chạy công cụ.':'Open the question in the composer without sending it or running a tool.'}
                    onPress={()=>{
                    const imported=readSharedMusicMessage(entry.text);
                    if(imported)openShareReview(imported);
                    else {
                      // An unconfirmed disk row cannot prove its one-turn exclusions.
                      // Keep the copied question isolated until the listener opts back in.
                      typed.current=undefined;retryable.current=null;
                      setComposer({draft:entry.text,messageOnly:true,omittedSources:new Set()});setError('');
                    }
                  }}>{savedMemory&&<Ionicons name="create-outline" size={15} color={UI.text2}/>}
                    <Text style={savedMemory?styles.composeInterruptedLabel:styles.settingsLinkText}>{vi?'Soạn lượt mới với câu này':'Draft a new turn with this question'}</Text></Tap>}
                </>}
                {!savedMemory&&finishReply&&receipt}
                {finishReply&&
                  <Tap testID="dj-finish-search" style={styles.continueText} accessibilityRole="button"
                    accessibilityHint={vi?'Gửi lại câu hỏi và tên các bản thu cho cùng mô hình, không gọi lại công cụ.':'Send only this question and public track labels to the same model. No tool will run.'}
                    onPress={()=>void send(undefined,undefined,false,undefined,undefined,{anchor:finishReply,draft:'',finish:true})}>
                    <Ionicons name="arrow-forward" color={UI.gold} size={15}/>
                    <Text style={[styles.retryText,{flexShrink:1}]}>{vi?'Viết tiếp từ '+finishReply.rows.length+' bài đã tìm':'Finish from '+finishReply.rows.length+' results'}</Text>
                  </Tap>}
                {entry.dayEvidence&&visibleEvidence.has(entry.id) ? <View style={styles.proposalCard}>
                  <Text style={styles.sessionTitle}>{vi ? 'Lịch sử đang lưu trên máy' : 'Listening history stored on this device'} · {entry.dayEvidence.date}</Text>
                  <Text style={styles.panelHint}>{vi ? `Tìm thấy ${entry.dayEvidence.countExact ? '' : 'ít nhất '}${entry.dayEvidence.playCount} lượt nghe đủ thời lượng.` :
                    `Found ${entry.dayEvidence.countExact ? '' : 'at least '}${entry.dayEvidence.playCount} qualifying recorded plays.`}</Text>
                  {entry.dayEvidence.sample.map((title,i)=><Text key={i} style={styles.noteText}>{title}</Text>)}
                  <Tap accessibilityRole="button" accessibilityLabel={vi?'Xem ngày nghe trên máy':'Open local listening day'} onPress={()=>void openReplay(entry)} style={styles.retryButton}>
                    <Text style={styles.settingsLinkText}>{vi?'Xem đầy đủ ngày này trên máy':'See the full day on this device'}</Text>
                  </Tap>
                </View> : null}
                {!savedMemory&&!finishReply&&receipt}
                {recordingComparisonFor(entry)}
                {sharedResultsFor(entry,entries[entryIndex-1]?.text??'')}
                {entry.localAction&&
                  <Text testID="dj-action-receipt" accessibilityLiveRegion="polite" style={styles.retryText}>{receiptText(entry.localAction,vi)}</Text>}
                {playerCue(entry)}
                {queueAction(entry)}
                {entry.queueTimingEvidence && entry.queueTimingEvidence.authority===queueAuthority && visible && !panel &&
                  queueTimingCurrent(entry.queueTimingEvidence) &&
                  <DjQueueTimingCard vi={vi} timing={entry.queueTimingEvidence.timing}
                    onOpen={currentTrack?()=>void openQueueMatch(entry):undefined}/>}
                {!entry.nextPlan && entry.queueEvidence && entry.queueEvidence.authority===queueAuthority && visible && !panel && queueEvidenceCurrent(entry.queueEvidence) &&
                  <View testID="dj-queue-matches" style={styles.proposalCard}>
                    <Text style={styles.sessionTitle}>{vi?'Mở đúng bài trong hàng chờ':'Locate in the queue'}</Text>
                    {entry.queueEvidence.matches.map(({row,index})=>
                      <Tap key={index} testID="dj-locate-queue-match" accessibilityRole="button" style={styles.retryButton}
                        onPress={()=>void openQueueMatch(entry,index)}>
                        <Text style={styles.settingsLinkText}>{[row.position+'. '+row.track.title,row.track.artist,row.track.album].filter(Boolean).join(' · ')}</Text>
                        <Ionicons name="chevron-forward" size={14} color={UI.gold}/>
                      </Tap>
                    )}
                  </View>}
                {entry.rolePreview && visible && !panel && localActionsAllowed && <Tap accessibilityRole="button" testID="dj-role-draft" style={styles.retryButton}
                  disabled={busy||branchBusy} onPress={()=>{setRolePreview(entry.rolePreview);setPanel('style');}}>
                  <Text style={styles.settingsLinkText}>{vi?'Xem bản nháp vai trò':'Review role draft'}</Text>
                </Tap>}
                {entry.scheduleProposal && visible && !panel && localActionsAllowed &&
                  <Tap accessibilityRole="button" testID="dj-schedule-create-door" style={styles.retryButton} disabled={busy||branchBusy}
                    onPress={()=>{setScheduleRequest('');setScheduleEdit(undefined);setScheduleProposal(entry.scheduleProposal);setPanel('schedules');}}>
                    <Ionicons name="calendar-outline" size={16} color={UI.gold}/>
                    <Text style={styles.settingsLinkText}>{vi?'Xem và chỉnh lịch':'Review and edit schedule'}</Text>
                  </Tap>}
                {entry.scheduleEdit && visible && !panel && localActionsAllowed && <Tap accessibilityRole="button" testID="dj-schedule-edit-door" style={styles.retryButton}
                  onPress={()=>{setScheduleRequest('');setScheduleProposal(undefined);setScheduleEdit(entry.scheduleEdit);setPanel('schedules');}}><Text style={styles.settingsLinkText}>{vi?'Duyệt thay đổi lịch':'Review schedule change'}</Text></Tap>}
                {entry.noteLookup && visible && !panel && <DjLocalNoteRecall receipt={entry.noteLookup} vi={vi} manage={()=>setPanel('memory')}/>}
                {entry.semanticReceipt==='undone'&&<Text accessibilityLiveRegion="polite" style={styles.panelHint}>{vi?'Đã hoàn tác lưu ghi chú.':'Note save undone.'}</Text>}
                {entry.semanticReceipt==='changed'&&<Text accessibilityLiveRegion="polite" style={styles.panelHint}>{vi?'Ghi chú đã thay đổi hoặc không còn; không xoá.':'The note changed or is gone. Nothing was removed.'}</Text>}
                {entry.localNotesDoor && <Tap accessibilityRole="button" style={styles.retryButton}
                  onPress={()=>setPanel('memory')}><Text style={styles.settingsLinkText}>{vi?'Xem hoặc viết ghi chú trên máy':'View or write a local note'}</Text></Tap>}
                {entry.suggestion ? <AiDjMemorySuggestionCard key={entry.id} suggestion={entry.suggestion} vi={vi} assertCurrent={()=>assertAiDjSessionCurrent(sessionId,sessions.find(s=>s.id===sessionId))}
                  onReviewDraft={value => {
                    setPanel('memory');
                    if (noteDraft.trim() || editingNote) { setNoteLine(vi ? 'Hãy hoàn tất bản nháp đang mở trước. Đề nghị vẫn còn trong Chat.' : 'Finish the open draft first. The suggestion is still in Chat.'); return; }
                    newDraftBase.current=undefined; setNoteDraft(value); setNoteLine(vi ? 'Đây là bản nháp mới. Chỉ lưu nếu bạn vẫn muốn giữ.' : 'This is a new draft. Save only if you still want it.');
                    setEntries(items => items.map(e => e.id === entry.id ? {...e,suggestion:undefined} : e));
                  }}
                  onDismiss={() => setEntries(items => items.map(e => e.id === entry.id ? {...e,suggestion:undefined} : e))}
                  onSaved={saved => { setNotes(saved); setEntries(items => items.map(e => e.id === entry.id ? {...e,suggestion:undefined,reviewedNoteSaved:true,reviewedSource:saved[0]} : e));
                    setNoteLine(''); }} /> : null}
                {entry.partialGoal && entry.partialGoal.proposal===entry.proposal && entryIndex===entries.length-1 &&
                  !busy && !branchBusy && !pickedItem && !messageOnly && !omittedSources.size && !draft.trim() &&
                  <DjGoalProgress vi={vi} ready={entry.proposal!.tracks.length} target={entry.partialGoal.target}
                    onContinue={()=>void send(undefined,undefined,false,undefined,entry.partialGoal)}/>}
                {!hidden && entry.proposal && (entry.role!=='user'||!!visibleCatalogueEvidence(entry)&&entry.pickerAuthority===catalogueAuthority) && !entry.playlistReceipt ? (
                  <AiDjMixCard vi={vi} schedule={!entry.messageOnly&&entry.pickerAuthority===catalogueAuthority&&localActionsAllowed&&!busy&&
                    !entry.fromSharedMusic&&!entry.privateScopes?.length&&!entry.proposal.libraryTrackIds?.length?async (t,stillOpen)=>{
                      if(!entry.proposal?.tracks.includes(t)||!await validatePicker(entry,entry.proposal,[t])||!stillOpen()||
                        !evidenceView.current.visible||evidenceView.current.panel||searchState.current.shown||
                        !catalogueAuthority||catalogueAuthority!==evidenceView.current.catalogueAuthority||
                        !evidenceView.current.entries.includes(entry)||!latestMusic.current.isOnline)return false;
                      const plan=planForPickedSong(vi,scheduleCopy(t),t.title+' '+t.artist);
                      setScheduleRequest('');setScheduleEdit(undefined);setScheduleProposal(plan);setPanel('schedules');return true;
                    }:undefined} inlineDestination={playlistAction(entry,true)} sharedPreview={!!readSharedMusicMessage(entries[entryIndex-1]?.text??'')} proposal={entry.proposal} status={action=>action==='queue'?queueCardStatus(entry.proposal!):action==='save'&&undecidedSaves.current.has(entry.proposal!)?'unknown':confirmationGate.status(entry.proposal!,action)} accept={action=>void acceptProposal(entry.proposal!,action)}
                    dismiss={()=>void dismissPreview(entry)} initiallyEditing={entry.initiallyEditing} editor={entry.pickerAuthority?(close)=>collaborativeEditor(entry,close):undefined}>
                    {!!entry.proposal.playlistHint&&!playlists.some(ownedDestination)&&!entry.localAction&&
                      <Text style={styles.noteText}>{vi?'Chưa có playlist có thể sửa. Bạn có thể lưu thành playlist mới.':'No editable playlists yet. You can save this as a new one.'}</Text>}
                    {playlistAction(entry,false)}
                    <AiDjPreviewSwap id={entry.id} proposal={entry.proposal} rows={entry.pickerCandidates??[]} vi={vi}
                      lockedLast={'timedMix' in entry.proposal && !!entry.proposal.timedMix} blocked={isBlocked}
                      validate={(p,tracks)=>validatePicker(entry,p,tracks)} apply={(p,tracks)=>applyPicker(entry.id,p,tracks)}
                      search={async(q,signal)=>{
                        const p=entry.proposal!;if(signal.aborted || !await validatePicker(entry,p,p.tracks,true))throw new Error('Expired preview');
                        const found=await searchAiDjCatalog([q],['itunes'],signal,8_000,undefined,true);
                        if(signal.aborted||found.cancelled||!await validatePicker(entry,p,p.tracks,true))throw new Error('Expired preview');
                        return found.candidates.map(c=>c.track).filter(t=>!liveActionView.current.isBlocked(t)).slice(0,24);
                      }}/>
                    <AiDjTimedMix proposal={entry.proposal} vi={vi} prepare={(closer,min,max)=>prepareTimedMix(entry,closer,min,max)} />
                  </AiDjMixCard>
                ) : null}
              </View>
            </View>
          );})}
          {hasNewer&&<Tap testID="dj-newer-messages" accessibilityRole="button" style={styles.historyPage}
            onPress={()=>turnPage('newer')}>
            <Ionicons name="chevron-down" size={16} color={UI.gold}/>
            <Text style={styles.historyPageText}>{vi?'Tin sau':'Later messages'} · {pageEnd+1}–{Math.min(entries.length,pageEnd+pageSize)}</Text>
          </Tap>}
          {showGoalRecovery&&
            (recoveredVisible&&recovered?<DjGoalProgress vi={vi} recovered onEdit={goalRead===recovered.ticket?()=>void editRecovered():undefined} ready={recovered.ticket.proposal.tracks.length}
              target={recovered.ticket.target} onReview={()=>void reviewRecovered()}
              tracks={goalRead===recovered.ticket?recovered.ticket.proposal.tracks:undefined}
              onSave={!branchBusy&&!draft.trim()&&recovered.ticket.target===recovered.ticket.proposal.tracks.length&&goalRead===recovered.ticket?
                ()=>void acceptProposal(recovered.ticket.proposal,'save',recovered):undefined}
              onContinue={!activeGoalSession.goalExhausted&&!branchBusy&&!omittedSources.size&&!draft.trim()?()=>void send(undefined,undefined,false,undefined,recovered.ticket):undefined}/>:
              goalUnavailable===activeGoalSession.revision?<DjGoalProgress vi={vi} unavailable/>:null)}
          {busy ? (
            <View style={styles.threadRow}>
              <View style={styles.threadBody}>
                <LiveDjResponse source={stream} vi={vi} log={liveActivity} phase={livePhase} summary={splitDjExpressions(publicSummary).text}
                  onInspect={inspectProgress} animate={miuMotion}/>
                <DjWebRequest vi={vi}/>
              </View>
            </View>
          ) : null}

          {binding&&binding.owner===sessionId&&binding.draft===draft&&!busy&&visible&&!panel&&
            <View testID="dj-bind-choice" style={{marginTop:4,borderTopWidth:1,borderTopColor:UI.fg(.12),paddingTop:2}}>
              <View style={{flexDirection:'row',alignItems:'center'}}>
                <Text accessibilityRole="header" style={{flex:1,color:UI.text,fontSize:16,fontWeight:"600"}}>{vi?(binding.at<0?'Bài cuối ở danh sách nào?':'Bài '+binding.at+' ở danh sách nào?'):
                  (binding.at<0?'Last song from which list?':'Track '+binding.at+' from which list?')}</Text>
                <Tap accessibilityRole="button" testID="dj-bind-dismiss" accessibilityLabel={vi?'Chỉnh lại câu hỏi':'Edit the question'} style={[styles.continueText,{justifyContent:'center'}]}
                  onPress={()=>{currentBinding.current=undefined;setBinding(undefined);}}>
                  <Ionicons name="close" color={UI.text2} size={19}/>
                </Tap>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={{maxHeight:Math.max(104,Math.min(230,windowHeight*.35))}}>
              {binding.lists.map((item,i)=>{
                const row=item.rows[binding.at<0?item.rows.length-1:binding.at-1]?.row;
                return <Tap key={item.owner.id+'-'+item.ordinal} accessibilityRole="button" disabled={!row}
                  testID={'dj-bind-'+i} onPress={()=>void send(undefined,undefined,false,undefined,undefined,{anchor:item,draft})}
                  style={{minHeight:50,paddingVertical:6,alignItems:'center',flexDirection:'row',gap:11,opacity:row?1:0.6}}>
                  <Text style={[styles.retryText,{fontSize:15,width:20,textAlign:'center'}]}>{String.fromCharCode(i+65)}</Text>
                  <View style={{flex:1}}>
                    <Text style={{color:UI.text,fontSize:15,fontWeight:"500",lineHeight:21}}>{row?[row.title,row.edition].filter(Boolean).join(' · '):vi?'Không có vị trí này':'No track at this position'}</Text>
                    <Text style={styles.panelHint}>{[row?.artist,item.rows.length+(vi?' bài':' songs'),i===binding.lists.length-1?(vi?'Vừa tìm':'Latest'):undefined].filter(Boolean).join(' · ')}</Text>
                  </View>
                  {row&&<Ionicons name="arrow-forward" color={UI.gold} size={16}/>}
                </Tap>;
              })}
              </ScrollView>
              <Text style={[styles.panelHint,{paddingVertical:4}]}>{vi?'Chọn để gửi câu hỏi cùng danh sách này.':'Choose to send your question with this list.'}</Text>
            </View>}
          {error && (!savedReplyNotice||errorFix||canRecoverReply) ? (
            <View style={styles.errorRow}>
              {!savedReplyNotice&&<Text style={styles.error}>{error}</Text>}
              {canRecoverReply&&unsaved&&<Tap accessibilityRole="button" testID="dj-save-answer" disabled={savingReply}
                onPress={()=>void saveLocalReply(unsaved)} style={styles.continueText}>
                <Ionicons name="save-outline" size={15} color={UI.gold}/>
                <Text style={styles.retryText}>{vi?savingReply?'Đang lưu…':'Lưu lại trên máy':'Save locally'}</Text>
              </Tap>}
              {errorFix && !blocked ? (
                <Tap onPress={()=>openChatSettings(failureDoor.current)} style={styles.retryButton} accessibilityRole="button"
                  accessibilityLabel={vi ? 'Mở cài đặt' : 'Open settings'}>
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
          {/* This explains the current composer, not the oldest message. Keep the
              recipient, permission scope and the separate opt-in in reading order. */}
          {!sessionWritable ? <Text accessibilityLiveRegion="polite" style={styles.panelHint}>{vi
            ? 'Chỉ đọc hội thoại trên trình duyệt này. Muốn gửi hoặc sửa, hãy mở bằng HTTPS trong trình duyệt hỗ trợ Web Locks. Bạn vẫn có thể xoá dữ liệu trong Cài đặt.'
            : 'Conversations are read-only here. To send or edit, use HTTPS in a browser with Web Locks. You can still erase local data in Settings.'}</Text> : null}
          {blocked && sessionWritable ? (
            <View testID="dj-chat-setup" style={styles.blockCard}>
              {readiness.blockedBy==='consent_required' && chatRecipient ? <>
                <Text style={styles.blockTitle}>{vi?'Chưa cho phép gửi tin nhắn':'Chat permission needed'}</Text>
                <Text style={styles.blockBody}>{vi?'Cho phép một lần cho các tin sau. Không cấp thêm quyền tra nhạc, đọc thư viện hay ghi chú.':'Allow future messages without granting new access to catalogue searches, your library or notes.'}</Text>
                <Text style={styles.blockBody}>{vi?'Khi bạn bấm Gửi, tin nhắn và phần hội thoại đã chọn sẽ được gửi tới:':'Only when you press Send will your message and selected conversation context go to:'}</Text>
                <Text selectable style={styles.recipient} testID="dj-prompt-recipient">{chatRecipient}</Text>
                <Tap accessibilityRole="button" disabled={granting} testID="dj-allow-chat-only"
                  accessibilityLabel={(vi?'Cho phép gửi tin nhắn đến ':'Allow Chat messages to ')+chatRecipient}
                  onPress={()=>void allowChatMessages()} style={styles.blockButton}>
                  <Text style={styles.blockButtonText}>{granting?(vi?'Đang lưu…':'Saving…'):(vi?'Cho phép Chat':'Allow Chat')}</Text>
                </Tap>
                {!!grantLine&&<Text accessibilityLiveRegion="polite" style={styles.panelHint}>{grantLine}</Text>}
              </> : <>
                <Text accessibilityLiveRegion="polite" style={styles.blockBody}>{aiDjBlockMessage(readiness.blockedBy ?? 'master_off', vi)}</Text>
                {readiness.blockedBy==='read_unavailable' && <Tap onPress={()=>void refreshReadiness()} style={styles.blockButton} accessibilityRole="button">
                  <Text style={styles.blockButtonText}>{vi?'Đọc lại cài đặt':'Check settings again'}</Text>
                </Tap>}
              </>}
              {!contextOpen && privacyDetails}
            </View>
          ) : (!contextOpen && (!sessionWritable||!!pickedItem) && privacyDetails)}
        </ScrollView>

        </View>
        {!panel&&!!noteLine ? (
          <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,maxHeight:Math.max(24,room.roomHeight*.22)}}>
          <View style={styles.trimNote} accessibilityLiveRegion="polite">
            <Ionicons name="information-circle-outline" size={13} color={UI.text3} />
            <Text style={styles.trimNoteText}>{noteLine}</Text>
          </View>
          </ScrollView>
        ) : null}

        {pickedItem&&!panel ? <ScrollView testID="ai-dj-picked-chip" keyboardShouldPersistTaps="handled"
          style={{flexGrow:0,maxHeight:Math.max(44,Math.min(windowHeight*.35,room.roomHeight*.33)),borderTopWidth:1,borderColor:UI.fg(.1)}}
          contentContainerStyle={{paddingHorizontal:16,paddingTop:10,gap:4}}>
          <Text style={{color:UI.text,fontWeight:'600'}}>{pickedItem.kind==='track'?(vi?'Bài hát':'Track'):'Playlist'}: {pickedItem.title}{pickedItem.artist?' · '+pickedItem.artist:''}</Text>
          <Text style={{color:UI.text2,fontSize:12}}>{vi?'Chỉ gửi câu hỏi và ':'Send only your question and '}{pickedItem.kind==='playlist'?(vi?'tên playlist (không gửi các bài)':'the playlist name (not its tracks)'):(vi?'tên bài và nghệ sĩ':'the displayed track title and artist')}{vi?' đến ':' to '}{pickedGrant?.item===pickedItem?pickedGrant.recipient:(vi?'(chưa có nơi nhận)':'(no recipient)')}. {vi?'Không tra catalogue.':'No catalogue lookup.'}</Text>
          <Tap accessibilityRole="button" testID="ai-dj-remove-picked" disabled={busy} onPress={clearPickedItem} style={{minHeight:44,justifyContent:'center'}}><Text style={{color:UI.gold}}>{vi?'Bỏ mục đính kèm':'Remove item'}</Text></Tap>
        </ScrollView>:null}
        {shareDraft && !panel && !busy && !pickedItem &&
          <View style={styles.deferredShare} testID="dj-pending-share">
            <Tap accessibilityRole="button" onPress={()=>setPanel('shared-music')} style={styles.backLink}>
              <Ionicons name="document-text-outline" size={17} color={UI.text2}/>
              <Text style={styles.backText}>{vi?'Xem lại đoạn chia sẻ':'Review shared text'}</Text>
            </Tap>
            <Tap style={styles.headerIcon} accessibilityRole="button" onPress={discardSharedDraft}
              accessibilityLabel={vi?'Bỏ đoạn nhập':'Discard shared text'}>
              <Ionicons name="close-outline" size={20} color={UI.text2}/>
            </Tap>
          </View>}
        {finderShortcut&&!finderAction&&!scheduleShortcut&&!historyAction&&!panel&&!busy&&hydrated&&!branchBusy&&
          !messageOnly&&!omittedSources.has('listening')&&
          <Tap testID="dj-local-finder" accessibilityRole="button" accessibilityLabel={vi?'Tìm trên máy':'Find on device'}
            onPress={openFinder} style={{minHeight:44,paddingHorizontal:16,alignSelf:'flex-start',alignItems:'center',flexDirection:'row',gap:6}}>
            <Ionicons name="search-outline" color={UI.gold} size={16}/>
            <Text style={styles.settingsLinkText}>{vi?'Tìm trong lịch sử nghe trên máy':'Find in on-device history'}</Text>
          </Tap>}
        {(scheduleShortcut||!!historyShortcut)&&!useLocalSchedule&&!historyOpen&&!panel&&!busy&&hydrated&&!branchBusy&&
          <Tap testID="dj-local-schedule-shortcut" accessibilityRole="button"
            accessibilityLabel={historyShortcut?(vi?'Tra kết quả lịch':'Find schedule results'):(vi?'Duyệt lịch':'Review schedule')}
            onPress={reviewLocalSchedule} style={{minHeight:44,paddingHorizontal:16,alignSelf:'flex-start',alignItems:'center',flexDirection:'row',gap:6}}>
            <Ionicons name="calendar-outline" color={UI.gold} size={16}/>
            <Text style={styles.settingsLinkText}>{historyShortcut?(vi?'Tra kết quả lịch':'Find schedule results'):(vi?'Duyệt lịch trên máy':'Review schedule on device')}</Text>
          </Tap>}
        {!historyOpen && <View style={[styles.composerDock,compactRoom&&styles.shallowDock,{paddingBottom:room.dockBottom},
          narrowDock&&{paddingTop:2},panel&&!busy&&{display:'none'}]} testID="dj-composer-dock">
        {!panel&&!busy&&draft.length>=1800&&<Text testID="dj-input-count" accessibilityLiveRegion={draft.length>=2000?'polite':'none'}
          style={[styles.inputCount,draft.length>=2000&&{color:UI.gold}]}>{draft.length+' / 2000'}</Text>}
        {/* The latest button is never laid over a song, a tool decision or
            a Stop button. Keep the field mounted as its leading sibling changes. */}
        <View style={styles.composerRow}>
        {away&&!panel&&!jumpInComposer&&<Tap testID="dj-latest" accessibilityRole="button"
          accessibilityLabel={vi?'Đến tin nhắn mới nhất':'Jump to latest'} onPress={latest}
          style={[styles.sendButton,styles.inactiveSend,{marginBottom:5}]}>
          <Ionicons name="arrow-down" size={20} color={UI.gold}/></Tap>}
        <View key="composer" style={[styles.composer,chromeMotion,inputFocused&&styles.focusedComposer]}>
          {!panel&&!pickedItem&&!busy&&!contextOpen&&(messageOnly||omittedSources.size>0)&&
            <Tap ref={exceptionButton} accessibilityRole="button" accessibilityLabel={exceptionLabel} testID="dj-context-exception"
              style={styles.exception} onPress={openScopeException}>
              <Ionicons name={messageOnly?'lock-closed-outline':'layers-outline'} size={15} color={UI.gold}/>
              <Text style={styles.exceptionText}>{exceptionText}</Text>
              <Ionicons name="chevron-up" size={12} color={UI.text2}/>
            </Tap>}
          <View testID="dj-composer" style={[styles.composerInputRow,writingPad&&styles.writingPad]}>
          <TextInput
            // On web, mounting read-only and later flipping the same textarea
            // to editable can leave Chromium accepting focus but no input.
            key={Platform.OS==='web'&&(!hydrated||busy||branchBusy)?'locked':'composer'}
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
            onChangeText={value=>{typed.current={text:value,lease:draftLeaseAt.current};followUp.current=undefined;retryable.current=null;setDraftText(value);}}
            onFocus={()=>{setInputFocused(true);if(contextOpen)setContextOpen(false);if(menuId.current)closeOptions(false);}}
            onBlur={()=>setInputFocused(false)}
            placeholder={busy?(vi?'Đang làm…':'Working…'):(vi?'Nhắn cho Miu…':'Message Miu…')}
            placeholderTextColor={UI.text2}
            multiline
            // Keep native selection, dictation, IME and Return for newlines.
            // Let TextInput measure its contents; never mirror every line in JS.
            {...(Platform.OS==='web'?{
              numberOfLines:1,
              onKeyUp:(event:React.KeyboardEvent<HTMLTextAreaElement>)=>{
                const {key,currentTarget:field,nativeEvent}=event;
                if(event.altKey||event.shiftKey||event.defaultPrevented||nativeEvent.isComposing||nativeEvent.keyCode===229)return;
                const start=key==='Home'||(event.metaKey&&key==='ArrowUp');
                const end=key==='End'||(event.metaKey&&key==='ArrowDown');
                if((!start&&!end)||document.activeElement!==field||field.readOnly||
                  field.selectionStart!==field.selectionEnd||field.scrollHeight<=field.clientHeight)return;
                // In a clamped field-sizing textarea Chromium can move the
                // caret without revealing it. Follow only a completed native
                // jump to the text edge; don't move the cursor or sheet.
                if(start&&field.selectionStart===0)field.scrollTop=0;
                else if(end&&field.selectionEnd===field.value.length)field.scrollTop=field.scrollHeight;
              },
            }:{
              submitBehavior:'newline' as const,keyboardAppearance:UI.scheme,selectionColor:UI.gold,
            })}
            maxLength={2000}
            style={[styles.input,compactRoom&&styles.shortInput,
              lowMenu&&styles.menuInput,narrowDock&&styles.menuInput,writingPad&&styles.fullWidthInput,busy&&styles.busyInput]}
            accessibilityLabel={vi ? 'Tin nhắn cho DJ' : 'Message to the DJ'}
            editable={hydrated && !busy && !branchBusy}
          />
          <View style={[styles.composerActions,writingPad&&styles.writingRail]}>
          {jumpInComposer?<Tap testID="dj-latest" accessibilityRole="button" onPress={latest}
            accessibilityLabel={vi?'Đến tin nhắn mới nhất':'Jump to latest'} style={[styles.sendButton,styles.inactiveSend]}>
            <Ionicons name="arrow-down" size={20} color={UI.gold}/>
          </Tap>:busy?<Tap testID="dj-stop-run" accessibilityRole="button" accessibilityLabel={vi?'Dừng':'Stop'} onPress={stop}
            feedback="opacity" style={[styles.sendButton,styles.namedSend,styles.stop]}>
            <Ionicons name="stop" size={12} color={UI.text}/>
            <Text style={[styles.primaryText,styles.neutralActionText]}>{vi?'Dừng':'Stop'}</Text></Tap>:<Tap
            onPress={submitComposer}
            disabled={composerDisabled}
            feedback="opacity"
            style={[styles.sendButton,namedComposerAction?styles.namedSend:writingPad&&styles.writingSend,composerDisabled&&styles.inactiveSend]}
            accessibilityRole="button" accessibilityLabel={sendLabel}>
            {namedComposerAction
              ? <Text style={[styles.primaryText,composerDisabled&&styles.neutralActionText]}>{namedComposerAction}</Text>
              : <>
                {writingPad&&<Text style={[styles.primaryText,composerDisabled&&styles.neutralActionText]}>{sendVerb}</Text>}
                <Ionicons name="arrow-up" size={writingPad?17:21} color={composerDisabled?UI.text2:UI.bg}/>
              </>}
          </Tap>}
          </View>
          </View>
        </View>
        </View>
        </View>}
      </View>
    </SheetModal>
  );
};

type VisibleDjStream=ReturnType<typeof createDjVisibleStream>;
type PresenceStream=VisibleDjStream&{subscribePresence?:(listener:()=>void)=>()=>void;hasText?:()=>boolean};

const LiveDjProse=React.memo(function LiveDjProse({source,animate,sourcesOnly}:{
  source:VisibleDjStream;animate:boolean;sourcesOnly:boolean;
}){
  const {text}=useSyncExternalStore(source.subscribe,source.getFrame,source.getFrame);
  return text?<AiDjMarkdown text={text} streaming animate={animate} sourcesOnly={sourcesOnly}/>:null;
});

const LiveDjResponse=React.memo(function LiveDjResponse({source,vi,log,phase,summary,animate,onInspect}:{
  source:PresenceStream;vi:boolean;log:DjTurnActivity;phase:DjLivePhase;summary:string;animate:boolean;onInspect:(open:boolean)=>void;
}){
  const readPresence=useCallback(()=>!!source.getFrame().text,[source]);
  const hasText=useSyncExternalStore(source.subscribePresence??source.subscribe,
    source.hasText??readPresence,source.hasText??readPresence);
  const ask=useSyncExternalStore(subscribeDjWebRequest,currentDjWebRequest,currentDjWebRequest);
  return <><DjTurnByline vi={vi}/>
    <LiveDjProse source={source} animate={animate} sourcesOnly={log.steps.some(step=>webTool(step.tool))}/>
    <DjToolReceipt vi={vi} log={log} live phase={hasText&&phase!=='tool'?'writing':phase} summary={summary}
      animate={animate} waitingOnListener={!!ask} onInspect={onInspect}/></>;
});

// A small material change only: never animate the editor's height or
// position while the keyboard, IME and reader are adapting to it.
const roomSurfaceTransition={
  borderStyle:'solid' as const,transitionProperty:'background-color, border-color',
  transitionDuration:'180ms',transitionTimingFunction:'cubic-bezier(.23,.69,.34,1)',
};
const roomPaper=()=>mixColor(mixColor(UI.bg,UI.sheet,UI.dark ? 0 : .47),UI.gold,UI.dark ? .016 : .05);
const styles = themedSheet(() => ({
  column: {flex:1,minHeight:0,width:'100%',maxWidth:760,alignSelf:'center',backgroundColor:roomPaper()},
  content: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 24, gap: 20 },
  emptyContent:{flexGrow:1,justifyContent:'center'},
  autoReceipt:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:8,alignSelf:'flex-start'},
  autoReceiptTap:{minHeight:44,minWidth:44,flexDirection:'row',alignItems:'center',gap:4},
  autoReceiptText:{fontSize:13,lineHeight:18,color:UI.text,fontWeight:'600',flexShrink:1},
  autoReceiptUndo:{fontSize:13,lineHeight:18,color:UI.gold,flexShrink:1},
  composeInterrupted:{minHeight:44,maxWidth:'100%',alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:7,paddingVertical:5},
  composeInterruptedLabel:{fontSize:12.5,lineHeight:18,color:UI.text2,flexShrink:1},
  memoryReceipt:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:6,borderTopWidth:1,borderTopColor:UI.fg(.12)},
  receiptText:{color:UI.text2,fontSize:13,fontWeight:'600'},receiptLink:{flexDirection:'row',alignItems:'center',gap:4,minHeight:44},receiptLinkText:{fontSize:13,color:UI.gold,fontWeight:'600'},
  mastheadCopy:{flex:1,minWidth:0,gap:3,justifyContent:'center'},
  roomImprint:{color:UI.text2,fontSize:10.5,lineHeight:13,fontWeight:'700',letterSpacing:1.45},
  sleeve:{borderRadius:9,alignItems:'center',justifyContent:'center',flexShrink:0,
    borderWidth:1,borderColor:UI.fg(.12),backgroundColor:mixColor(UI.bg,UI.gold,UI.dark ? .10 : .09)},
  brand:{flexShrink:1,minWidth:0,color:UI.text,fontWeight:'600',fontSize:22,lineHeight:25,letterSpacing:-.25},
  shortBrand:{fontSize:17.5,lineHeight:21},
  backLink:{flex:1,minWidth:0,minHeight:44,flexDirection:'row',alignItems:'center',paddingLeft:7,gap:5},
  backText:{color:UI.text,fontWeight:'600',fontSize:15,flexShrink:1},
  deferredShare:{marginHorizontal:14,flexDirection:'row',alignItems:'center'},
  moreSheet:{flexGrow:0,backgroundColor:mixColor(UI.sheet,UI.gold,UI.dark ? .025 : .033),
    borderBottomWidth:1,borderColor:UI.fg(.12)},
  optionList:{paddingHorizontal:16,paddingVertical:4,gap:1},
  optionRow:{flexDirection:'row',minHeight:44,alignItems:'center',gap:10,paddingVertical:4},
  optionLabel:{flexShrink:1,minWidth:0,flexGrow:1,color:UI.text,fontSize:14,fontWeight:'600'},
  optionBody:{flex:1,minWidth:0,gap:1},
  optionGlyph:{width:35,height:35,alignItems:'center',justifyContent:'center',borderRadius:12},
  activeOptionGlyph:{backgroundColor:withAlpha(UI.gold,.12)},
  scopeRows:{borderBottomWidth:1,borderColor:UI.fg(.14),paddingBottom:3,marginBottom:3},
  scopeSources:{paddingLeft:4,paddingRight:3,paddingBottom:4},
  scopeHint:{fontSize:13,lineHeight:18,color:UI.text2,paddingTop:1,paddingBottom:4},
  scopeChoice:{minHeight:44,flexDirection:'row',alignItems:'center',gap:9,paddingVertical:4},
  scopeLabel:{fontWeight:'500'},
  exception:{flexDirection:'row',alignItems:'center',gap:8,marginHorizontal:4,paddingHorizontal:8,paddingVertical:4,
    minHeight:44,borderBottomWidth:1,borderBottomColor:withAlpha(UI.gold,.22)},
  exceptionText:{flex:1,minWidth:0,fontSize:13,color:UI.text,fontWeight:'600'},
  headerIcon:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  stop:{flexDirection:'row',gap:5,backgroundColor:UI.fg(.095)},
  neutralActionText:{color:UI.text},

  threadRow:{width:'100%',maxWidth:620,alignSelf:'center'},
  threadBody:{minWidth:0,gap:5},
  listenerTurn:{gap:4},
  userText:{color:UI.text,fontSize:16,lineHeight:24,paddingRight:10,paddingBottom:3},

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
  privacyNote:{flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:3,minHeight:44},
  privacyTitle:{color:UI.text2,fontWeight:'600',fontSize:12.5,lineHeight:17},
  privacyText:{color:UI.text2,fontSize:12,lineHeight:17},
  proposalActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 3 },
  primaryButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, backgroundColor: UI.gold },
  primaryText: { color: UI.bg, fontSize: 13, fontWeight: '700', textAlign:'center', flexShrink:1 },
  secondaryButton: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.04) },
  secondaryText: { color: UI.text, fontSize: 12, fontWeight: '700' },

  errorRow: { gap: 8, marginTop: 10, alignItems: 'flex-start' },
  recoveryLine:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:10,marginTop:10,
    paddingTop:12,borderTopWidth:1,borderTopColor:UI.fg(.13)},
  recoveryHeading:{fontSize:14,lineHeight:19,color:UI.text,fontWeight:'600'},
  recoveryHint:{fontSize:13,lineHeight:18,color:UI.text2},
  resumeReply:{minHeight:44,flexDirection:'row',gap:6,paddingHorizontal:14,alignItems:'center',justifyContent:'center',
    maxWidth:'100%',backgroundColor:withAlpha(UI.gold,.10),borderRadius:22},
  resumeLabel:{flexShrink:1,color:UI.gold,fontWeight:'700',fontSize:14},
  continueText:{minHeight:44,minWidth:44,alignSelf:'flex-start',alignItems:'center',flexDirection:'row',gap:6},
  retryButton: {
    minHeight:44,maxWidth:'100%',flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 10, borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '10',
  },
  retryText: { color: UI.gold, fontSize: 12, fontWeight: '600' },
  error: { color: UI.danger, fontSize: 14, lineHeight: 20 },
  // ── session bar and panels: who you are talking to, and what the DJ keeps ──
  sessionBar: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    width:'100%',maxWidth:760,alignSelf:'center',paddingHorizontal:10,paddingVertical:3,
    borderBottomWidth:1,borderBottomColor:UI.fg(.13),backgroundColor:mixColor(roomPaper(),UI.text,UI.dark ? .027 : .018),
  },
  roomMasthead:{paddingTop:5,paddingBottom:7},
  tightBar:{gap:1},
  sessionTitleWrap:{minWidth:0,flex:1,minHeight:44,flexDirection:'row',alignItems:'center',gap:8,paddingRight:3,paddingVertical:2},
  tightTitleWrap:{gap:5,paddingRight:0},
  sessionTitle:{color:UI.text2,fontSize:12,lineHeight:17,fontWeight:'500'},
  sessionIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  panel: {
    padding: 18, gap: 10,
  },
  panelTitle: { color: UI.text, fontSize: 20, fontWeight: '700', letterSpacing:-.3 },
  panelHint: { color: UI.text2, fontSize: 12.5, lineHeight: 18 },
  panelEmpty: { color: UI.text2, fontSize: 14, paddingVertical: 6 },
  panelScroll: { maxHeight: 190 },
  historyPage:{minHeight:44,alignSelf:'center',maxWidth:'70%',paddingHorizontal:8,gap:6,flexDirection:'row',alignItems:'center',justifyContent:'center'},
  historyPageText:{flexShrink:1,fontSize:13,fontWeight:'500',color:UI.gold,textAlign:'center'},
  historyFoot:{paddingVertical:8,gap:6},
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  noteInput: {
    flex: 1, minHeight: 44, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 11,
    borderWidth: 1, borderColor: UI.fg(0.14), color: UI.text, fontSize: 16,
  },
  noteAdd: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold },
  noteRowItem: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6,
    borderTopWidth: 1, borderTopColor: UI.fg(0.06),
  },
  noteText: { flex: 1, color: UI.text2, fontSize: 12, lineHeight: 17 },
  trimNote: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 6,
  },
  trimNoteText: { flex: 1, color: UI.text2, fontSize: 12.5, lineHeight:18 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 18, paddingVertical: 4 },
  settingsLink: { minHeight:44, justifyContent:'center', paddingVertical: 4 },

  // ── "not ready" banner: names the one thing blocking the person ──
  blockCard: {
    paddingTop: 12, borderTopWidth: 1, borderColor: UI.fg(.12), gap: 6,
  },
  blockTitle: { color: UI.text, fontSize: 15, fontWeight: '600' },
  blockBody: { color: UI.text2, fontSize: 13, lineHeight: 18 },
  recipient: {color:UI.text,fontSize:14,lineHeight:20,fontWeight:'600'},
  blockButton: {
    minHeight:44,justifyContent:'center',alignItems:'center',marginTop: 2,
    paddingHorizontal: 13, paddingVertical: 8, borderRadius: 12, backgroundColor: UI.fg(.08),
  },
  blockButtonText: { color: UI.gold, fontSize: 14, fontWeight: '600', textAlign:'center' },

  settingsLinkText: { flexShrink:1,color: UI.text2, fontSize: 13, textDecorationLine: 'underline' },
  composerDock:{paddingHorizontal:16,paddingTop:9,borderTopWidth:1,borderTopColor:UI.fg(.075)},
  shallowDock:{paddingHorizontal:12,paddingTop:5},
  composerRow:{flexDirection:'row',alignItems:'flex-end',gap:6},
  composer:{flex:1,minWidth:0,padding:5,borderRadius:15,
    borderWidth:1,borderColor:UI.fg(.16),backgroundColor:mixColor(roomPaper(),UI.text,UI.dark ? .057 : .022)},
  composerInputRow:{minWidth:0,flexDirection:'row',alignItems:'flex-end',gap:4},
  writingPad:{flexDirection:'column',alignItems:'stretch',gap:2},
  fullWidthInput:{flex:0,alignSelf:'stretch',width:'100%',paddingRight:10},
  composerActions:{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',flexShrink:0,maxWidth:'52%'},
  writingRail:{maxWidth:'100%',paddingTop:4,paddingHorizontal:2,borderTopWidth:1,borderTopColor:UI.fg(.10)},
  focusedComposer:{borderColor:withAlpha(UI.gold,.55),backgroundColor:mixColor(roomPaper(),UI.text,UI.dark ? .076 : .033)},
  writingSend:{width:'auto',minWidth:75,maxWidth:'100%',paddingHorizontal:12,flexDirection:'row',gap:6},
  inputCount:{fontSize:12,lineHeight:16,fontVariant:['tabular-nums'],color:UI.text2,textAlign:'right',marginRight:12,marginBottom:4},
  input:{flex:1,minWidth:0,minHeight:44,maxHeight:132,paddingLeft:12,paddingRight:5,paddingVertical:11,
    color:UI.text,fontSize:16,lineHeight:24,
    ...(Platform.OS==='web'?{fieldSizing:'content',outlineWidth:0}:{})},
  // The disabled editor is a single status line during a run. When the user
  // scrolls up and Jump to latest appears, its width changes but not the reader's height.
  busyInput:{height:44,maxHeight:44,paddingVertical:9,
    ...(Platform.OS==='web'?{fieldSizing:'fixed',overflow:'hidden' as const}:{})},
  shortInput:{maxHeight:86,paddingVertical:6,lineHeight:22},
  menuInput:{maxHeight:44,paddingVertical:5},
  sendButton:{width:44,minHeight:44,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:UI.gold},
  inactiveSend:{backgroundColor:UI.fg(.09)},
  namedSend:{width:'auto',minWidth:54,maxWidth:'100%',paddingHorizontal:12,paddingVertical:5},
}));
