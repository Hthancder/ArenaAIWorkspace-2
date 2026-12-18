import {queueWork} from '../../services/playback/queueReplacement';
import {createSession} from '../../services/ai-dj/sessions';
import { describeAiDjFailure } from '../../services/ai/runtime/errors';
import {djClockStamp} from '../../services/ai-dj/deviceContext';
import {AiDjMixComparison} from './AiDjMixComparison';
import {describeMixDisclosure,mixTransferCategories} from '../../services/ai-dj/contextDisclosure';
import {aiDjSetupDoor,type AiSettingsDoor} from '../../services/ai-dj/readiness';
import { Ionicons } from '@expo/vector-icons';
import {onAiOffline,sameAiConnection,useAiOnline,useAiOnlineEpoch} from '../../services/net/aiAvailability';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { enabledAiDjCatalogSources, type AiDjCatalogCandidate, type AiDjCatalogSearchProgress, type AiDjCatalogSource, type AiDjCatalogSearchResult } from '../../services/ai-dj/catalogSearch';
import { aiDjTrackIdentity, curateAiDjCandidates, filterAiDjReviewedTracks } from '../../services/ai-dj/curate';
import type { AiDjCurationResult } from '../../services/ai-dj/curate';
import { aiDjMixSummary, aiDjReasonFor, aiDjWantedArtistNames, countAiDjArtists, queueStartingAt } from '../../services/ai-dj/insight';
import type { AiDjReasonKind } from '../../services/ai-dj/insight';
import type { AiDjExplicitMode, AiDjIntentV1, AiDjTarget } from '../../services/ai-dj/intent';
import { onAiDjErase } from '../../services/ai-dj/erasure';
import { loadAiDjPreferences } from '../../services/ai-dj/preferences';
import { buildAiDjTasteSnapshot } from '../../services/ai-dj/personalization';
import { AI_DJ_SEARCH_FEATURE_ID, createAiDjCatalogSearchSessionId, registerAiDjCatalogSearchSession } from '../../services/ai-dj/searchTool';
import { chatRouteMatches } from '../../services/ai-dj/chatRunOwner';
import type { CustomProviderConfig } from '../../services/ai/providers/customOpenAiCompatible';
import { aiDjMemoryNotesAtCommit, loadAiDjMemoryNotes, sameStoredAiDjMemoryNote } from '../../services/ai-dj/memoryStore';
import {
  AI_DJ_MEMORY_BLOCK_MAX_CHARS,
  selectMemoryNotes,
  type AiDjMemoryNote,
} from '../../services/ai-dj/memoryNotes';
import {
  aiDjBlockMessage,
  aiDjComposerRequirements,
  aiDjCanShareNotes,
  checkAiDjReadiness,
  isAiDjRequestAuthorized,
  type AiDjReadiness,
  type AiDjReadinessInput,
} from '../../services/ai-dj/readiness';
import { tasteOf } from '../../services/home/tasteSignals';
import { aiDjAuthorityAtCommit, AI_DJ_POLICY_VERSION, interpretAiDjRequest, loadAiPlatformSettings, runAiDjCatalogSearchWithAi, type AiDjRunCallbacks } from '../../services/ai/appRuntime';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import type { AiDataCategory, AiStreamEvent, AiTransferBinding } from '../../services/ai/contracts/types';
import type { Track } from '../../types/music';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { useDjForeground } from './useDjAppearance';
import { useBarWave } from './miuMotion';
import { Tap } from '../ui/Tap';
import { isSettingsFixableFailure } from '../../services/ai/runtime/errors';
import type { AiErrorCode } from '../../services/ai/contracts/types';

const SOURCE_LABELS: Record<AiDjCatalogSource, { vi: string; en: string }> = {
  itunes: { vi: 'iTunes', en: 'iTunes' },
  jiosaavn: { vi: 'JioSaavn', en: 'JioSaavn' },
  monochrome: { vi: 'Monochrome', en: 'Monochrome' },
  innertube: { vi: 'YouTube Music', en: 'YouTube Music' },
  zing: { vi: 'Zing MP3', en: 'Zing MP3' },
};
const TARGETS: AiDjTarget[] = ['auto', 15, 30, 45, 60, 90];
const RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const OUTPUT_FIELD_LABELS: Record<string, { vi: string; en: string }> = {
  intent: { vi: 'toàn bộ cấu trúc intent', en: 'the overall intent structure' },
  summary: { vi: 'summary (mô tả mix)', en: 'summary (mix description)' },
  searchTerms: { vi: 'searchTerms (1–2 cụm từ tìm kiếm)', en: 'searchTerms (1–2 catalogue queries)' },
  proposedExclusions: { vi: 'proposedExclusions (danh sách cần tránh)', en: 'proposedExclusions (items to avoid)' },
  uncertainties: { vi: 'uncertainties (điểm chưa chắc chắn)', en: 'uncertainties (uncertain details)' },
  needsClarification: { vi: 'needsClarification (true/false)', en: 'needsClarification (true/false)' },
  clarificationQuestion: { vi: 'clarificationQuestion (câu hỏi làm rõ)', en: 'clarificationQuestion (follow-up question)' },
};

type ViewState = 'compose' | 'review' | 'preview' | 'no_results';

/** Why this track is in the mix, in the user's language. Every line is a fact the app observed. */
const reasonLabel = (reason: { kind: AiDjReasonKind; sources?: readonly AiDjCatalogSource[]; artist?: string }, vi: boolean): string => {
  const artist = reason.artist?.trim();
  switch (reason.kind) {
    case 'liked':
      return vi ? 'Bạn đã thích bài này' : 'You liked this';
    case 'heard':
      return vi ? 'Bạn đã nghe gần đây' : 'You played this recently';
    case 'matched_two_sources':
      return vi ? `Có trong ${reason.sources?.length || 2} nguồn` : `Found in ${reason.sources?.length || 2} sources`;
    case 'artist_you_asked_for':
      return artist ? (vi ? `Nghệ sĩ bạn nhắc: ${artist}` : `You asked for ${artist}`) : vi ? 'Nghệ sĩ bạn nhắc tới' : 'An artist you named';
    case 'first_result':
      return vi ? 'Khớp nhất với cụm tìm kiếm' : 'Best match for the search';
    case 'closest_match':
      return vi ? 'Khớp gần với cụm tìm kiếm' : 'Close match for the search';
    default:
      return vi ? 'Từ kết quả tìm kiếm' : 'From the search results';
  }
};

const errorCopy = (code: string | undefined, vi: boolean, providerStatus?: number, validationPath?: string, timeoutSeconds = 30) => {
  const status = Number.isInteger(providerStatus) && providerStatus! >= 100 && providerStatus! <= 599 ? ` · HTTP ${providerStatus}` : '';
  const outputField = validationPath ? OUTPUT_FIELD_LABELS[validationPath] : undefined;
  const outputFieldCopy = outputField ? (vi ? ` Sai trường: ${outputField.vi}.` : ` Invalid field: ${outputField.en}.`) : '';
  if (code === 'disabled') return vi ? 'AI đang tắt trong AI & Quyền riêng tư.' : 'AI is disabled in AI & Privacy.';
  if (code === 'consent_required') return vi ? 'Cần bật đồng ý gửi prompt trong AI & Quyền riêng tư.' : 'Prompt consent is required in AI & Privacy.';
  if (code === 'unsupported') return vi ? 'Chưa có endpoint hoặc model hợp lệ. Mở AI & Quyền riêng tư, kiểm tra Model ID đã lưu và bấm Lưu cấu hình.' : 'No valid endpoint or model is configured. In AI & Privacy, verify the saved Model ID and press Save config.';
  if (code === 'offline') return vi ? 'Không kết nối được endpoint. Kiểm tra URL, DNS/mạng và thử mở endpoint từ thiết bị. Hàng chờ vẫn nguyên vẹn.' : 'Could not reach the endpoint. Check its URL and device network/DNS. Your queue is unchanged.';
  if (code === 'timeout') return vi ? `Endpoint không trả lời trong ${timeoutSeconds} giây. Kiểm tra mạng, API key, model và log của provider; hàng chờ vẫn nguyên vẹn.` : `The endpoint did not respond within ${timeoutSeconds} seconds. Check the network, API key, model, and provider logs. Your queue is unchanged.`;
  if (code === 'rate_limited') return vi ? `Provider đang giới hạn yêu cầu${status}. Chờ theo giới hạn của provider rồi thử lại.` : `The provider is rate limiting requests${status}. Wait for its retry window, then try again.`;
  if (code === 'unauthorized') return vi ? `Provider từ chối xác thực${status}. Kiểm tra API key hoặc header Authorization đã lưu.` : `The provider rejected authentication${status}. Check the saved API key or Authorization header.`;
  if (code === 'provider_request_rejected') {
    if (validationPath) return describeAiDjFailure(code,vi,providerStatus,validationPath);
    if (providerStatus === 404) return vi ? 'Không tìm thấy route API (HTTP 404). Sửa API base URL — nhập gốc /v1, không thêm /chat/completions hay /responses — và chọn đúng định dạng API.' : 'API route not found (HTTP 404). Set the base URL to the API root (for example /v1, without /chat/completions or /responses) and select the matching API format.';
    if (providerStatus === 400 || providerStatus === 422) return vi ? `Provider từ chối nội dung request${status}. Thường do model không hỗ trợ Structured Outputs/JSON Schema hoặc chọn sai Chat Completions/Responses. Thử model hỗ trợ JSON Schema và đổi đúng định dạng API trong Cài đặt.` : `The provider rejected the request${status}. Common causes: the model does not support Structured Outputs/JSON Schema, or the Chat Completions/Responses format is wrong. Choose a schema-capable model and matching API format in Settings.`;
    if (providerStatus === 413) return vi ? 'Provider báo request quá lớn (HTTP 413). Kiểm tra proxy/gateway giới hạn body của endpoint.' : 'The provider rejected the request as too large (HTTP 413). Check the endpoint proxy/gateway body limit.';
    return vi ? `Provider từ chối request${status}. Đối chiếu API base URL, định dạng API và khả năng JSON Schema của model trong AI & Quyền riêng tư.` : `The provider rejected the request${status}. Check the API base URL, API format, and whether the model supports JSON Schema in AI & Privacy.`;
  }
  if (code === 'invalid_response') return vi ? 'Endpoint đã trả lời nhưng response không đúng JSON OpenAI-compatible mà app hỗ trợ. Kiểm tra API base URL và chọn đúng Chat Completions hoặc Responses; endpoint phải trả JSON, không phải SSE/streaming.' : 'The endpoint responded, but not with a supported OpenAI-compatible JSON response. Check the API base URL and choose the correct Chat Completions or Responses format; the endpoint must return JSON, not SSE/streaming.';
  if (code === 'invalid_output') return vi ? `Model có trả lời nhưng không tạo được intent dùng được.${outputFieldCopy} Chỉ cần một mô tả ngắn hoặc một cụm tìm kiếm có thể dùng cho catalogue. Chọn model hỗ trợ JSON Schema/Structured Outputs hoặc thử prompt rõ hơn.` : `The model replied, but did not produce a usable intent.${outputFieldCopy} A short summary or one catalogue query is enough. Select a model that supports JSON Schema/Structured Outputs or make the prompt clearer.`;
  if (code === 'incomplete_response') return vi ? 'Provider/model đã cắt cụt câu trả lời trước khi hoàn tất. Thử prompt ngắn hơn hoặc model có giới hạn output lớn hơn.' : 'The provider/model truncated its response. Try a shorter prompt or a model with a larger output limit.';
  if (code === 'provider_refused') return vi ? 'Provider/model từ chối yêu cầu theo chính sách của họ. Thử mô tả trung tính hơn hoặc kiểm tra policy của provider.' : 'The provider/model refused this request under its policy. Rephrase it neutrally or check the provider policy.';
  if (code === 'provider_error') return vi ? `Máy chủ provider báo lỗi${status}. Thử lại sau; nếu lặp lại, kiểm tra trạng thái dịch vụ hoặc log provider.` : `The provider server returned an error${status}. Retry later; if it repeats, check provider service status or logs.`;
  if (code === 'cancelled') return vi ? 'Đã huỷ yêu cầu.' : 'Request cancelled.';
  return vi ? 'Không thể hoàn tất yêu cầu AI DJ. Hàng chờ không thay đổi.' : 'AI DJ could not complete this request. The queue is unchanged.';
};

export const AiDjComposerModal: React.FC<{
  visible: boolean;
  onRunningChange?: (running:boolean)=>void;
  onClose: () => void;
  onUseStandardMix: () => void;
  onOpenSettings: (door?:AiSettingsDoor) => void;
  /** The conversation is the other half of the same feature; don't make people leave and hunt. */
  onOpenChat: () => void;
}> = ({ visible, onRunningChange, onClose, onUseStandardMix, onOpenSettings, onOpenChat }) => {
  const {
    prefs, ambient, history, likedTracks, queue, queueIndex, queuePlaybackToken, playTrack, appendReviewedQueue, saveAiDjPlaylistChecked,
    setIsPlayerOpen, searchAiDjCatalog, isBlocked,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const availableSources = useMemo(
    () => enabledAiDjCatalogSources(prefs.enabledModules, Platform.OS),
    [prefs.enabledModules]
  );
  const online=useAiOnline(),link=useAiOnlineEpoch();
  const [prompt, setPrompt] = useState('');
  const [mustAvoid, setMustAvoid] = useState('');
  const [target, setTarget] = useState<AiDjTarget>('auto');
  const [customTarget, setCustomTarget] = useState('');
  const [shareLocalTime, setShareLocalTime] = useState(false);
  const [shareTaste, setShareTaste] = useState(false);
  const [avoidRecent, setAvoidRecent] = useState(false);
  const [explicitMode, setExplicitMode] = useState<AiDjExplicitMode>('default');
  const [sources, setSources] = useState<AiDjCatalogSource[]>([]);
  const [view, setView] = useState<ViewState>('compose');
  const [intent, setIntent] = useState<AiDjIntentV1 | null>(null);
  const [intentSignature, setIntentSignature] = useState('');
  const [terms, setTerms] = useState<string[]>([]);
  const [currentTask, setCurrentTask] = useState<'intent' | 'tool' | null>(null);
  const [progressLabel, setProgressLabel] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmedSuggestions, setConfirmedSuggestions] = useState<string[]>([]);
  const [catalogResult, setCatalogResult] = useState<AiDjCatalogSearchResult | null>(null);
  const [candidatePool, setCandidatePool] = useState<readonly AiDjCatalogCandidate[]>([]);
  const [curation, setCuration] = useState<AiDjCurationResult | null>(null);
  const [previewTracks, setPreviewTracks] = useState<Track[]>([]);
  const [reserveTracks, setReserveTracks] = useState<Track[]>([]);
  const [abOpen,setAbOpen]=useState(false);
  const chosenComparison=useRef<readonly Track[]|undefined>(undefined);
  const comparisonOwner=useRef(0),removedFromMix=useRef(new Set<string>()),lastPlaylist=useRef(''),savingPlaylist=useRef(false);
  const [requestId, setRequestId] = useState('');
  const [alternate, setAlternate] = useState(0);
  const [loading, setLoading] = useState(false);
  const runningObserver=useRef(onRunningChange);runningObserver.current=onRunningChange;
  useEffect(()=>{runningObserver.current?.(loading);},[loading]);
  useEffect(()=>()=>runningObserver.current?.(false),[]);
  const [readiness, setReadiness] = useState<AiDjReadiness | null>(null);
  const [notes, setNotes] = useState<readonly AiDjMemoryNote[]>([]);
  const [memorySharing, setMemorySharing] = useState(false);
  const [timeoutSeconds, setTimeoutSeconds] = useState(30);
  const [systemQuiet, setReduceMotion] = useState(true);
  const foreground = useDjForeground();
  const reduceMotion = systemQuiet || ambient.reduceMotion || ambient.lowPower || prefs.motionFx === 'off';
  const [error, setError] = useState('');
  /**
   * Which failures the AI & Privacy screen can actually fix.
   *
   * Every message in this screen used to end with "check AI & Privacy", including a rate limit and a
   * cancelled search. `settingsFixCode` is set only by the failures a settings change addresses, and
   * the error line grows one button that goes to the exact page.
   */
  const [settingsFixCode, setSettingsFixCode] = useState<AiErrorCode | null>(null);
  const setFailure = useCallback((message: string, code?: string) => {
    setError(message);
    setSettingsFixCode(code && isSettingsFixableFailure(code as AiErrorCode) ? (code as AiErrorCode) : null);
  }, []);
  const stageOpacity = useRef(new Animated.Value(1)).current;
  const stageOffset = useRef(new Animated.Value(0)).current;
  const [queueConfirm, setQueueConfirm] = useState<'play' | 'add' | null>(null);
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const appendReview=useRef<{queue:Track[];index:number;token:number;preview:Track[];current:()=>boolean}|null>(null);
  const submitting=useRef(false);
  const [adding,setAdding]=useState(false);
  const choice=useRef({allowDuplicates,queueConfirm});
  choice.current={allowDuplicates,queueConfirm};
  const [playlistName, setPlaylistName] = useState('');
  /** set when the confirm box is asking about one specific track instead of the whole mix */
  const [pendingPlayIndex, setPendingPlayIndex] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState('');
  const controller = useRef<AbortController | null>(null);
  // The screen lives in the retained Home tab; a sheet is only a viewport on this process-local run.
  const opened = useRef(false);
  const showing=useRef(visible);showing.current=visible;
  const liveSources=useRef(availableSources);liveSources.current=availableSources;
  const bound = useRef<{base:string;model:string;config:CustomProviderConfig;stamp:string;sources:readonly AiDjCatalogSource[];categories:readonly AiDataCategory[];notes:readonly AiDjMemoryNote[]}|null>(null);
  const stampOf=(s:AiDjReadinessInput['settings'])=>s.consents.filter(r=>r.policyVersion===AI_DJ_POLICY_VERSION&&r.providerId==='custom-openai-compatible'&&['ai-dj',AI_DJ_SEARCH_FEATURE_ID].includes(r.featureId)).map(r=>r.featureId+':'+r.grantedAt).sort().join('|');
  const clearRetained=useCallback(()=>{
    ++comparisonOwner.current;setAbOpen(false);removedFromMix.current.clear();chosenComparison.current=undefined;lastPlaylist.current='';
    controller.current?.abort();controller.current=null;bound.current=null;
    setView('compose');setIntent(null);setIntentSignature('');setTerms([]);setConfirmedSuggestions([]);
    setCatalogResult(null);setCandidatePool([]);setCuration(null);setPreviewTracks([]);setReserveTracks([]);
    setLoading(false);setCurrentTask(null);setProgressLabel('');setActionMessage('');setQueueConfirm(null);setPendingPlayIndex(null);
    setError('');setSettingsFixCode(null);
  },[]);
  // Only the rows actually shared bind this run. Keep the verified references, not plain
  // labels: a same-text edit or restoration after an erase is not the original grant.
  const notesMatch = (chosen: readonly AiDjMemoryNote[], live: readonly AiDjMemoryNote[]) =>
    chosen.every(note => live.some(row => sameStoredAiDjMemoryNote(row, note)));
  const dropChangedNotes = (live: readonly AiDjMemoryNote[], sharing:boolean) => {
    clearRetained(); setNotes(live); setMemorySharing(sharing);
    setFailure(vi ? 'Ghi chú dùng cho mix đã thay đổi hoặc không còn được chia sẻ. Mô tả của bạn vẫn ở đây; hãy tạo lại mix.'
      : 'Notes used for this mix changed or are no longer shared. Your description is still here; build the mix again.');
  };
  useEffect(()=>{
    const off=onAiDjErase(()=>{clearRetained();setPrompt('');setMustAvoid('');setNotes([]);setPlaylistName('');});
    return ()=>{off();controller.current?.abort();controller.current=null;bound.current=null;};
  },[clearRetained]);
  useEffect(()=>onAiOffline(clearRetained),[clearRetained]);
  const stageScroll = useRef<ScrollView>(null);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduceMotion);
    return () => { mounted = false; subscription?.remove(); };
  }, []);

  useEffect(() => {
    stageOpacity.stopAnimation();
    stageOffset.stopAnimation();
    if (!visible || reduceMotion) {
      stageOpacity.setValue(1);
      stageOffset.setValue(0);
      return;
    }
    stageOpacity.setValue(0);
    stageOffset.setValue(10);
    Animated.parallel([
      Animated.timing(stageOpacity, { toValue: 1, duration: 230, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(stageOffset, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    return () => { stageOpacity.stopAnimation(); stageOffset.stopAnimation(); };
  }, [reduceMotion, stageOffset, stageOpacity, view, visible]);

  useEffect(() => {
    if (!visible) return;
    requestAnimationFrame(() => stageScroll.current?.scrollTo({ y: 0, animated: false }));
  }, [view, visible]);

  const formSignature = JSON.stringify({ prompt, mustAvoid, target, customTarget, shareLocalTime, shareTaste, avoidRecent, explicitMode, sources });
  const formSignatureRef = useRef(formSignature);
  formSignatureRef.current = formSignature;
  const overLimit = prompt.trim().length > 500;
  const customNumber = Number(customTarget);
  const validCustom = Number.isInteger(customNumber) && customNumber >= 15 && customNumber <= 180;
  const selectedTarget: AiDjTarget = customTarget.length ? customNumber : target;
  const confirmedExclusions = useMemo(
    () => [...new Set([...mustAvoid.split('\n').map((value) => value.trim()).filter(Boolean), ...confirmedSuggestions])],
    [mustAvoid, confirmedSuggestions]
  );
  const intentIsCurrent = !!intent && intentSignature === formSignatureRef.current;
  const personalContext = () => {
    const context: { appLanguage: 'vi' | 'en'; localTime?: string; tasteProfile?: ReturnType<typeof buildAiDjTasteSnapshot> } = { appLanguage: vi ? 'vi' : 'en' };
    if (shareLocalTime) {
      // Legacy Mix consent covers civil time and a short offset, not an IANA area.
      context.localTime = djClockStamp(Date.now(),true,false);
    }
    if (shareTaste) context.tasteProfile = buildAiDjTasteSnapshot(history, likedTracks,Date.now(),isBlocked);
    return context;
  };
  const onRunEvent: NonNullable<AiDjRunCallbacks['onEvent']> = (event) => {
    if (event.stage === 'authorizing') setProgressLabel(vi ? 'Đang kiểm tra quyền riêng tư…' : 'Checking privacy permissions…');
    if (event.stage === 'provider_call') setProgressLabel(vi ? 'Đang kết nối endpoint AI…' : 'Contacting your AI endpoint…');
    if (event.stage === 'tool_dispatch') setProgressLabel(vi ? 'Đang tìm trong các nguồn đã chọn…' : 'Searching your selected sources…');
    if (event.stage === 'completed') setProgressLabel(vi ? 'Đã hoàn tất' : 'All done');
    if (event.stage === 'failed') setProgressLabel(vi ? 'Đã xảy ra lỗi' : 'Something went wrong');
    if (event.stage === 'cancelled') setProgressLabel(vi ? 'Đã huỷ' : 'Cancelled');
  };
  const onStreamEvent: NonNullable<AiDjRunCallbacks['onStreamEvent']> = (event: AiStreamEvent) => {
    if (event.type !== 'tool_progress' || !event.data || typeof event.data !== 'object') return;
    const data = event.data as Record<string, unknown>;
    const sourceId = data.sourceId;
    if (typeof sourceId !== 'string' || !Object.prototype.hasOwnProperty.call(SOURCE_LABELS, sourceId)) return;
    const sourceName = SOURCE_LABELS[sourceId as AiDjCatalogSource][vi ? 'vi' : 'en'];
    const status = data.status === 'searching'
      ? (vi ? 'đang tìm…' : 'searching…')
      : data.status === 'success'
        ? (vi ? 'đã có kết quả' : 'results found')
        : data.status === 'empty'
          ? (vi ? 'không có kết quả' : 'no results')
          : data.status === 'timed_out'
            ? (vi ? 'hết thời gian' : 'timed out')
            : data.status === 'cancelled'
              ? (vi ? 'đã huỷ' : 'cancelled')
              : data.status === 'partial'
                ? (vi ? 'kết quả một phần' : 'partial results')
                : (vi ? 'nguồn gặp lỗi' : 'source unavailable');
    setProgressLabel(`${sourceName} · ${status}`);
  };
  const runCallbacks: AiDjRunCallbacks = { onEvent: onRunEvent, onStreamEvent };

  useEffect(() => {
    if(!visible)return;
    if(!opened.current){
      opened.current=true;setSources([...availableSources]);
      setPlaylistName(vi ? `AI Mix · ${new Date().toLocaleDateString('vi-VN')}` : `AI Mix · ${new Date().toLocaleDateString('en-US')}`);
    }
    let current = true;
    (async () => {
      await customProviderConfigRepository.load();
      const [settings, config, behavior, savedNotes] = await Promise.all([
        loadAiPlatformSettings(), customProviderConfigRepository.load(), loadAiDjPreferences(), loadAiDjMemoryNotes(),
      ]);
      if (!current) return;
      setNotes(savedNotes);
      const prior=bound.current;
      if(prior?.notes.length && (!aiDjCanShareNotes(settings,AI_DJ_POLICY_VERSION,'ai-dj') || !notesMatch(prior.notes,savedNotes))){
        dropChangedNotes(savedNotes,aiDjCanShareNotes(settings,AI_DJ_POLICY_VERSION,'ai-dj'));
      } else if(prior&&(prior.sources.some(s=>!liveSources.current.includes(s))||!isAuthorized(settings,config,prior.categories)||config?.baseUrl!==prior.base||config?.modelId!==prior.model||stampOf(settings)!==prior.stamp)){
        clearRetained();setFailure(vi?'Quyền hoặc endpoint đã đổi. Hãy tạo mix mới.':'Permission or endpoint changed. Build a fresh mix.','consent_required');
      }
      setTimeoutSeconds(behavior.timeoutSeconds);
      // Same function the conversation uses. This screen used to compute its own answer with three
      // booleans in a different order, which is how the two doors ended up disagreeing.
      const consentReceipt = settings.consents.find((entry) => entry.providerId === 'custom-openai-compatible' && entry.featureId === 'ai-dj' && entry.policyVersion === AI_DJ_POLICY_VERSION);
      const consent = !!consentReceipt?.categories.includes('prompt');
      setShareLocalTime(consent && settings.remoteDataCategories.includes('local_preference') && !!consentReceipt?.categories.includes('local_preference'));
      setShareTaste(consent && settings.remoteDataCategories.includes('listening_history') && !!consentReceipt?.categories.includes('listening_history'));
      const readiness = checkAiDjReadiness({
        settings,
        config,
        policyVersion: AI_DJ_POLICY_VERSION,
        ...aiDjComposerRequirements(AI_DJ_SEARCH_FEATURE_ID),
      });
      setReadiness(readiness);
      setMemorySharing(aiDjCanShareNotes(settings,AI_DJ_POLICY_VERSION,'ai-dj'));
    })().catch(() => { if (current) setError(vi ? 'Không đọc được cấu hình AI. Không gửi yêu cầu.' : 'Could not read AI settings. No request was sent.'); });
    return () => { current = false; };
  }, [availableSources, vi, visible]);

  useEffect(() => {
    if (visible) setSources((current) => current.filter((source) => availableSources.includes(source)));
  }, [availableSources, visible]);

  const toggleSource = (source: AiDjCatalogSource) => {
    setSources((current) => current.includes(source)
      ? current.filter((value) => value !== source)
      : availableSources.includes(source) ? [...current, source] : current);
  };
  const useTarget = (value: AiDjTarget) => { setTarget(value); setCustomTarget(''); };
  // One source of truth: the readiness snapshot, which is what the banner above the button shows.
  // Three local booleans used to shadow it — two of them were never written after a refactor, so the
  // button stayed dead with no way to see why. There is nothing to reconcile if there is one value.
  const allGuardsReady = readiness?.ready === true;

  const onDismiss = () => {
    setQueueConfirm(null);setPendingPlayIndex(null);onClose();
  };

  /**
   * The single authorization question for this screen, used before sending and again after the
   * answer comes back. `extraCategories` is what this particular request will actually carry
   * (local time, taste), so consent is checked against the real payload, not the maximum.
   */
  const isAuthorized = (
    current: AiDjReadinessInput['settings'],
    config: AiDjReadinessInput['config'],
    extraCategories: readonly string[] = []
  ) => isAiDjRequestAuthorized({
    settings: current,
    config,
    policyVersion: AI_DJ_POLICY_VERSION,
    ...aiDjComposerRequirements(AI_DJ_SEARCH_FEATURE_ID),
  }, extraCategories);

  const assertBound=async(aborter:AbortController,route?:AiTransferBinding)=>{
    const b=bound.current;
    const [config,settings]=await Promise.all([customProviderConfigRepository.load(),loadAiPlatformSettings()]);
    if(!b||b.sources.some(s=>!liveSources.current.includes(s))||controller.current!==aborter||aborter.signal.aborted||bound.current!==b||config?.baseUrl!==b.base||
      config?.modelId!==b.model||(route&&!chatRouteMatches(route,b.config))||stampOf(settings)!==b.stamp||!isAuthorized(settings,config,b.categories))
      throw Object.assign(new Error('The current recipient or authorization changed'),{code:'consent_required'});
    if(b.notes.length) {
      const live = aiDjMemoryNotesAtCommit(await loadAiDjMemoryNotes());
      if(controller.current!==aborter||aborter.signal.aborted||bound.current!==b)throw {code:'cancelled'};
      const end=aiDjAuthorityAtCommit(settings,config);
      const sharing=aiDjCanShareNotes(end.settings,AI_DJ_POLICY_VERSION,'ai-dj');
      if(!sharing||!notesMatch(b.notes,live)) {
        dropChangedNotes(live,sharing); throw {code:'cancelled'};
      }
      if(!end.config?.modelId||!chatRouteMatches({...end.config,modelId:end.config.modelId},b.config)||
        stampOf(end.settings)!==b.stamp||!isAuthorized(end.settings,end.config,b.categories))throw {code:'consent_required'};
    }
  };
  const interpret = async () => {
    if(!sameAiConnection(link)||controller.current)return;
    setFailure(''); setActionMessage('');
    if (!prompt.trim() || overLimit || !sources.length || (customTarget.length > 0 && !validCustom)) return;
    if (!allGuardsReady) {
      // Same wording as the conversation, from the same function: one blocker, named.
      setFailure(readiness?.blockedBy
        ? aiDjBlockMessage(readiness.blockedBy, vi)
        : (vi ? 'Hãy bật AI và AI DJ trong Cài đặt → AI & Quyền riêng tư.' : 'Enable AI and AI DJ in Settings → AI & Privacy.'), 'consent_required');
      return;
    }
    const signatureAtStart = formSignatureRef.current;
    const contextAtStart = personalContext();
    const aborter = new AbortController(); controller.current = aborter;
    setCurrentTask('intent');
    setProgressLabel(vi ? 'Đang chuẩn bị yêu cầu…' : 'Preparing your request…');
    setLoading(true);
    let autoSearch: { readonly plan: AiDjIntentV1; readonly runId: string; readonly signature: string } | undefined;
    try {
      const [configAtStart, settingsAtStart, notesNow] = await Promise.all([
        customProviderConfigRepository.load(), loadAiPlatformSettings(), loadAiDjMemoryNotes(),
      ]);
      if (aborter.signal.aborted) return;
      const sharingNow = aiDjCanShareNotes(settingsAtStart,AI_DJ_POLICY_VERSION,'ai-dj');
      const selectedNotes = sharingNow && memorySharing
        ? selectMemoryNotes(notesNow, AI_DJ_MEMORY_BLOCK_MAX_CHARS, vi ? 'vi' : 'en', prompt)
        : [];
      const memoryNotes = selectedNotes.map(note => note.text);
      setNotes(notesNow);
      setMemorySharing(sharingNow);
      const requiredCategories=mixTransferCategories({taste:!!contextAtStart.tasteProfile,clock:!!contextAtStart.localTime,notes:memoryNotes.length});
      const authorizedAtStart = isAuthorized(settingsAtStart, configAtStart, requiredCategories);
      if (!authorizedAtStart) { setFailure(vi ? 'Cấu hình AI hoặc đồng ý đã thay đổi. Hãy kiểm tra Cài đặt.' : 'AI settings or consent changed. Recheck Settings.', 'consent_required'); return; }
      if(!configAtStart?.modelId)return;
      bound.current={base:configAtStart.baseUrl,model:configAtStart.modelId,config:configAtStart,stamp:stampOf(settingsAtStart),sources:[...sources],categories:requiredCategories,notes:selectedNotes};
      const result = await interpretAiDjRequest({
        prompt: prompt.trim(), personalContext: contextAtStart,
        target: selectedTarget, useListeningTaste: !!contextAtStart.tasteProfile,
        avoidRecentlyPlayed: avoidRecent, explicitMode, sources,
        ...(memoryNotes.length ? { memoryNotes } : {}),
      }, aborter.signal, {...runCallbacks,assertCurrent:route=>assertBound(aborter,route)});
      if (aborter.signal.aborted) return;
      const [configNow, settingsNow] = await Promise.all([
        customProviderConfigRepository.load(),
        loadAiPlatformSettings(),
      ]);
      // Consent can be revoked while the request is in flight; the endpoint can change too. Ask the
      // same question again, and compare the recipient explicitly (a new endpoint is a new recipient).
      const stillAuthorized = isAuthorized(settingsNow, configNow, requiredCategories) &&
        !!configNow && configNow.baseUrl === configAtStart?.baseUrl && configNow.modelId === configAtStart?.modelId;
      if (aborter.signal.aborted||controller.current!==aborter)return;
      if (!stillAuthorized || signatureAtStart !== formSignatureRef.current || stampOf(settingsNow)!==bound.current?.stamp) {
        setFailure(vi ? 'Yêu cầu hoặc cấu hình đã thay đổi; bỏ intent cũ. Hãy thử lại.' : 'The request or AI configuration changed; discarded the stale intent. Try again.');
        return;
      }
      await assertBound(aborter);
      setRequestId(result.requestId);
      setIntent(result.value);
      setIntentSignature(signatureAtStart);
      setTerms([...result.value.searchTerms]);
      setConfirmedSuggestions([]);
      setView('review');
      if (!result.value.needsClarification) autoSearch = { plan: result.value, runId: result.requestId, signature: signatureAtStart };
    } catch (caught: any) {
      if (!aborter.signal.aborted) setFailure(errorCopy(caught?.code, vi, caught?.providerStatus, caught?.validationPath, timeoutSeconds), caught?.code);
    } finally {
      if(controller.current!==aborter)return;
      controller.current = null;
      setLoading(false);
      setCurrentTask(null);
      setProgressLabel('');
      if (autoSearch && !aborter.signal.aborted) void search(autoSearch.plan, autoSearch.plan.searchTerms, autoSearch.signature, autoSearch.runId);
    }
  };

  const localTaste = useMemo(() => tasteOf(history), [history]);
  const recentIdentities = useMemo(() => {
    const now = Date.now();
    return new Set(history.filter((event) => event.playedAt <= now && now - event.playedAt <= RECENT_WINDOW_MS).map((event) => aiDjTrackIdentity(event.track)));
  }, [history]);
  const localTasteScores = useMemo(() => {
    const scores = new Map<string, number>();
    if (!localTaste) return scores;
    localTaste.topTracks.forEach((track, index) => scores.set(aiDjTrackIdentity(track), 1 - index / Math.max(1, localTaste.topTracks.length)));
    return scores;
  }, [localTaste]);
  const likedIdentities = useMemo(() => new Set(likedTracks.map(aiDjTrackIdentity)), [likedTracks]);
  // artists the user actually named in the request — used only to explain a pick, never to search
  // Artists the person asked *for*, from the search terms only — never the exclusion list, which
  // once produced the exact opposite sentence under a track ("you asked for X" on a track chosen
  // despite X). The rule lives in `aiDjWantedArtistNames` so it is tested.
  const wantedArtistNames = useMemo(() => aiDjWantedArtistNames(intent?.searchTerms || []), [intent]);

  const curate = (pool: readonly AiDjCatalogCandidate[], seed: string) => curateAiDjCandidates({
    candidates: pool,
    target: selectedTarget,
    explicitMode,
    confirmedExclusions,
    isBlocked,
    useListeningTaste: true,
    tasteAvailable: !!localTaste,
    tasteScores: localTasteScores,
    likedIdentities,
    avoidRecentlyPlayed: avoidRecent,
    recentlyPlayedIdentities: recentIdentities,
    seed,
  });

  const search = async (
    plan: AiDjIntentV1 | null = intent,
    searchTerms: readonly string[] = terms,
    signature: string = intentSignature,
    runId: string = requestId
  ) => {
    if (!sameAiConnection(link) || controller.current || !plan || signature !== formSignatureRef.current || searchTerms.length < 1 || searchTerms.length > 4 || searchTerms.some((term) => !term.trim() || term.trim().length > 180) || !sources.length) return;
    setFailure(''); setActionMessage('');
    const aborter = new AbortController(); controller.current = aborter;
    const confirmedQueries = searchTerms.map((term) => term.trim());
    setCurrentTask('tool');
    setProgressLabel(vi ? 'Đang tìm bài trong catalogue…' : 'Searching music catalogues…');
    setLoading(true);
    const sessionId = createAiDjCatalogSearchSessionId();
    const searchSession = registerAiDjCatalogSearchSession(
      { sessionId, queries: confirmedQueries, sources },
      (signal, onProgress) => searchAiDjCatalog(confirmedQueries, sources, signal, timeoutSeconds * 1_000, onProgress)
    );
    try {
      await runAiDjCatalogSearchWithAi({ sessionId, queries: confirmedQueries, sources }, aborter.signal, {...runCallbacks,assertCurrent:route=>assertBound(aborter,route)});
      if (controller.current!==aborter)return;
      if (aborter.signal.aborted) {
        setView('review');
        setActionMessage(vi ? 'Đã huỷ tìm kiếm; chưa thay đổi hàng chờ.' : 'Search cancelled; your queue was not changed.');
        return;
      }
      await assertBound(aborter);
      const result = searchSession.getResult();
      if (!result) throw Object.assign(new Error('Search tool did not return an app-owned result'), { code: 'tool_error' });
      const ranked = curate(result.candidates, `${runId}:0`);
      ++comparisonOwner.current;setAbOpen(false);removedFromMix.current.clear();chosenComparison.current=undefined;lastPlaylist.current='';
      setCatalogResult(result);
      setCandidatePool(result.candidates);
      setCuration(ranked);
      setPreviewTracks([...ranked.tracks]);
      setReserveTracks([...ranked.reserve]);
      setAlternate(0);
      setView(ranked.tracks.length ? 'preview' : 'no_results');
    } catch (caught: any) {
      if (controller.current!==aborter)return;
      if (aborter.signal.aborted) {
        setView('review');
      } else if (caught?.code === 'invalid_output' || caught?.code === 'policy_rejected' || caught?.code === 'invalid_response') {
        setFailure(vi
          ? 'Model không gọi đúng tool tìm catalogue (cần đúng 1 lần gọi với cụm từ và nguồn bạn đã xác nhận). Chưa tìm catalogue nào; hãy thử lại hoặc dùng model hỗ trợ function calling.'
          : 'The model did not make exactly one valid catalogue-tool call with your confirmed terms and sources. No catalogue search ran; retry or use a model that supports function calling.', 'invalid_output');
        setView('review');
      } else if (caught?.code === 'provider_request_rejected' && !caught?.validationPath) {
        setFailure(vi
          ? `Provider từ chối yêu cầu tool${caught?.providerStatus ? ` (HTTP ${caught.providerStatus})` : ''}. Kiểm tra model có hỗ trợ function calling/JSON Schema và API format đã chọn; chưa tìm catalogue nào.`
          : `The provider rejected the tool request${caught?.providerStatus ? ` (HTTP ${caught.providerStatus})` : ''}. Check function-calling/JSON Schema support and the selected API format; no catalogue search ran.`, 'provider_request_rejected');
        setView('review');
      } else if (caught?.code === 'timeout') {
        setFailure(vi
          ? `Tool AI hoặc tìm catalogue vượt quá thời hạn ${timeoutSeconds} giây. Giảm số nguồn đã chọn hoặc tăng thời hạn trong AI & Quyền riêng tư; hàng chờ không đổi.`
          : `The AI tool call or catalogue search exceeded the ${timeoutSeconds}-second deadline. Reduce selected sources or raise the timeout in AI & Privacy; your queue is unchanged.`, 'timeout');
        setView('review');
      } else if (['offline', 'unauthorized', 'rate_limited', 'provider_error', 'incomplete_response', 'provider_refused'].includes(caught?.code)) {
        setFailure(errorCopy(caught?.code, vi, caught?.providerStatus, caught?.validationPath, timeoutSeconds), caught?.code);
        setView('review');
      } else {
        setFailure(vi ? 'Không thể chạy tool tìm catalogue. Cụm từ và hàng chờ vẫn được giữ nguyên.' : 'The catalogue tool could not run. Your confirmed terms and queue were preserved.');
        setView('review');
      }
    } finally {
      searchSession.dispose();
      if(controller.current!==aborter)return;
      controller.current = null;
      setLoading(false);
      setCurrentTask(null);
      setProgressLabel('');
    }
  };

  const tryAnother = () => {
    const identities = new Set(previewTracks.map(aiDjTrackIdentity));
    const fresh = candidatePool.filter((candidate) => !identities.has(aiDjTrackIdentity(candidate.track)));
    if (!fresh.length) {
      setActionMessage(vi ? 'Không còn bài chưa dùng trong kết quả hiện tại. Hãy sửa cụm từ hoặc tìm lại.' : 'No unused tracks remain in these results. Edit the terms or search again.');
      return;
    }
    const next = alternate + 1;
    const ranked = curate(fresh, `${requestId}:${next}`);
    setAlternate(next); setCuration(ranked); setPreviewTracks([...ranked.tracks]);
    const reserveByIdentity = new Map([...ranked.reserve, ...previewTracks].map((track) => [aiDjTrackIdentity(track), track]));
    ranked.tracks.forEach((track) => reserveByIdentity.delete(aiDjTrackIdentity(track)));
    setReserveTracks([...reserveByIdentity.values()]);
    setActionMessage('');
    setView(ranked.tracks.length ? 'preview' : 'no_results');
  };

  const replaceTrack = (index: number) => {
    const current = previewTracks;
    const displayed = new Set(current.filter((_, i) => i !== index).map(aiDjTrackIdentity));
    const eligibleReserve = filterAiDjReviewedTracks(reserveTracks, {
      confirmedExclusions, explicitMode, isBlocked, avoidRecentlyPlayed: avoidRecent,
      recentlyPlayedIdentities: recentIdentities,
    });
    const replacement = eligibleReserve.find((track) => !displayed.has(aiDjTrackIdentity(track)));
    if (!replacement) {
      setActionMessage(vi ? 'Không còn bài thay thế phù hợp trong kết quả đã tìm.' : 'No eligible replacement remains in the current results.');
      return;
    }
    const identity = aiDjTrackIdentity(replacement);
    const oldTrack = current[index];
    setPreviewTracks(current.map((track, i) => i === index ? replacement : track));
    setReserveTracks((pool) => [...pool.filter((track) => aiDjTrackIdentity(track) !== identity), oldTrack]);
    setActionMessage('');
  };

  /**
   * Drop a reviewed track and return it to the replacement pool.
   *
   * Without this, removing tracks by hand shrank the only source "swap" draws from, so a person who
   * removed the tracks they did not like then found "swap" had nothing left to offer.
   */
  const removeTrack = (index: number) => {
    const track = previewTracks[index];
    if (!track) return;
    removedFromMix.current.add(aiDjTrackIdentity(track));
    setPreviewTracks((current) => current.filter((_, i) => i !== index));
    setReserveTracks((pool) => (pool.some((item) => aiDjTrackIdentity(item) === aiDjTrackIdentity(track))
      ? pool
      : [...pool, track]));
    setActionMessage('');
  };

  const filterReviewed = (rows:readonly Track[]) => filterAiDjReviewedTracks(rows, {
    confirmedExclusions, explicitMode, isBlocked, avoidRecentlyPlayed: avoidRecent,
    recentlyPlayedIdentities: recentIdentities,
  });

  const finalTracks = () => filterReviewed(previewTracks);
  const currentReview=useRef({rows:previewTracks,filter:filterReviewed});currentReview.current={rows:previewTracks,filter:filterReviewed};
  const closeComparison=()=>{++comparisonOwner.current;setAbOpen(false);};
  const useComparison=async(rows:readonly Track[])=>{
    const token=comparisonOwner.current,old=previewTracks;
    if(!await canUseRetainedPreview()||token!==comparisonOwner.current||currentReview.current.rows!==old)return;
    const eligible=currentReview.current.filter;
    if(rows.length!==old.length||eligible(old).length!==old.length||eligible(rows).length!==rows.length){
      setError(vi?'Danh sách đã thay đổi. Không áp dụng bản so sánh.':'Eligibility changed. No comparison was applied.');closeComparison();return;}
    const used=new Set(rows.map(aiDjTrackIdentity));
    const nextPool=new Map([...reserveTracks,...old].map(t=>[aiDjTrackIdentity(t),t]));
    setReserveTracks([...nextPool].filter(([k])=>!used.has(k)&&!removedFromMix.current.has(k)).map(([,t])=>t));
    const selected=[...rows];chosenComparison.current=selected;setPreviewTracks(selected);setQueueConfirm(null);setPendingPlayIndex(null);closeComparison();
    setActionMessage(vi?'Đã chọn bản xem trước. Chưa phát hoặc lưu bài.':'Preview selected. Nothing played or saved.');
  };

  /**
   * Start a reviewed track with the rest of the mix behind it.
   *
   * Split in two on purpose. The confirmed path used to call back into `playOne`, which asked
   * "this will replace the queue, continue?" again because the queue was still non-empty — the
   * confirm button re-opened its own dialog and the mix could never start on a device that was
   * already playing something.
   */
  const canUseRetainedPreview=async(capture?:(guard:()=>boolean)=>void)=>{
    const b=bound.current,expectedRows=previewTracks;if(!b||!showing.current)return false;
    try{
      const [config,settings]=await Promise.all([customProviderConfigRepository.load(),loadAiPlatformSettings()]);
      if(!showing.current||bound.current!==b||currentReview.current.rows!==expectedRows)return false;
      if(b.notes.length) {
        const live = aiDjMemoryNotesAtCommit(await loadAiDjMemoryNotes());
        if(!showing.current||bound.current!==b||currentReview.current.rows!==expectedRows)return false;
        const end=aiDjAuthorityAtCommit(settings,config);
        const sharing=aiDjCanShareNotes(end.settings,AI_DJ_POLICY_VERSION,'ai-dj');
        if(!sharing||!notesMatch(b.notes,live)){dropChangedNotes(live,sharing);return false;}
        if(!end.config?.modelId||!chatRouteMatches({...end.config,modelId:end.config.modelId},b.config)||
          stampOf(end.settings)!==b.stamp||!isAuthorized(end.settings,end.config,b.categories))throw {code:'consent_required'};
      }
      if(chosenComparison.current===expectedRows && currentReview.current.filter(expectedRows).length!==expectedRows.length){
        setFailure(vi?'Một bài trong bản đã chọn không còn hợp lệ. Hãy bỏ bài đó hoặc tạo mix mới.':'A track in your chosen version is no longer eligible. Remove it or build a fresh mix.');return false;
      }
      if(!b.sources.some(s=>!liveSources.current.includes(s))&&config?.baseUrl===b.base&&config.modelId===b.model&&
        stampOf(settings)===b.stamp&&isAuthorized(settings,config,b.categories)){
        capture?.(()=>{
          const live=aiDjAuthorityAtCommit(settings,config);
          return !!live.config?.modelId&&chatRouteMatches({...live.config,modelId:live.config.modelId},b.config)&&
            stampOf(live.settings)===b.stamp&&isAuthorized(live.settings,live.config,b.categories)&&
            !b.sources.some(s=>!liveSources.current.includes(s))&&
            (!b.notes.length||aiDjCanShareNotes(live.settings,AI_DJ_POLICY_VERSION,'ai-dj')&&
              notesMatch(b.notes,aiDjMemoryNotesAtCommit(b.notes)));
        });
        return true;
      }
    }catch{/* Refuse the local effect if its retained preview can no longer be verified. */}
    if(showing.current&&bound.current===b){clearRetained();setFailure(vi?'Quyền hoặc endpoint đã đổi. Hãy tạo mix mới.':'Permission or endpoint changed. Build a fresh mix.','consent_required');}
    return false;
  };
  const startAt = async (index: number) => {
    if(!await canUseRetainedPreview())return;
    const safe = finalTracks();
    const track = previewTracks[index];
    if (!track || !safe.length) {
      setError(vi ? 'Bài này không còn hợp lệ; hãy tạo lại preview.' : 'That track is no longer valid. Regenerate the preview.');
      return;
    }
    // the queue follows the reviewed order, starting from the song that was tapped
    const positionInSafe = safe.findIndex((item) => aiDjTrackIdentity(item) === aiDjTrackIdentity(track));
    if(positionInSafe<0){setError(vi?'Bài này không còn hợp lệ; hãy tạo lại preview.':'That track is no longer valid. Regenerate the preview.');return;}
    const ordered = queueStartingAt(safe, positionInSafe);
    setQueueConfirm(null);
    setPendingPlayIndex(null);
    const outcome = await playTrack(ordered[0], ordered);
    // `playTrack` reports its own failures but does not throw, so an empty try/catch here used to
    // close the sheet as if the mix had started. Only a real start closes it.
    if (outcome !== 'started') {
      setError(vi ? 'Không phát được bài này. Hàng chờ hiện tại được giữ nguyên.' : 'Could not play this track. Your current queue was preserved.');
      return;
    }
    setIsPlayerOpen(true);
    onDismiss();
  };

  /** Ask first only when there is a queue to replace. */
  const playOne = async (index: number) => {
    if (queue.length) {
      setPendingPlayIndex(index);
      setQueueConfirm('play');
      return;
    }
    await startAt(index);
  };

  const doPlay = async () => {
    if(!await canUseRetainedPreview())return;
    const safe = finalTracks();
    setQueueConfirm(null);
    setPendingPlayIndex(null);
    if (!safe.length) { setError(vi ? 'Danh sách không còn bài hợp lệ; hãy tạo lại preview.' : 'No reviewed tracks remain. Regenerate the preview.'); return; }
    const outcome = await playTrack(safe[0], safe);
    if (outcome !== 'started') {
      setError(vi ? 'Không bắt đầu phát được. Hàng chờ hiện tại được giữ nguyên.' : 'Could not start playback. Your current queue was preserved.');
      return;
    }
    setIsPlayerOpen(true);
    onDismiss();
  };

  const reviewAppend=()=>{
    if(submitting.current)return;
    appendReview.current={queue,index:queueIndex,token:queuePlaybackToken(),preview:previewTracks,current:queueWork.ticket()};
    setAllowDuplicates(false);setActionMessage('');setFailure('');setQueueConfirm('add');
  };
  const addToQueue = async () => {
    const owner=appendReview.current,b=bound.current;
    if(!owner||!b||submitting.current)return;
    const here=()=>showing.current&&bound.current===b&&appendReview.current===owner&&
      choice.current.queueConfirm==='add'&&choice.current.allowDuplicates===allowDuplicates;
    const changed=()=>{setQueueConfirm(null);setFailure(vi?'Hàng chờ hoặc bản mix đã thay đổi. Hãy xem lại trước khi thêm.':
      'The queue or mix changed. Review before adding.')};
    const uncertain=()=>{setQueueConfirm(null);setFailure(vi?'Chưa xác nhận đã lưu lượt này. Kiểm tra hàng chờ trước khi thêm lại.':
      'Could not verify this batch was saved. Check the queue before adding again.')};
    submitting.current=true;setAdding(true);
    try{
      let authority:()=>boolean=()=>false;
      if(!await canUseRetainedPreview(check=>{authority=check})||!here())return;
      const current=()=>here()&&owner.current()&&sameAiConnection(link)&&owner.preview===currentReview.current.rows&&
        currentReview.current.filter(owner.preview).length===owner.preview.length&&authority();
      if(!current()){changed();return}
      const existing=new Set(owner.queue.map(aiDjTrackIdentity));
      const append=allowDuplicates?owner.preview:owner.preview.filter(track=>!existing.has(aiDjTrackIdentity(track)));
      const skipped=owner.preview.length-append.length;
      if(!append.length){
        setQueueConfirm(null);
        setActionMessage(vi?'Không có bài mới để thêm.':'No new tracks to add.');return;
      }
      const status=await appendReviewedQueue(createSession().id,owner,append,current);
      if(!here())return;
      if(status==='not_applied'){changed();return}
      if(status==='unknown'){uncertain();return}
      setQueueConfirm(null);
      setActionMessage(vi ? `Đã thêm ${append.length} bài${skipped ? ` · bỏ qua ${skipped} bài trùng` : ''}.` : `Added ${append.length} tracks${skipped ? ` · skipped ${skipped} duplicates` : ''}.`);
    }catch{if(here())uncertain()}
    finally{submitting.current=false;setAdding(false)}
  };

  const savePlaylist = async () => {
    if(!await canUseRetainedPreview())return;
    const safe = finalTracks();
    const name = playlistName.trim();
    if (!safe.length || !name || name.length > 80) {
      setError(vi ? 'Nhập tên playlist (tối đa 80 ký tự) và giữ ít nhất một bài.' : 'Enter a playlist name (up to 80 characters) and keep at least one track.');
      return;
    }
    if(safe.length!==previewTracks.length){setError(vi?'Danh sách vừa thay đổi. Hãy xem lại trước khi lưu.':'Eligibility changed. Review the mix before saving.');return;}
    const key=JSON.stringify([requestId,name,safe.map(t=>t.id)]);
    if(savingPlaylist.current||lastPlaylist.current===key)return;
    savingPlaylist.current=true;
    try {
      if(!await saveAiDjPlaylistChecked(name,safe,`AI DJ · ${safe.length} ${vi?'bài':'tracks'}`))throw Error();
      lastPlaylist.current=key;setError('');setActionMessage(vi?'Đã lưu playlist trên thiết bị.':'Playlist saved on this device.');
    } catch {setError(vi?'Không lưu được playlist. Bạn có thể thử lại.':'Could not save the playlist. You can retry.');}
    finally {savingPlaylist.current=false;}
  };

  const reviewed = finalTracks();
  const mixSummary = aiDjMixSummary({
    // What will actually play, not what is on screen: removed tracks, blocked artists and
    // already-played tracks are filtered out later, and the header must not promise them.
    trackCount: reviewed.length,
    durationSec: previewTracks.reduce((sum, track) => sum + (!track.durationEstimated && track.durationSec > 0 ? track.durationSec : 0), 0),
    unknownDurationCount: previewTracks.filter((track) => track.durationEstimated || !track.durationSec).length,
    consideredCount: curation?.consideredCount ?? previewTracks.length,
    artistCount: countAiDjArtists(previewTracks),
    personalizationUsed: !!curation?.personalizationUsed,
  });
  // Same numbers as the header: the reviewed list, not the on-screen one.
  const duration = reviewed.reduce((sum, track) => sum + (!track.durationEstimated && track.durationSec > 0 ? track.durationSec : 0), 0);
  const durationUnknown = reviewed.filter((track) => track.durationEstimated || !track.durationSec).length;
  const targetMetNow = selectedTarget === 'auto' ? reviewed.length >= 12 : duration >= Number(selectedTarget) * 60;
  const aiAvailability = readiness && !readiness.ready
    ? aiDjBlockMessage(readiness.blockedBy ?? 'master_off', vi)
    : (vi ? 'Chưa cấu hình xong AI DJ.' : 'AI DJ is not set up yet.');
  if(!online)return null;
  return (
    <SheetModal
      visible={visible}
      onClose={onDismiss}
      title={view === 'preview' || view === 'no_results' ? (vi ? 'Mix của bạn' : 'Your mix') : view === 'review' ? (vi ? 'Kiểm tra tìm kiếm' : 'Review search') : (vi ? 'AI DJ' : 'AI DJ')}
      subtitle={view === 'compose' ? (vi ? 'Mô tả · Kiểm tra · Chọn bài' : 'Describe · Review · Choose tracks') : view === 'review' ? (vi ? 'Kiểm tra kế hoạch tìm nhạc' : 'Review your search plan') : (vi ? 'Duyệt bài trước khi phát' : 'Review tracks before playback')}
      closeLabel={vi ? 'Đóng AI DJ' : 'Close AI DJ'}
    >
      <ScrollView ref={stageScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Animated.View style={[styles.stageContent, { opacity: stageOpacity, transform: [{ translateY: stageOffset }] }]}>
        <View style={styles.progressRow} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 3, now: view === 'compose' ? 1 : view === 'review' ? 2 : 3 }}>
          {([
            [vi ? 'Mô tả' : 'Describe', 0],
            [vi ? 'Kiểm tra' : 'Review', 1],
            [vi ? 'Chọn bài' : 'Choose tracks', 2],
          ] as const).map(([label, index]) => {
            const active = (view === 'compose' ? 0 : view === 'review' ? 1 : 2) === index;
            const done = (view === 'compose' ? 0 : view === 'review' ? 1 : 2) > index;
            return <React.Fragment key={label}>
              {index > 0 ? <View style={[styles.progressConnector, done && styles.progressConnectorDone]} /> : null}
              <View style={styles.progressStep}>
                <View style={[styles.progressDot, active && styles.progressDotActive, done && styles.progressDotDone]}>
                  {done ? <Ionicons name="checkmark" size={13} color={UI.bg} /> : <Text style={[styles.progressNumber, active && styles.progressNumberActive]}>{index + 1}</Text>}
                </View>
                <Text style={[styles.progressLabel, active && styles.progressLabelActive]}>{label}</Text>
              </View>
            </React.Fragment>;
          })}
        </View>

        {loading ? <View style={styles.loadingCard} accessibilityRole="progressbar">
          <Equalizer active={visible && foreground && !reduceMotion} />
          <View style={styles.loadingCopy}>
            <Text style={styles.loadingTitle}>{progressLabel || (currentTask === 'tool' ? (vi ? 'Đang tìm bài phù hợp…' : 'Finding matching tracks…') : (vi ? 'Đang hiểu yêu cầu…' : 'Understanding your request…'))}</Text>
            <Text style={styles.helper}>{vi ? `Bạn có thể đóng bảng và quay lại khi ứng dụng còn chạy. Tối đa ${timeoutSeconds} giây; chưa thay đổi hàng chờ.` : `You can close this sheet and return while the app is running. Up to ${timeoutSeconds} seconds; queue unchanged.`}</Text>
          </View>
          <Tap onPress={() => controller.current?.abort()} style={styles.cancelButton} accessibilityRole="button"><Text style={styles.link}>{vi ? 'Huỷ' : 'Cancel'}</Text></Tap>
        </View> : null}

        {view === 'compose' ? <>
          <LinearGradient colors={[UI.gold + '1A', '#6F4C9E18', UI.fg(0.02)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
            <View style={styles.heroIcon}><Ionicons name="sparkles" size={22} color={UI.gold} /></View>
            <View style={styles.heroCopy}>
              <Text style={styles.heroEyebrow}>AI DJ</Text>
              <Text style={styles.heroTitle}>{vi ? 'Bạn muốn nghe gì?' : 'What are you in the mood for?'}</Text>
              <Text style={styles.heroBody}>{vi ? 'Mô tả bằng lời của bạn. Bạn sẽ duyệt gợi ý và bài hát trước khi phát.' : 'Describe it naturally. You’ll review the search and tracks before anything plays.'}</Text>
              <Tap onPress={onOpenChat} style={styles.heroSwitch} accessibilityRole="button">
                <Ionicons name="chatbubbles-outline" size={13} color={UI.gold} />
                <Text style={styles.heroSwitchText}>{vi ? 'Muốn hỏi trực tiếp? Nói với DJ' : 'Rather just ask? Talk to the DJ'}</Text>
                <Ionicons name="chevron-forward" size={12} color={UI.text3} />
              </Tap>
            </View>
          </LinearGradient>

          {!allGuardsReady ? <View style={styles.setupStatus}>
            <Ionicons name="information-circle-outline" size={17} color={UI.gold} />
            <Text style={styles.setupStatusText}>
              {readiness?.blockedBy
                ? aiDjBlockMessage(readiness.blockedBy, vi)
                : aiAvailability}
            </Text>
            <Tap onPress={()=>onOpenSettings(aiDjSetupDoor(readiness?.blockedBy))} accessibilityRole="button"><Text style={styles.link}>{vi ? 'Thiết lập' : 'Set up'}</Text></Tap>
          </View> : <Tap onPress={()=>onOpenSettings('connection')} style={styles.setupStatusReady} accessibilityRole="button">
            <Ionicons name="shield-checkmark-outline" size={16} color="#62C697" />
            <Text style={styles.setupStatusReadyText}>{vi ? 'AI đã sẵn sàng' : 'AI is ready'}</Text>
            <Ionicons name="chevron-forward" size={15} color="#62C697" />
          </Tap>}
          <View style={styles.privacyNote} accessibilityRole="summary">
            <Ionicons name="lock-closed-outline" size={14} color={UI.text3} />
            <Text testID="dj-composer-disclosure" style={styles.privacyText}>
              {describeMixDisclosure(vi,{taste:shareTaste,clock:shareLocalTime,
                notes:memorySharing?selectMemoryNotes(notes,AI_DJ_MEMORY_BLOCK_MAX_CHARS,vi?'vi':'en',prompt).length:0})}
            </Text>
            {(memorySharing || shareTaste || shareLocalTime) ? (
              <Tap onPress={()=>onOpenSettings('privacy')} accessibilityRole="button" style={styles.privacyLink}>
                <Text style={styles.privacyLinkText}>{vi ? 'Xem & sửa' : 'Review'}</Text>
              </Tap>
            ) : null}
          </View>

          <View style={styles.composeCard}>
            <Text style={styles.cardHeading}>{vi ? 'TẠO MIX CỦA BẠN' : 'CREATE YOUR MIX'}</Text>
            <TextInput value={prompt} onChangeText={setPrompt} placeholder={vi ? 'Ví dụ: Nhạc indie Việt dịu nhẹ cho chuyến xe đêm…' : 'Try: mellow indie for a late-night drive…'} placeholderTextColor={UI.text3} multiline textAlignVertical="top" accessibilityLabel={vi ? 'Mô tả mix, tối đa 500 ký tự' : 'Describe a mix, up to 500 characters'} style={styles.prompt} />
            <View style={styles.counterRow}>
              <Text style={[styles.helper, overLimit && styles.error]}>{overLimit ? (vi ? 'Tối đa 500 ký tự' : 'Maximum 500 characters') : (vi ? 'Viết mood, thể loại, ngôn ngữ hoặc nghệ sĩ' : 'Add a mood, genre, language, or artist')}</Text>
              <Text style={[styles.counter, overLimit && styles.error]}>{prompt.trim().length}/500</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {(vi ? ['Indie Việt', 'Acoustic thư giãn', 'Nhạc tập trung'] : ['Vietnamese indie', 'Soft acoustic', 'Focus music']).map((example) => <Tap key={example} onPress={() => setPrompt((current) => current ? `${current}, ${example}` : example)} style={styles.chip}><Text style={styles.chipText}>{example}</Text></Tap>)}
            </ScrollView>
          </View>

          <Tap onPress={() => setAdvancedOpen((open) => !open)} style={styles.advancedToggle} accessibilityRole="button" accessibilityState={{ expanded: advancedOpen }}>
            <View style={styles.advancedIcon}><Ionicons name="options-outline" size={18} color={UI.gold} /></View>
            <View style={styles.advancedCopy}>
              <Text style={styles.advancedTitle}>{vi ? 'Tuỳ chỉnh mix' : 'Mix preferences'}</Text>
              <Text style={styles.advancedSummary}>{customTarget.length ? `${customTarget} ${vi ? 'phút' : 'min'}` : target === 'auto' ? (vi ? 'Tự động · khoảng 12 bài' : 'Auto · about 12 tracks') : `${target} ${vi ? 'phút' : 'min'}`} · {sources.length} {vi ? 'nguồn' : 'sources'}</Text>
            </View>
            <Ionicons name={advancedOpen ? 'chevron-up' : 'chevron-down'} size={18} color={UI.text2} />
          </Tap>
          {advancedOpen ? <View style={styles.composeCard}>
            <Text style={styles.sectionTitle}>{vi ? 'Thời lượng' : 'Length'}</Text>
            <View style={styles.chipRowWrap}>
              {TARGETS.map((value) => {
                const selected = target === value && customTarget.length === 0;
                return <Tap key={String(value)} onPress={() => useTarget(value)} style={[styles.chip, selected && styles.chipSelected]} accessibilityRole="button" accessibilityState={{ selected }}><Text style={[styles.chipText, selected && styles.chipTextSelected]}>{value === 'auto' ? (vi ? 'Tự động' : 'Auto') : `${value} ${vi ? 'phút' : 'min'}`}</Text></Tap>;
              })}
              <TextInput value={customTarget} onChangeText={(value) => { setCustomTarget(value.replace(/[^0-9]/g, '').slice(0, 3)); setTarget('auto'); }} keyboardType="number-pad" placeholder={vi ? '15–180 phút' : '15–180 min'} placeholderTextColor={UI.text3} accessibilityLabel={vi ? 'Thời lượng tuỳ chỉnh 15–180 phút' : 'Custom length 15–180 minutes'} style={[styles.customInput, customTarget.length > 0 && !validCustom && styles.customInputError]} />
            </View>
            {customTarget.length > 0 && !validCustom ? <Text style={styles.error}>{vi ? 'Nhập từ 15 đến 180 phút' : 'Enter 15 to 180 minutes'}</Text> : null}
            <Text style={styles.sectionTitle}>{vi ? 'Nguồn tìm nhạc' : 'Music sources'}</Text>
            {/* A source that is switched on in settings but cannot run here (Zing on web) has to say
                so: feature spec §2 asks for it, and a missing chip reads as a broken switch. */}
            {prefs.enabledModules.zing && Platform.OS === 'web' ? (
              <Text style={styles.helper}>
                {vi ? 'Zing đang bật trong cài đặt nhưng không chạy trên web — bản web bỏ qua nguồn này.' : 'Zing is enabled in settings but cannot run on the web — this web build skips that source.'}
              </Text>
            ) : null}
            {availableSources.length ? <View style={styles.chipRowWrap}>{availableSources.map((source) => {
              const selected = sources.includes(source);
              return <Tap key={source} onPress={() => toggleSource(source)} style={[styles.chip, selected && styles.chipSelected]} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`${SOURCE_LABELS[source][vi ? 'vi' : 'en']}, ${selected ? vi ? 'đã chọn' : 'selected' : vi ? 'chưa chọn' : 'not selected'}`}><Text style={[styles.chipText, selected && styles.chipTextSelected]}>{SOURCE_LABELS[source][vi ? 'vi' : 'en']}</Text></Tap>;
            })}</View> : <Text style={styles.helper}>{vi ? 'Hãy bật ít nhất một nguồn trong cài đặt.' : 'Enable at least one source in settings.'}</Text>}
            <Text style={styles.sectionTitle}>{vi ? 'Cá nhân hoá' : 'Personalize'}</Text>
            <View style={styles.preferenceNote}>
              <Ionicons name="sparkles-outline" size={15} color={UI.gold} />
              <Text style={styles.helper}>{vi
                ? (localTaste?'Gu nghe giúp xếp hạng bài trên thiết bị.':'Bài được xếp hạng trên thiết bị; chưa đủ lịch sử để suy ra gu nghe.')
                : (localTaste?'Listening taste helps rank these tracks on device.':'Tracks are ranked on device; there is not enough history to infer your taste.') }</Text>
            </View>
            <ToggleRow label={vi ? 'Tránh bài đã nghe 30 ngày qua' : 'Avoid tracks played in the last 30 days'} value={avoidRecent} onChange={setAvoidRecent} />
            <Text style={styles.sectionTitle}>{vi ? 'Nội dung explicit' : 'Explicit content'}</Text>
            <View style={styles.modeGroup}>{([
              ['default', vi ? 'Mặc định' : 'Default'],
              ['exclude_known_explicit', vi ? 'Loại bài được đánh dấu explicit' : 'Exclude known explicit'],
              ['metadata_confirmed_clean', vi ? 'Chỉ bài có metadata xác nhận sạch' : 'Only metadata-confirmed clean'],
            ] as const).map(([value, label]) => <Tap key={value} onPress={() => setExplicitMode(value)} style={[styles.modeRow, explicitMode === value && styles.modeSelected]} accessibilityRole="radio" accessibilityState={{ selected: explicitMode === value }}><Ionicons name={explicitMode === value ? 'radio-button-on' : 'radio-button-off'} size={18} color={explicitMode === value ? UI.gold : UI.text3} /><Text style={styles.modeText}>{label}</Text></Tap>)}</View>
            <Text style={styles.sectionTitle}>{vi ? 'Không bao gồm nghệ sĩ/bài hát' : 'Exclude artists or songs'}</Text>
            <TextInput value={mustAvoid} onChangeText={setMustAvoid} placeholder={vi ? 'Mỗi dòng một nghệ sĩ hoặc bài hát' : 'One artist or track per line'} placeholderTextColor={UI.text3} multiline style={[styles.prompt, styles.avoidInput]} accessibilityLabel={vi ? 'Nghệ sĩ hoặc bài hát cần loại trừ' : 'Artists or tracks to exclude'} />
          </View> : null}

          <FailureLine message={error} fixCode={settingsFixCode} vi={vi} onOpenSettings={onOpenSettings} />
          <ActionButton fullWidth disabled={loading || !allGuardsReady || !prompt.trim() || overLimit || !sources.length || (customTarget.length > 0 && !validCustom)} label={vi ? 'Tạo mix' : 'Build my mix'} onPress={() => void interpret()} primary />
          <Tap onPress={onUseStandardMix} style={styles.secondaryLink} accessibilityRole="button"><Text style={styles.link}>{vi ? 'Hoặc dùng Mix It nhanh' : 'Or use quick Mix It'}</Text></Tap>
        </> : null}

        {view === 'review' && intent ? <>
          <View style={styles.reviewTop}>
            <View style={styles.reviewIcon}><Ionicons name="sparkles" size={18} color={UI.gold} /></View>
            <View style={styles.reviewHeaderCopy}>
              <Text style={styles.heroEyebrow}>{vi ? 'BƯỚC 2 · KIỂM TRA' : 'STEP 2 · REVIEW'}</Text>
              <Text style={styles.reviewHeading}>{vi ? 'AI đề xuất tìm' : 'Here’s the search plan'}</Text>
            </View>
            <Tap onPress={() => setView('compose')} accessibilityRole="button" accessibilityLabel={vi ? 'Sửa yêu cầu' : 'Edit request'} style={styles.editRequestButton}><Ionicons name="create-outline" size={17} color={UI.text2} /><Text style={styles.editRequestText}>{vi ? 'Sửa' : 'Edit'}</Text></Tap>
          </View>
          {!intentIsCurrent ? <View style={styles.warningBox}><Text style={styles.warningText}>{vi ? 'Tuỳ chọn đã thay đổi. Hãy phân tích lại trước khi tìm.' : 'Your request changed. Rebuild the search plan before searching.'}</Text><ActionButton label={vi ? 'Phân tích lại' : 'Rebuild plan'} onPress={() => setView('compose')} /></View> : null}
          <View style={styles.intentReviewCard}>
            <Text style={styles.reviewSummary}>{intent.summary}</Text>
            {intent.needsClarification ? <View style={styles.warningBox}><Text style={styles.warningTitle}>{vi ? 'Cần thêm thông tin' : 'A little more detail is needed'}</Text><Text style={styles.body}>{intent.clarificationQuestion || (vi ? 'Hãy mô tả rõ hơn thể loại hoặc nghệ sĩ bạn muốn.' : 'Try adding a genre or artist to your request.')}</Text><Text style={styles.helper}>{vi ? 'Chưa có bài nào được tìm.' : 'No tracks have been searched yet.'}</Text></View> : null}
            {intent.uncertainties.length ? <Text style={styles.helper}>{vi ? `Lưu ý: ${intent.uncertainties.join(' · ')}` : `Note: ${intent.uncertainties.join(' · ')}`}</Text> : null}
            <Text style={styles.sectionTitle}>{vi ? 'Cụm từ tìm kiếm' : 'Search terms'}</Text>
            {terms.map((term, index) => <TextInput key={`term${index}`} value={term} onChangeText={(value) => setTerms((current) => current.map((item, i) => i === index ? value : item))} placeholder={vi ? 'Cụm từ tìm kiếm' : 'Search term'} placeholderTextColor={UI.text3} style={styles.termField} accessibilityLabel={`${vi ? 'Cụm từ tìm kiếm' : 'Search term'} ${index + 1}`} />)}
            <Text style={styles.helper}>{vi ? `Nguồn: ${sources.map((source) => SOURCE_LABELS[source].vi).join(', ') || 'chưa chọn'}` : `Sources: ${sources.map((source) => SOURCE_LABELS[source].en).join(', ') || 'none selected'}`}</Text>
            {intent.proposedExclusions.length ? <>
              <Text style={styles.sectionTitle}>{vi ? 'Gợi ý loại trừ (tuỳ chọn)' : 'Suggested exclusions (optional)'}</Text>
              {intent.proposedExclusions.map((suggestion) => {
                const checked = confirmedSuggestions.includes(suggestion);
                return <Tap key={suggestion} onPress={() => setConfirmedSuggestions((current) => checked ? current.filter((item) => item !== suggestion) : [...current, suggestion])} style={styles.suggestionRow} accessibilityRole="checkbox" accessibilityState={{ checked }}><Ionicons name={checked ? 'checkbox' : 'square-outline'} size={19} color={checked ? UI.gold : UI.text3} /><Text style={styles.modeText}>{suggestion}</Text></Tap>;
              })}
            </> : null}
            {confirmedExclusions.length ? <Text style={styles.helper}>{vi ? `${confirmedExclusions.length} mục loại trừ đang áp dụng.` : `${confirmedExclusions.length} exclusions will be applied.`}</Text> : null}
          </View>
          {actionMessage ? <Text style={styles.success}>{actionMessage}</Text> : null}
          <FailureLine message={error} fixCode={settingsFixCode} vi={vi} onOpenSettings={onOpenSettings} />
          <ActionButton fullWidth disabled={loading || !intentIsCurrent || intent.needsClarification || !sources.length || terms.length < 1 || terms.some((term) => !term.trim() || term.length > 120)} label={vi ? 'Tìm bài phù hợp' : 'Find tracks'} onPress={() => void search()} primary />
          <Text style={styles.helperCenter}>{vi ? 'Chưa phát hoặc thay đổi hàng chờ. Bạn sẽ duyệt bài trước.' : 'This won’t play or change your queue. You’ll review tracks first.'}</Text>
        </> : null}

        {(view === 'preview' || view === 'no_results') ? (
          <>
            <View style={styles.previewSummary}>
              <Text style={styles.previewTitle}>{view === 'no_results' ? (vi ? 'Chưa tìm được bài phù hợp' : 'No matching tracks') : `${reviewed.length} ${vi ? 'bài' : 'tracks'} · ${vi ? 'khoảng' : 'about'} ${mixSummary.minutes} ${vi ? 'phút' : 'min'}${durationUnknown ? ' ≈' : ''}`}</Text>
              {view !== 'no_results' ? <View style={styles.statRow}>
                <View style={styles.statPill}><Ionicons name="people-outline" size={12} color={UI.text2} /><Text style={styles.statText}>{mixSummary.artistsLine}</Text></View>
                <View style={styles.statPill}><Ionicons name="funnel-outline" size={12} color={UI.text2} /><Text style={styles.statText}>{mixSummary.filteredLine}</Text></View>
                {curation?.personalizationUsed ? <View style={[styles.statPill, styles.statPillGold]}><Ionicons name="sparkles" size={12} color={UI.gold} /><Text style={[styles.statText, { color: UI.gold }]}>{vi ? 'Theo gu của bạn' : 'Your taste'}</Text></View> : null}
              </View> : null}
              {view !== 'no_results' ? (
                <Text style={styles.helper}>{vi ? 'Đã tìm thấy trong catalogue, chưa kiểm tra khả năng phát. Kết quả và provenance chỉ ở trên thiết bị.' : 'Found in catalogues, not playback-verified. Results and source provenance stay on this device.'}</Text>
              ) : (
                <Text style={styles.helper}>{vi ? 'Thử lại với cụm từ khác, hoặc bật thêm nguồn tìm nhạc.' : 'Try different terms, or enable another music source.'}</Text>
              )}
              {!targetMetNow ? <Text style={styles.helper}>{vi ? 'Chưa đạt thời lượng/số bài mục tiêu; không tự nới bộ lọc.' : 'Target length/count not met; filters were not relaxed.'}</Text> : null}
              {curation?.unknownDurationCount ? <Text style={styles.helper}>{vi ? `${curation.unknownDurationCount} bài có thời lượng ước lượng/không rõ.` : `${curation.unknownDurationCount} tracks have estimated/unknown duration.`}</Text> : null}
            </View>
            {catalogResult?.sources.map((source) => <Text key={source.sourceId} style={source.status === 'failed' || source.status === 'timed_out' || source.status === 'partial' ? styles.warningText : styles.helper}>{SOURCE_LABELS[source.sourceId][vi ? 'vi' : 'en']}: {source.status === 'success' ? (vi ? 'có kết quả' : 'results') : source.status === 'empty' ? (vi ? 'không có kết quả' : 'no results') : source.status === 'partial' ? (vi ? 'kết quả một phần' : 'partial') : source.status === 'timed_out' ? (vi ? 'hết thời gian' : 'timed out') : source.status === 'cancelled' ? (vi ? 'đã huỷ' : 'cancelled') : (vi ? 'lỗi nguồn' : 'source error')} · {source.resultCount}</Text>)}
            {view==='preview'&&previewTracks.length>0&&!abOpen?<ActionButton label={vi?'So sánh hai bản mix A/B':'Compare two mixes A/B'} onPress={()=>{++comparisonOwner.current;setQueueConfirm(null);setPendingPlayIndex(null);setActionMessage('');setAbOpen(true);}}/>:null}
            {abOpen?<AiDjMixComparison vi={vi} a={previewTracks} eligible={filterReviewed(reserveTracks)}
              valid={reviewed.length===previewTracks.length} removed={removedFromMix.current} cancel={closeComparison} apply={useComparison}/>:<>
            {previewTracks.map((track, index) => {
              const candidate = candidatePool.find((item) => item.track.id === track.id);
              const provenance = candidate?.matches.map((match) => SOURCE_LABELS[match.sourceId][vi ? 'vi' : 'en']).filter((name, idx, all) => all.indexOf(name) === idx).join(', ');
              const runtime = track.durationSec > 0 ? `${track.durationEstimated ? '≈ ' : ''}${Math.floor(track.durationSec / 60)}:${String(track.durationSec % 60).padStart(2, '0')}` : (vi ? 'Chưa rõ thời lượng' : 'Duration unknown');
              const reason = aiDjReasonFor({
                track,
                matches: candidate?.matches || [],
                wantedArtists: wantedArtistNames,
                liked: likedIdentities.has(aiDjTrackIdentity(track)),
                heardBefore: recentIdentities.has(aiDjTrackIdentity(track)),
              });
              return <View key={`${track.id}:${index}`} style={styles.trackRow} accessibilityLabel={`${track.title}, ${track.artist}`}>
                {track.artworkUrl ? <Image source={{ uri: track.artworkUrl }} style={styles.trackArtwork} resizeMode="cover" accessibilityIgnoresInvertColors /> : <View style={styles.trackArtworkFallback}><Ionicons name="musical-note" size={18} color={UI.text3} /></View>}
                <View style={styles.trackCopy}>
                  <Text numberOfLines={1} style={styles.trackTitle}>{track.title}</Text>
                  <Text numberOfLines={1} style={styles.trackArtist}>{track.artist}</Text>
                  <Text numberOfLines={1} style={styles.reasonLine}>{reasonLabel(reason, vi)}</Text>
                  <Text numberOfLines={1} style={styles.helper}>{provenance || SOURCE_LABELS[track.source as AiDjCatalogSource]?.[vi ? 'vi' : 'en'] || track.source} · {runtime}</Text>
                </View>
                <Tap onPress={() => void playOne(index)} accessibilityRole="button" accessibilityLabel={`${vi ? 'Phát bài này trước' : 'Play this first'}: ${track.title}`} style={styles.playOneButton}><Ionicons name="play" size={16} color={UI.bg} /></Tap>
                <Tap onPress={() => replaceTrack(index)} accessibilityRole="button" accessibilityLabel={`${vi ? 'Thay bài' : 'Replace track'}: ${track.title}`} style={styles.removeButton}><Ionicons name="swap-horizontal" size={17} color={UI.gold} /></Tap>
                <Tap onPress={() => removeTrack(index)} accessibilityRole="button" accessibilityLabel={`${vi ? 'Bỏ khỏi preview' : 'Remove from preview'}: ${track.title}`} style={styles.removeButton}><Ionicons name="close" size={17} color={UI.text2} /></Tap>
              </View>;
            })}
            {view === 'no_results' ? <View style={styles.buttonRow}><ActionButton label={vi ? 'Sửa intent' : 'Edit intent'} onPress={() => setView('review')} /><ActionButton label={vi ? 'Dùng Mix It 1 chạm' : 'Use one-tap Mix It'} onPress={onUseStandardMix} primary /></View> : null}
            {view === 'preview' ? <Tap onPress={() => setView('review')} style={styles.secondaryLink} accessibilityRole="button"><Text style={styles.link}>{vi ? 'Sửa cụm từ và nguồn tìm' : 'Edit search terms and sources'}</Text></Tap> : null}
            {view === 'preview' && previewTracks.length ? <>
              <Text style={styles.sectionTitle}>{vi ? 'Lưu tên playlist' : 'Playlist name'}</Text>
              <TextInput value={playlistName} onChangeText={setPlaylistName} maxLength={80} style={styles.termField} accessibilityLabel={vi ? 'Tên playlist đã chọn' : 'Playlist name'} />
              <View style={styles.buttonRow}>
                <ActionButton label={vi ? 'Thử danh sách khác' : 'Try another mix'} onPress={tryAnother} />
                <ActionButton label={vi ? 'Lưu playlist' : 'Save playlist'} onPress={savePlaylist} />
              </View>
              <View style={styles.buttonRow}>
                <ActionButton label={vi ? 'Thêm vào hàng chờ' : 'Add to queue'} onPress={reviewAppend} disabled={adding} />
                <ActionButton label={vi ? 'Phát mix' : 'Play mix'} onPress={() => queue.length ? setQueueConfirm('play') : void doPlay()} primary />
              </View>
            </> : null}
            {queueConfirm ? <View style={styles.confirmBox}>
              {queueConfirm === 'play' ? <>
                <Text style={styles.warningTitle}>{pendingPlayIndex === null
                  ? (vi ? 'Mix này sẽ thay hàng chờ hiện tại. Tiếp tục?' : 'This mix will replace the current queue. Continue?')
                  : (vi ? 'Phát bài này trước và thay hàng chờ hiện tại. Tiếp tục?' : 'Play this track first and replace the current queue. Continue?')}</Text>
                {pendingPlayIndex !== null && previewTracks[pendingPlayIndex] ? <Text style={styles.helper}>{previewTracks[pendingPlayIndex].title} · {previewTracks[pendingPlayIndex].artist}{'\n'}{vi ? `Sau đó là ${Math.max(0, previewTracks.length - 1)} bài còn lại trong mix.` : `Then the other ${Math.max(0, previewTracks.length - 1)} tracks of the mix.`}</Text> : null}
                <View style={styles.buttonRow}><ActionButton label={vi ? 'Huỷ' : 'Cancel'} onPress={() => { setQueueConfirm(null); setPendingPlayIndex(null); }} /><ActionButton label={vi ? 'Thay hàng chờ' : 'Replace queue'} onPress={() => pendingPlayIndex === null ? void doPlay() : void startAt(pendingPlayIndex)} primary /></View>
              </> : <>
                <Text style={styles.warningTitle}>{vi ? 'Thêm các bài đã xem vào hàng chờ?' : 'Add these reviewed tracks to the queue?'}</Text>
                <ToggleRow label={vi ? 'Cho phép bài trùng với hàng chờ' : 'Allow duplicates already in the queue'} value={allowDuplicates} onChange={setAllowDuplicates} />
                <View style={styles.buttonRow}><ActionButton label={vi ? 'Huỷ' : 'Cancel'} onPress={() => setQueueConfirm(null)} /><ActionButton label={vi ? 'Thêm bài' : 'Add tracks'} onPress={addToQueue} disabled={adding} primary /></View>
              </>}
            </View> : null}
            </>}
            {actionMessage ? <Text style={styles.success}>{actionMessage}</Text> : null}
            <FailureLine message={error} fixCode={settingsFixCode} vi={vi} onOpenSettings={onOpenSettings} />
          </>
        ) : null}
        </Animated.View>
      </ScrollView>
    </SheetModal>
  );
};

const equalizerLevels = [
  [.35,.57,.96,.72,.3,.5,.83,.68,.35], [.72,.32,.42,.77,.94,.62,.31,.48,.72],
  [.48,.83,.54,.28,.46,.83,.92,.59,.48], [.88,.94,.59,.31,.65,.96,.61,.42,.88],
];
const Equalizer = React.memo(function Equalizer({active}:{active:boolean}) {
  const bars = useBarWave(active, 1620, equalizerLevels);
  return (
    <View style={styles.equalizer} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {bars.map((scaleY, index) => <Animated.View key={index} style={[styles.equalizerBar, { transform: [{ scaleY }] }]} />)}
    </View>
  );
});

const ToggleRow: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void }> = ({ label, value, onChange }) => (
  <View style={styles.toggleRow}><Text style={styles.toggleLabel}>{label}</Text><Switch value={value} onValueChange={onChange} trackColor={{ false: UI.fg(0.16), true: UI.gold }} thumbColor={value ? UI.text : UI.text2} accessibilityLabel={label} /></View>
);

const ActionButton: React.FC<{ disabled?: boolean; label: string; onPress: () => void; primary?: boolean; fullWidth?: boolean }> = ({ disabled, label, onPress, primary, fullWidth }) => (
  <Tap onPress={onPress} disabled={disabled} style={[styles.actionButton, fullWidth && styles.fullWidthButton, primary && styles.primaryButton, disabled && { opacity: 0.45 }]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}><Text style={[styles.actionText, primary && { color: UI.bg }]}>{label}</Text></Tap>
);

/**
 * The error line plus, when it applies, the one button that fixes it.
 *
 * `settingsFixCode` is only ever set by a failure a settings change addresses (a key, a model, a
 * consent switch), so this button never appears next to a rate limit or a dropped network.
 */
const FailureLine: React.FC<{ message: string; fixCode: AiErrorCode | null; vi: boolean; onOpenSettings: (door?:AiSettingsDoor) => void }> = ({ message, fixCode, vi, onOpenSettings }) => {
  if (!message) return null;
  return (
    <View style={styles.failureRow}>
      <Text style={styles.error}>{message}</Text>
      {fixCode ? (
        <Tap onPress={()=>onOpenSettings(fixCode==='consent_required'||fixCode==='disabled'?'privacy':'connection')} style={styles.failureFix} accessibilityRole="button" accessibilityLabel={vi ? 'Mở AI & Quyền riêng tư' : 'Open AI & Privacy'}>
          <Ionicons name="settings-outline" size={13} color={UI.gold} />
          <Text style={styles.link}>{vi ? 'Mở cài đặt' : 'Open settings'}</Text>
        </Tap>
      ) : null}
    </View>
  );
};

const styles = themedSheet(() => ({
  content: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 42, gap: 12 },
  failureRow: { gap: 6 },
  failureFix: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  stageContent: { gap: 11 },
  intentReviewCard: { padding: 14, gap: 10, borderRadius: 18, borderWidth: 1, borderColor: UI.gold + '45', backgroundColor: UI.gold + '08' },
  reviewIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '18' },
  reviewHeaderCopy: { flex: 1, gap: 3 },
  reviewTop: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 3, paddingVertical: 4 },
  reviewHeading: { color: UI.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.2 },
  reviewSummary: { color: UI.text, fontSize: 16, lineHeight: 23, fontWeight: '700' },
  editRequestButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, borderRadius: 12, backgroundColor: UI.fg(0.06) },
  editRequestText: { color: UI.text2, fontSize: 11, fontWeight: '700' },
  helperCenter: { color: UI.text3, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  privacyNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 4, paddingVertical: 2 },
  preferenceNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: UI.gold + '24', backgroundColor: UI.gold + '08' },
  privacyText: { color: UI.text3, flex: 1, fontSize: 10.5, lineHeight: 15 },
  privacyLink: { paddingHorizontal: 4, paddingVertical: 2 },
  privacyLinkText: { color: UI.gold, fontSize: 10.5, fontWeight: '600' },
  advancedToggle: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.025) },
  advancedIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '12' },
  advancedCopy: { flex: 1, gap: 3 },
  advancedTitle: { color: UI.text, fontSize: 13, fontWeight: '700' },
  advancedSummary: { color: UI.text3, fontSize: 10.5 },
  secondaryLink: { alignSelf: 'center', paddingVertical: 2 },
  progressRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 8, paddingBottom: 4 },
  progressStep: { minWidth: 72, alignItems: 'center', gap: 5 },
  progressDot: { width: 27, height: 27, borderRadius: 14, borderWidth: 1, borderColor: UI.fg(0.16), backgroundColor: UI.fg(0.045), alignItems: 'center', justifyContent: 'center' },
  progressDotActive: { backgroundColor: UI.gold, borderColor: UI.gold, shadowColor: UI.gold, shadowOpacity: 0.24, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  progressDotDone: { backgroundColor: '#62C697', borderColor: '#62C697' },
  progressNumber: { color: UI.text3, fontSize: 9, fontWeight: '800', fontVariant: ['tabular-nums'] },
  progressNumberActive: { color: UI.bg },
  progressLabel: { color: UI.text3, fontSize: 10, fontWeight: '600' },
  progressLabelActive: { color: UI.text, fontWeight: '800' },
  progressConnector: { flex: 1, height: 2, borderRadius: 2, backgroundColor: UI.fg(0.1), marginTop: 12 },
  progressConnectorDone: { backgroundColor: '#62C69788' },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 122, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: UI.gold + '55', overflow: 'hidden' },
  heroIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: UI.gold + '20', borderWidth: 1, borderColor: UI.gold + '38', alignItems: 'center', justifyContent: 'center' },
  equalizer: { height: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  equalizerLarge: { height: 46, gap: 5 },
  equalizerBar: { width: 3, height: 17, borderRadius: 2, backgroundColor: UI.gold },
  equalizerBarLarge: { width: 5, height: 40, borderRadius: 3 },
  heroCopy: { flex: 1, gap: 4 },
  heroEyebrow: { color: UI.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  heroTitle: { color: UI.text, fontSize: 23, fontWeight: '900', letterSpacing: -0.4 },
  heroBody: { color: UI.text2, fontSize: 11.5, lineHeight: 16 },
  heroSwitch: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10,
    paddingVertical: 8, paddingHorizontal: 10, borderRadius: 11,
    borderWidth: 1, borderColor: UI.gold + '44', backgroundColor: UI.gold + '10',
  },
  heroSwitchText: { flex: 1, color: UI.text2, fontSize: 11.5 },
  setupStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 13, backgroundColor: UI.fg(0.04), borderWidth: 1, borderColor: UI.fg(0.08) },
  setupStatusText: { color: UI.text2, flex: 1, fontSize: 11.5, lineHeight: 16 },
  setupStatusReady: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 13, backgroundColor: '#62C6970D', borderWidth: 1, borderColor: '#62C69733' },
  setupStatusReadyText: { color: '#8BD7B4', flex: 1, fontSize: 11.5, fontWeight: '600' },
  composeCard: { padding: 14, borderRadius: 17, borderWidth: 1, borderColor: UI.fg(0.09), backgroundColor: UI.fg(0.025), gap: 8 },
  cardHeading: { color: UI.gold, fontSize: 11, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' },
  body: { color: UI.text2, fontSize: 12.5, lineHeight: 18 },
  sectionTitle: { color: UI.text, fontSize: 14, fontWeight: '700', marginTop: 14 },
  prompt: { minHeight: 96, maxHeight: 170, padding: 13, borderRadius: 14, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.045), color: UI.text, fontSize: 14, lineHeight: 20 },
  avoidInput: { minHeight: 58 },
  counterRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  helper: { color: UI.text3, fontSize: 11.5, lineHeight: 16, flex: 1 },
  counter: { color: UI.text3, fontSize: 11.5, fontVariant: ['tabular-nums'] },
  error: { color: '#E68181', fontSize: 12, lineHeight: 17 },
  warningText: { color: '#E9B861', fontSize: 11.5, lineHeight: 17 },
  success: { color: '#62C697', fontSize: 12, lineHeight: 17 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3 },
  chipRowWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { minHeight: 34, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: UI.fg(0.12), backgroundColor: UI.fg(0.04), justifyContent: 'center' },
  chipSelected: { borderColor: UI.gold + '99', backgroundColor: UI.gold + '18' },
  chipText: { color: UI.text2, fontSize: 12, fontWeight: '600' },
  chipTextSelected: { color: UI.gold },
  customInput: { minWidth: 100, maxWidth: 140, minHeight: 34, borderRadius: 17, borderWidth: 1, borderColor: UI.fg(0.12), paddingHorizontal: 11, color: UI.text, fontSize: 12 },
  customInputError: { borderColor: '#E68181' },
  toggleRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: UI.fg(0.07) },
  toggleLabel: { flex: 1, color: UI.text2, fontSize: 12.5 },
  modeGroup: { gap: 4 },
  modeRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderRadius: 11 },
  modeSelected: { backgroundColor: UI.gold + '0D' },
  modeText: { flex: 1, color: UI.text2, fontSize: 12.5 },
  link: { color: UI.gold, fontSize: 12, fontWeight: '700', paddingVertical: 4 },
  warningBox: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#E9B86155', backgroundColor: '#E9B8610D', gap: 6 },
  warningTitle: { color: UI.gold, fontSize: 13, fontWeight: '800' },
  termField: { minHeight: 42, borderRadius: 12, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.04), color: UI.text, paddingHorizontal: 12, fontSize: 13 },
  suggestionRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: UI.fg(0.06) },
  buttonRow: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 5 },
  actionButton: { minHeight: 46, paddingHorizontal: 15, borderRadius: 14, borderWidth: 1, borderColor: UI.fg(0.14), justifyContent: 'center', alignItems: 'center', backgroundColor: UI.fg(0.035) },
  fullWidthButton: { alignSelf: 'stretch' },
  primaryButton: { backgroundColor: UI.gold, borderColor: UI.gold },
  actionText: { color: UI.text, fontSize: 12, fontWeight: '800' },
  loadingCard: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 17, borderWidth: 1, borderColor: UI.gold + '44', backgroundColor: UI.gold + '09' },
  loadingCopy: { flex: 1, gap: 3 },
  loadingTitle: { color: UI.text, fontSize: 12, fontWeight: '800' },
  cancelButton: { paddingHorizontal: 4, paddingVertical: 8 },
  previewSummary: { padding: 15, gap: 7, borderRadius: 18, borderWidth: 1, borderColor: UI.gold + '30', backgroundColor: UI.gold + '08' },
  previewTitle: { color: UI.text, fontSize: 19, fontWeight: '900', letterSpacing: -0.2 },
  trackRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderColor: UI.fg(0.08), borderRadius: 15, paddingHorizontal: 9, paddingVertical: 9, backgroundColor: UI.fg(0.025) },
  trackArtwork: { width: 50, height: 50, borderRadius: 11, backgroundColor: UI.fg(0.07) },
  trackArtworkFallback: { width: 50, height: 50, borderRadius: 11, backgroundColor: UI.fg(0.07), alignItems: 'center', justifyContent: 'center' },
  trackCopy: { flex: 1, gap: 2 },
  trackTitle: { color: UI.text, fontSize: 13, fontWeight: '700' },
  trackArtist: { color: UI.text2, fontSize: 12 },
  removeButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: UI.fg(0.05) },
  playOneButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: UI.gold },
  reasonLine: { color: UI.gold, fontSize: 10.5, fontWeight: '700' },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 2 },
  statPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 11, backgroundColor: UI.fg(0.06) },
  statPillGold: { backgroundColor: UI.gold + '1A' },
  statText: { color: UI.text2, fontSize: 10.5, fontWeight: '700' },
  confirmBox: { marginTop: 10, padding: 12, borderWidth: 1, borderColor: UI.gold + '55', borderRadius: 14, gap: 8, backgroundColor: UI.gold + '0A' },
}));
