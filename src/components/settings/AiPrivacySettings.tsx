import {DjGenerationControls} from './DjGenerationControls';
import {generationDraft,generationFor,parseGenerationDraft,updateGeneration,type GenerationDraft} from '../../services/ai/providers/generationProfiles';
import {isAiModelId} from '../../services/ai/contracts/validation';
import {aiAvailableNow,aiOnlineEpoch,onAiOffline,sameAiConnection} from '../../services/net/aiAvailability';
import {changeListeningSettings, useListeningSettings} from '../../hooks/useListeningSettings';
import {djListenerProfile} from '../../services/ai-dj/listenerProfile';
import { AiDjConversationMode } from '../screens/AiDjConversationMode';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState, useRef } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { AI_DJ_DEFAULT_SYSTEM_PROMPT } from '../../services/ai-dj/intent';
import {
  AI_DJ_DEFAULT_TIMEOUT_SECONDS,
  AI_DJ_MAX_TIMEOUT_SECONDS,
  AI_DJ_MIN_TIMEOUT_SECONDS,
  AI_DJ_TIMEOUT_CHOICES,
  loadAiDjPreferences,
  saveAiDjPreferences, effectiveChatTimeoutSeconds,
} from '../../services/ai-dj/preferences';
import {
  AI_DJ_POLICY_VERSION,
  aiSettingsRepository,
  clearAllAiData,
  discoverAiDjModels,
  grantAiDjPromptConsent,
  loadAiPlatformSettings,
  revokeAiDjPromptConsent,
  saveAiDjProviderConfig,
  setAiDjEnabled,
  setAiDjMemorySharing,
  setAiMasterEnabled,
} from '../../services/ai/appRuntime';
import { AI_DATA_PART_LABELS, type AiDataPartId } from '../../services/ai/dataParts';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import { aiApiKeyStore } from '../../services/ai/providers/secureApiKeyStore';
import { isSafeCustomHeaderName, type CustomProviderSecretHeader } from '../../services/ai/providers/apiKeyStoreCore';
import {
  AI_CONTEXT_SIZE_PRESETS,
  CONTEXT_WINDOW_MIN, CONTEXT_WINDOW_MAX, parseAiInteger, parseContextFields,
  DEFAULT_CONTEXT_BUDGET,
  contextSizeOf,
  type AiContextSize, type AiContextBudget,
} from '../../services/ai-dj/contextPlan';
import { useAiDjEntries, withAiDjEntry } from '../../services/ai-dj/entryVisibility';
import { aiDjStorageVersion } from '../../services/ai-dj/erasure';
import { aiDjLocalMemoryMode, type AiDjLocalMemoryMode } from '../../services/ai/settings/settingsRepository';
import { aiDjCanShareNotes, aiDjFamilyConsent, aiDjConversationRequirements, checkAiDjReadiness, aiDjBlockMessage } from '../../services/ai-dj/readiness';
import { createMemoryNote, AI_DJ_MEMORY_MAX_NOTE_LENGTH, describeAiDjMemoryDate, type AiDjMemoryNote } from '../../services/ai-dj/memoryNotes';
import { loadAiDjMemoryNotes, mutateAiDjMemoryNote, AiDjMemoryConflict } from '../../services/ai-dj/memoryStore';
import { clearAiDjSessions, loadAiDjSessions } from '../../services/ai-dj/sessionStore';
import { sessionAgeDays } from '../../services/ai-dj/sessions';
import {
  normalizeCustomProviderConfig,
  validateCustomEndpoint,
  type CustomProviderApiFormat,
  type CustomProviderConfig,
  type CustomProviderModel,
} from '../../services/ai/providers/customOpenAiCompatible';
import {currentDjWebMode,disableDjWeb,enableDjWeb,subscribeDjWebRequest,validDjWebKey} from '../../services/ai-dj/djWebSession';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import {setDjAppearance,useDjAppearance} from '../screens/useDjAppearance';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { SheetModal } from '../ui/SheetModal';
import { MusicSchedulePanel } from '../screens/MusicSchedulePanel';
import { MusicScheduleHistory } from '../screens/MusicScheduleHistory';

import type {AiSettingsDoor} from '../../services/ai-dj/readiness';
const doorSearchKey = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');

type ModelMode = 'manual' | 'auto';
type HeaderDraft = { id: string; name: string; value: string };

const makeHeaderDraft = (): HeaderDraft => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, name: '', value: '' });
const makeHeaderDraftFromStored = (name: string): HeaderDraft => ({ ...makeHeaderDraft(), name });

function resolveHeaderDrafts(
  drafts: readonly HeaderDraft[],
  stored: readonly CustomProviderSecretHeader[]
): { value?: CustomProviderSecretHeader[]; error?: 'invalid_custom_headers' | 'missing_header_value' } {
  const names = new Set<string>();
  const result: CustomProviderSecretHeader[] = [];
  let size = 0;
  if (drafts.length > 10) return { error: 'invalid_custom_headers' };
  for (const draft of drafts) {
    const name = draft.name.trim();
    const value = draft.value.trim();
    if (!name && !value) continue;
    if (!name || !isSafeCustomHeaderName(name) || names.has(name.toLowerCase())) return { error: 'invalid_custom_headers' };
    names.add(name.toLowerCase());
    const old = stored.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    const effectiveValue = value || old?.value;
    if (!effectiveValue) return { error: 'missing_header_value' };
    if (effectiveValue.length > 2_048 || /[\u0000-\u001f\u007f]/.test(effectiveValue)) return { error: 'invalid_custom_headers' };
    size += name.length + effectiveValue.length;
    if (size > 5_000) return { error: 'invalid_custom_headers' };
    result.push({ name, value: effectiveValue });
  }
  return { value: result };
}

const messageFor = (code: string | undefined, vi: boolean, providerStatus?: number) => {
  const status = Number.isInteger(providerStatus) && providerStatus! >= 100 && providerStatus! <= 599 ? ` (HTTP ${providerStatus})` : '';
  // The two states of this card that used to be a dead disabled button.
  if (code === 'stale_config') return vi ? 'Cấu hình đã thay đổi. Mở lại Cài đặt AI để kiểm tra trước khi lưu.' : 'Configuration changed. Reopen AI settings to review it before saving.';
  if (code === 'generation_invalid') return vi ? 'Kiểm tra giá trị trong Thông số nâng cao.' : 'Check the values in Advanced parameters.';
  if (code === 'endpoint_missing') return vi ? 'Chưa nhập API base URL. Đây là địa chỉ gốc của endpoint OpenAI-compatible, không kèm /models.' : 'No API base URL yet. That is the root address of the OpenAI-compatible endpoint, without /models.';
  if (code === 'invalid_endpoint') return vi ? 'URL chưa hợp lệ. Dùng https:// (hoặc http:// nếu bạn đã cho phép kết nối không mã hoá).' : 'That URL is not valid yet. Use https:// (or http:// if you allowed unencrypted connections).';
  if (code === 'unauthorized') return vi ? 'Endpoint từ chối API key hoặc quyền truy cập.' : 'The endpoint rejected the API key or access.';
  if (code === 'offline') return vi ? 'Không kết nối được endpoint. Kiểm tra mạng và URL.' : 'Could not reach the endpoint. Check the network and URL.';
  if (code === 'timeout') return vi ? 'Endpoint không phản hồi trong thời hạn. Kiểm tra mạng, proxy và log endpoint.' : 'The endpoint did not respond before the deadline. Check the network, proxy, and endpoint logs.';
  if (code === 'provider_request_rejected') return providerStatus === 404
    ? (vi ? 'Không tìm thấy route /models. API base URL phải là gốc OpenAI-compatible, không thêm /models.' : 'The /models route was not found. Set the OpenAI-compatible API base URL, without appending /models.')
    : (vi ? `Endpoint từ chối request${status}. Kiểm tra URL, quyền tải model và custom headers.` : `The endpoint rejected the request${status}. Check the URL, model-list permission, and custom headers.`);
  if (code === 'invalid_response') return vi ? 'Endpoint trả dữ liệu không phải JSON hợp lệ hoặc sai định dạng OpenAI-compatible. Kiểm tra route /models và định dạng JSON.' : 'The endpoint returned invalid JSON or a non-OpenAI-compatible model-list shape. Check the /models route and JSON format.';
  if (code === 'invalid_output') return vi ? 'Model trả output không đúng schema AI DJ. Chọn model hỗ trợ JSON Schema/Structured Outputs và đúng API format.' : 'The model output did not match the AI DJ schema. Select a JSON Schema/Structured Outputs-capable model and the matching API format.';
  if (code === 'rate_limited') return vi ? 'Endpoint đang giới hạn yêu cầu.' : 'The endpoint is rate limiting requests.';
  if (code === 'provider_error') return vi ? `Endpoint báo lỗi máy chủ${status} khi tải model. Cấu hình endpoint đã được lưu; thử Tải model lại hoặc nhập Model ID thủ công.` : `The endpoint returned a server error${status} while listing models. The endpoint config was saved; retry Fetch models or enter a Model ID manually.`;
  if (code === 'api_key_storage_error') return vi ? 'Endpoint đã lưu nhưng không lưu được API key vào kho bảo mật của thiết bị. Hãy thử lại hoặc bỏ trống key nếu endpoint không yêu cầu.' : 'Endpoint saved, but the API key could not be stored in device secure storage. Retry, or leave the key blank if the endpoint does not require one.';
  if (code === 'secure_storage_unavailable' || code === 'api_key_storage_error' || code === 'custom_header_storage_error') return vi ? `Kho bảo mật của thiết bị từ chối thao tác (${code}). Key/header không được lưu vào bộ nhớ thường. Hãy mở khoá thiết bị và thử lại; nếu vẫn lỗi, gửi mã này để chẩn đoán (không gửi key).` : `Device secure storage rejected the operation (${code}). Secrets were not written to ordinary app storage. Unlock the device and retry; if it persists, share this code for diagnosis (never the key).`;
  if (code === 'invalid_custom_headers') return vi ? 'Tên header không hợp lệ, trùng nhau hoặc dùng tên dành riêng như Content-Type/Host.' : 'A header name is invalid, duplicated, or reserved (such as Content-Type/Host).';
  if (code === 'missing_header_value') return vi ? 'Nhập giá trị cho header mới, hoặc xoá dòng đó.' : 'Enter a value for the new header or remove that row.';
  if (code === 'storage_error') return vi ? 'Không lưu được cấu hình vào bộ nhớ trên thiết bị. Kiểm tra dung lượng/quyền lưu trữ rồi thử lại.' : 'Could not persist settings on this device. Check available storage and retry.';
  return vi ? 'Không thể hoàn tất thao tác. Cấu hình có thể đã được lưu; kiểm tra trạng thái bên dưới rồi thử lại.' : 'Could not complete the operation. The config may already be saved; check the status below and retry.';
};

/** Current, persisted permissions only. Never pre-check options from a previous provider or stale grant. */
function savedDoorSettings(settings: Awaited<ReturnType<typeof loadAiPlatformSettings>>) {
  const allowed = (feature: string, category: (typeof settings.remoteDataCategories)[number]) =>
    settings.providerProfileId === 'custom-openai-compatible' && settings.remoteDataCategories.includes(category) &&
    settings.consents.some(r => r.providerId === settings.providerProfileId && r.featureId === feature &&
      r.policyVersion === AI_DJ_POLICY_VERSION && r.categories.includes(category));
  return {
    masterEnabled: settings.masterEnabled, featureEnabled: settings.enabledFeatureIds.includes('ai-dj'),
    consented: aiDjFamilyConsent(settings, AI_DJ_POLICY_VERSION), chatConsented: allowed('ai-dj-agent','prompt'),
    shareRequestedMemory:allowed('ai-dj-agent','requested_memory'),
    shareListenerProfile: allowed('ai-dj-agent','listener_profile'),
    shareChatTime: allowed('ai-dj-agent','local_preference'), shareLocalTime: allowed('ai-dj','local_preference'), sharePlayback: allowed('ai-dj-agent','playback_context'),
    shareMusic:allowed('ai-dj-agent','music_details'),
    shareLibrary: allowed('ai-dj-agent','library'), shareRecall: allowed('ai-dj-agent','listening_history'),
    shareListeningTaste: allowed('ai-dj','listening_history'),
  };
}

export const AiPrivacySettings: React.FC<{
  routeRequest:{door:AiSettingsDoor|null;seq:number};
  scrollRef:React.RefObject<ScrollView|null>;
}> = ({routeRequest,scrollRef}) => {
  const { prefs } = useHolySic();
  const vi = prefs.language === 'vi';
  const djEntries = useAiDjEntries();
  const appearance=useDjAppearance();
  const listening=useListeningSettings();
  const {policy}=listening;
  const [clock,setClock]=useState(()=>Date.now());
  const [door, setDoor] = useState<AiSettingsDoor | null>(routeRequest.door);
  useEffect(()=>{
    if(door==='listening'&&!djEntries)setDoor(null);
    setClock(Date.now());
    if(!policy.enabled||!policy.pauseUntil||policy.pauseUntil<=Date.now())return;
    const timer=setTimeout(()=>setClock(Date.now()),Math.min(policy.pauseUntil-Date.now()+50,3600050));
    return ()=>clearTimeout(timer);
  },[door,policy,djEntries]);
  const snoozed=policy.pauseUntil>clock;
  const [doorSearch, setDoorSearch] = useState('');
  const [schedulePage,setSchedulePage] = useState<'list'|'history'|null>(null);
  useEffect(()=>{if (!djEntries) setSchedulePage(null);},[djEntries]);
  const showScheduleDoor = djEntries && doorSearchKey('Lịch DJ tác vụ tổng kết so sánh bản thu lời nhắn Lịch nghe hẹn lịch soạn mix thông báo DJ schedules tasks recap compare private prompt listening schedule notifications reminders').includes(doorSearchKey(doorSearch.trim()));
  const [searchOpen, setSearchOpen] = useState(false);
  // This is the only vertical scroller on the AI page. A new door starts at
  // its heading; returning restores the exact filtered list, not the keyboard.
  const searchInput = useRef<TextInput>(null);
  const rows = useRef<Partial<Record<AiSettingsDoor,View|null>>>({});
  const hubOffset = useRef(0);
  const fromHub = useRef<AiSettingsDoor|null>(null);
  const detailBack = useRef<View>(null);
  const paneSize = useRef<{width:number;height:number}|null>(null);
  React.useLayoutEffect(() => {
    fromHub.current=null; hubOffset.current=0;
    setDoor(routeRequest.door); setDoorSearch(''); setSearchOpen(false);
  },[routeRequest]);
  useEffect(()=>{
    if(!searchOpen)return;
    const frame=requestAnimationFrame(()=>searchInput.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[searchOpen]);
  useEffect(()=>{
    const source=fromHub.current;
    if(!source)return;
    const frame=requestAnimationFrame(()=>{
      if(door){
        if(Platform.OS==='web')detailBack.current?.focus();
      }else{
        if(Platform.OS==='web')rows.current[source]?.focus();
        scrollRef.current?.scrollTo({y:hubOffset.current,animated:false});
        fromHub.current=null;
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[door,scrollRef]);
  const navigate = (next: AiSettingsDoor | null) => {
    if(!door && next)fromHub.current=next;
    setDoor(next); setNoteDraft(null); setNoteMessage('');
    if (next === 'memory' || next === null) void loadAiDjMemoryNotes().then(setMemoryNotes);
    setClearState('idle'); setResetState({ status: 'idle' });
  };
  // A monotone owner token invalidates even A→B→A. Never fingerprint, persist or log secrets.
  const checkEpoch=useRef(0), checkingConnection=useRef<AbortController|null>(null), savingConnection=useRef(false),manualSelection=useRef(false);
  const savingDiscovery=useRef<AbortController|null>(null);
  useEffect(()=>{
    const cancel=()=>{
      ++checkEpoch.current;
      checkingConnection.current?.abort();checkingConnection.current=null;
      savingDiscovery.current?.abort();savingDiscovery.current=null;
    };
    const stop=onAiOffline(()=>{cancel();setBusy(false);setCheckResult(null);});
    return ()=>{stop();cancel();};
  },[]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [endpoint, setEndpoint] = useState('');
  const [savedEndpoint, setSavedEndpoint] = useState('');
  const [providerLabel, setProviderLabel] = useState('Custom provider');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  // A same-recipient catalogue is reusable; authority to select a model is not.
  const modelChoiceEpoch=useRef(0);
  const [modelId, setModelId] = useState('');
  const [modelMode, setModelMode] = useState<ModelMode>('manual');
  const [compatibilityMode,setCompatibilityMode]=useState(false);
  const [streamingOverride,setStreamingOverride]=useState<boolean|undefined>();
  const [compactTools,setCompactTools]=useState(false);
  const streamingEnabled=streamingOverride??!compatibilityMode;
  const [requestSummary,setRequestSummary]=useState(false);
  const [responseOptionsOpen,setResponseOptionsOpen]=useState(false);
  const [apiFormat, setApiFormat] = useState<CustomProviderApiFormat>('chat_completions');
  const [savedConnection,setSavedConnection]=useState<CustomProviderConfig>();
  const [edit,setEdit]=useState<{owner:string;draft?:GenerationDraft}>();
  const [headerDrafts, setHeaderDrafts] = useState<HeaderDraft[]>([]);
  const [storedHeaderSecrets, setStoredHeaderSecrets] = useState<readonly CustomProviderSecretHeader[]>([]);
  const [models, setModels] = useState<readonly CustomProviderModel[]>([]);
  const [allowInsecureHttp, setAllowInsecureHttp] = useState(false);
  const [settings, setSettings] = useState({ masterEnabled: false, featureEnabled: false, consented: false, chatConsented: false, shareRequestedMemory:false, shareListenerProfile: false, shareChatTime: false, shareLocalTime: false, sharePlayback: false, shareLibrary:false, shareMusic:false, shareRecall:false, shareListeningTaste: false });
  const [consentDialog, setConsentDialog] = useState(false);
  const [scopeDetails,setScopeDetails]=useState(false);
  const displayName=djListenerProfile(prefs)?.preferredName;
  const [shareRequestedDraft,setShareRequestedDraft]=useState(false);
  const [shareProfileDraft, setShareProfileDraft] = useState(false);
  const [shareLocalTimeDraft, setShareLocalTimeDraft] = useState(false);
  const [shareMusicDraft,setShareMusicDraft]=useState(false);
  const [shareRecallDraft, setShareRecallDraft] = useState(false);
  const [shareLibraryDraft, setShareLibraryDraft] = useState(false);
  const [sharePlaybackDraft, setSharePlaybackDraft] = useState(false);
  const [shareTasteDraft, setShareTasteDraft] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState(AI_DJ_DEFAULT_SYSTEM_PROMPT);
  const [timeoutDraft, setTimeoutDraft] = useState(String(AI_DJ_DEFAULT_TIMEOUT_SECONDS));
  const [exactChatTimeout, setExactChatTimeout] = useState(false);
  const [timeoutEdited, setTimeoutEdited] = useState(false);
  const [appliedTimeoutSeconds, setAppliedTimeoutSeconds] = useState(AI_DJ_DEFAULT_TIMEOUT_SECONDS);
  const [temperature, setTemperature] = useState(0.2);
  // Behaviour still has a Save button, so it has to say whether there is anything to save — the old
  // card let you press Save on unchanged values and read "saved", which teaches nothing.
  const [behaviorDirty, setBehaviorDirty] = useState(false);
  const [behaviorAdvancedOpen, setBehaviorAdvancedOpen] = useState(false);
  const TIMEOUT_CHOICES = AI_DJ_TIMEOUT_CHOICES;
  const [savedContext, setSavedContext] = useState<AiContextBudget>(DEFAULT_CONTEXT_BUDGET);
  const [windowDraft, setWindowDraft] = useState(String(DEFAULT_CONTEXT_BUDGET.contextWindowTokens));
  const [reserveDraft, setReserveDraft] = useState(String(DEFAULT_CONTEXT_BUDGET.reserveForOutputTokens));
  const [turnsDraft, setTurnsDraft] = useState(String(DEFAULT_CONTEXT_BUDGET.maxHistoryTurns));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [contextStatus, setContextStatus] = useState('');
  const [savingContext, setSavingContext] = useState(false);
  const contextSavingRef = useRef(false);
  const syncContext = (budget: AiContextBudget) => {
    setSavedContext(budget); setWindowDraft(String(budget.contextWindowTokens));
    setReserveDraft(String(budget.reserveForOutputTokens)); setTurnsDraft(String(budget.maxHistoryTurns));
  };
  const contextSize = contextSizeOf(savedContext);
  const contextFields = parseContextFields(windowDraft, reserveDraft, turnsDraft, savedContext.charsPerToken);
  const contextUnsaved = !contextFields.value || contextFields.value.contextWindowTokens !== savedContext.contextWindowTokens
    || contextFields.value.reserveForOutputTokens !== savedContext.reserveForOutputTokens
    || contextFields.value.maxHistoryTurns !== savedContext.maxHistoryTurns;
  const [checkResult, setCheckResult] = useState<
    | { ok: true; latencyMs: number; modelCount: number; note: string }
    | { ok: false; latencyMs: number; code: string; status?: number }
    | null
  >(null);
  const [localMode,setLocalMode]=useState<AiDjLocalMemoryMode>('off');
  const modeVersion=useRef(0),writingMode=useRef(false);
  const [modeUndo,setModeUndo]=useState<{mode:AiDjLocalMemoryMode;version:number}|null>(null);
  const [modeHint,setModeHint]=useState('');
  const syncLocalMode=(saved:Awaited<ReturnType<typeof loadAiPlatformSettings>>)=>{
    setLocalMode(aiDjLocalMemoryMode(saved));modeVersion.current=saved.memory.reviewRevision??0;
    setModeUndo(old=>old?.version===modeVersion.current?old:null);
  };
  const [reviewBusy, setReviewBusy] = useState(false);
  const [memorySharing, setMemorySharing] = useState(false);
  // The notes themselves, so "visible and deletable at any time" is true from this screen too and
  // not only from inside a conversation.
  const [noteDraft, setNoteDraft] = useState<{base?:AiDjMemoryNote;baseNotes?:readonly AiDjMemoryNote[];text:string}|null>(null);
  const [noteMessage,setNoteMessage] = useState('');
  const noteWriting = useRef(false);
  const [noteBusy,setNoteBusy] = useState(false);
  const [memoryNotes, setMemoryNotes] = useState<readonly AiDjMemoryNote[]>([]);
  const [behaviorStatus, setBehaviorStatus] = useState('');
  const [behaviorError, setBehaviorError] = useState('');
  const [status, setStatus] = useState('');
  const [errorCode, setErrorCode] = useState<string>();
  const [errorStatus, setErrorStatus] = useState<number>();
  const parsedTimeout = timeoutDraft.trim()
    ? parseAiInteger(timeoutDraft, AI_DJ_MIN_TIMEOUT_SECONDS, AI_DJ_MAX_TIMEOUT_SECONDS) : AI_DJ_DEFAULT_TIMEOUT_SECONDS;
  const validTimeout = parsedTimeout !== undefined;
  const timeoutSeconds = parsedTimeout ?? AI_DJ_DEFAULT_TIMEOUT_SECONDS;
  const effectiveDraftSeconds = effectiveChatTimeoutSeconds({ timeoutSeconds, ...(exactChatTimeout || timeoutEdited ? {exactChatTimeout: true} : {}) });

  useEffect(() => {
    let current = true;
    (async () => {
      const [config, storedSettings, behavior, savedNotes] = await Promise.all([
        customProviderConfigRepository.load(),
        loadAiPlatformSettings(),
        loadAiDjPreferences(),
        loadAiDjMemoryNotes(),
      ]);
      let secret: string | undefined;
      let headerSecrets: readonly CustomProviderSecretHeader[] = [];
      let secureError = false;
      try {
        [secret, headerSecrets] = await Promise.all([aiApiKeyStore.get(), aiApiKeyStore.getCustomHeaders()]);
      } catch {
        secureError = true;
      }
      if (!current) return;
      if (config) {
        setSavedConnection(config);
        setEndpoint(config.baseUrl);
        setSavedEndpoint(config.baseUrl);
        setProviderLabel(config.label);
        manualSelection.current=config.modelMode==='manual';
        setModelId(config.modelId || '');
        setModelMode(config.modelMode);
        setApiFormat(config.apiFormat || 'chat_completions');setRequestSummary(config.requestPublicSummary===true);setCompatibilityMode(config.compatibilityMode===true);
        setStreamingOverride(config.streamingEnabled);setCompactTools(config.compactTools===true);
        setAllowInsecureHttp(config.allowInsecureHttp);
        setModels(config.models);
        setHeaderDrafts(config.customHeaderNames.map((name) => makeHeaderDraftFromStored(name)));
      }
      setStoredHeaderSecrets(headerSecrets);
      setSystemPrompt(behavior.systemPrompt);
      setTimeoutDraft(String(behavior.timeoutSeconds));
      setAppliedTimeoutSeconds(effectiveChatTimeoutSeconds(behavior));
      setExactChatTimeout(behavior.exactChatTimeout === true); setTimeoutEdited(false);
      setTemperature(behavior.temperature);
      syncContext(storedSettings.context);
      syncLocalMode(storedSettings);
      setMemorySharing(aiDjCanShareNotes(storedSettings,AI_DJ_POLICY_VERSION,'ai-dj-agent') || aiDjCanShareNotes(storedSettings,AI_DJ_POLICY_VERSION,'ai-dj'));
      setMemoryNotes(savedNotes);
      setApiKeyConfigured(!!secret);
      setSettings(savedDoorSettings(storedSettings));
      if (secureError) setErrorCode('secure_storage_unavailable');
      setLoading(false);
    })().catch(() => { if (current) { setErrorCode('storage_error'); setLoading(false); } });
    return () => { current = false; };
  }, []);

  // The settings page can remain mounted while chat, import, or another control updates the grant.
  useEffect(() => {
    let revision = 0;
    const unsubscribe = aiSettingsRepository.subscribe(() => {
      const own = ++revision;
      void loadAiPlatformSettings().then((saved) => {
        if (own !== revision) return;
        syncLocalMode(saved);
        setMemorySharing(aiDjCanShareNotes(saved,AI_DJ_POLICY_VERSION,'ai-dj-agent') || aiDjCanShareNotes(saved,AI_DJ_POLICY_VERSION,'ai-dj'));
        setSettings(savedDoorSettings(saved));
      }).catch(() => { if (own === revision) setSettings((old) => ({ ...old, consented: false, chatConsented: false })); });
    });
    return () => { ++revision; unsubscribe(); };
  }, []);

  const baseUrl=validateCustomEndpoint(endpoint,allowInsecureHttp);
  const recipientChanged = baseUrl !== (savedEndpoint || undefined);
  const model=modelId.trim();
  const profileKey=baseUrl&&isAiModelId(model)?{baseUrl,apiFormat,modelId:model}:undefined;
  const owner=JSON.stringify(profileKey);
  const savedProfiles=!recipientChanged?savedConnection?.generation:undefined;
  const savedOptions=profileKey?generationFor({...profileKey,generation:savedProfiles}):undefined;
  const editing=!!profileKey && !!edit && edit.owner===owner;
  const draft=editing?edit.draft:generationDraft(savedOptions);
  const {options,error:parameterError}=parseGenerationDraft(draft,apiFormat);
  const dirty=editing&&(!!parameterError||JSON.stringify(options)!==JSON.stringify(savedOptions));
  const hasProfile=savedConnection && !!generationFor(savedConnection);
  const headerResolution = resolveHeaderDrafts(headerDrafts, recipientChanged ? [] : storedHeaderSecrets);
  const draftConfig = (overrides: Partial<CustomProviderConfig> = {}) => ({
    label: providerLabel.trim() || 'Custom provider',
    baseUrl: endpoint.trim(),
    apiFormat,
    ...(streamingOverride!==undefined?{streamingEnabled:streamingOverride}:{}),
    ...(compactTools?{compactTools:true as const}:{}),
    ...(compatibilityMode?{compatibilityMode:true as const}:{}),
    ...(apiFormat==='responses'&&requestSummary?{requestPublicSummary:true as const}:{}),
    customHeaderNames: headerDrafts.map((header) => header.name.trim()).filter(Boolean),
    ...(modelId.trim() ? { modelId: modelId.trim() } : {}),
    modelMode,
    allowInsecureHttp,
    models: [...models],
    ...overrides,
  });
  const validEndpoint = !!baseUrl;
  const readyToSave = !!providerLabel.trim() && validEndpoint && (model ? isAiModelId(model):modelMode==='auto') && !headerResolution.error && !parameterError;
  const aiDjReady = settings.masterEnabled && settings.featureEnabled && settings.chatConsented && validEndpoint && !!modelId.trim() && !recipientChanged;

  // Editing is independent of testing. Results and discovered IDs belong to the form
  // which requested them; an explicit manual model ID is not a discovery result.
  const editConnection=(change:()=>void,keepCatalogue=false)=>{
    if(savingConnection.current)return;
    ++checkEpoch.current;
    if(checkingConnection.current){
      checkingConnection.current.abort();checkingConnection.current=null;setBusy(false);
    }
    setCheckResult(null);setStatus('');setErrorCode(undefined);setErrorStatus(undefined);
    if(!keepCatalogue){setModels([]);if(!manualSelection.current)setModelId('');}
    change();
  };
  const fetchModels = async (configInput = draftConfig(), key = apiKeyDraft.trim()) => {
    const config = normalizeCustomProviderConfig(configInput);
    if (!config) { setErrorCode('unsupported'); return; }
    if (headerResolution.error || !headerResolution.value) { setErrorCode(headerResolution.error || 'invalid_custom_headers'); return; }
    if(checkingConnection.current || savingConnection.current || !aiAvailableNow())return;
    const epoch=aiOnlineEpoch();
    const controller=new AbortController();checkingConnection.current=controller;
    let expired=false;const timeout=setTimeout(()=>{expired=true;controller.abort();},15000);
    setBusy(true); setErrorCode(undefined); setErrorStatus(undefined); setStatus(''); setCheckResult(null);
    // One request answers both questions ("does it work?" and "what models are there?"), so there is
    // one button. Two buttons that hit the same URL made people choose between them for no reason.
    const own=++checkEpoch.current, choice=modelChoiceEpoch.current;
    const startedAt = Date.now();
    try {
      const typed = headerDrafts.filter((h) => h.value.trim()).map((h) => ({ name: h.name.trim(), value: h.value.trim() }));
      const list = await discoverAiDjModels(config, savedEndpoint, key || undefined, typed, clearKey,controller.signal);
      if(own!==checkEpoch.current||!sameAiConnection(epoch))return;
      setModels(list);
      if (choice===modelChoiceEpoch.current && modelMode === 'auto' && (!modelId || !list.some((item) => item.id === modelId))) {manualSelection.current=false;setModelId(list[0].id);}
      setCheckResult({
        ok: true,
        latencyMs: Date.now() - startedAt,
        modelCount: list.length,
        // A key can list models and still be wrong for generation on some gateways; say only what
        // was actually proven.
        note: vi ? 'Danh sách model tải được. Chưa gọi thử sinh văn bản.' : 'The model list loaded. Text generation was not exercised.',
      });
      setStatus(vi ? `Đã tải ${list.length} model từ endpoint.` : `Fetched ${list.length} models from the endpoint.`);
    } catch (error: any) {
      if(own!==checkEpoch.current||!sameAiConnection(epoch))return;
      const code=expired?'timeout':(error?.code||'provider_error');
      setCheckResult({
        ok: false,
        latencyMs: Date.now() - startedAt,
        code,
        status: error?.providerStatus,
      });
      setErrorCode(code);
      setErrorStatus(error?.providerStatus);
    } finally { clearTimeout(timeout);if(checkingConnection.current===controller){checkingConnection.current=null;setBusy(false);} }
  };

  const save = async () => {
    if (headerResolution.error || !headerResolution.value) { setErrorCode(headerResolution.error || 'invalid_custom_headers'); return; }
    if(!aiAvailableNow() || parameterError)return;
    const epoch=aiOnlineEpoch();
    let generation=savedProfiles;
    if (dirty && profileKey) {
      try {generation=updateGeneration(savedProfiles,profileKey,options);}
      catch {setErrorCode('generation_invalid');return;}
    }
    const config = normalizeCustomProviderConfig(draftConfig({ generation, customHeaderNames: headerResolution.value.map((header) => header.name) }));
    if (!config || (modelMode === 'manual' && !modelId.trim())) { setErrorCode('unsupported'); return; }
    if(savingConnection.current||checkingConnection.current)return;
    savingConnection.current=true;
    const own=++checkEpoch.current;
    const live=()=>own===checkEpoch.current&&sameAiConnection(epoch);
    setBusy(true); setErrorCode(undefined); setErrorStatus(undefined); setStatus('');
    let stage: 'save_config' | 'save_key' | 'save_headers' | 'fetch_models' | 'save_models' = 'save_config';
    let configSaved = false;
    try {
      const previous = await customProviderConfigRepository.load(true);
      if (!live())return;
      if (JSON.stringify(previous)!==JSON.stringify(savedConnection)) {setErrorCode('stale_config');return;}
      const endpointChanged = previous?.baseUrl !== config.baseUrl;
      if (endpointChanged && !recipientChanged && headerDrafts.some((h) => h.name && !h.value)) {
        setErrorCode('missing_header_value'); return;
      }
      if (endpointChanged) {
        // The runtime invalidates both prompt receipts and secrets before replacing the endpoint.
        setSettings((current) => ({ ...current, consented: false, chatConsented: false }));
      }
      const saved = await saveAiDjProviderConfig(config);
      configSaved = true;
      // Finish this local credential transaction even if Settings has just closed.
      // The later network discovery, unlike the local write, requires the original online owner.
      setSavedConnection(saved);setEdit(undefined);
      if (endpointChanged) { setApiKeyConfigured(false); setStoredHeaderSecrets([]); }
      setSavedEndpoint(saved.baseUrl);
      setStatus(vi ? 'Đã lưu endpoint. Đang hoàn tất key/model…' : 'Endpoint saved. Finishing key/model setup…');
      if (apiKeyDraft.trim()) {
        stage = 'save_key';
        await aiApiKeyStore.set(apiKeyDraft);
        setApiKeyConfigured(true);
        setApiKeyDraft('');
        setClearKey(false);
      } else if (clearKey) {
        stage = 'save_key';
        await aiApiKeyStore.clear();
        setApiKeyConfigured(false);
        setClearKey(false);
      }
      stage = 'save_headers';
      await aiApiKeyStore.setCustomHeaders(headerResolution.value);
      setStoredHeaderSecrets(headerResolution.value);
      setHeaderDrafts((rows) => rows.map((row) => ({ ...row, value: '' })));
      if (!live())return;
      if (saved.modelMode === 'auto') {
        stage = 'fetch_models';
        const controller=new AbortController();
        savingDiscovery.current=controller;
        const timer=setTimeout(()=>controller.abort(),15000);
        let fetched:readonly CustomProviderModel[];
        try {fetched=await discoverAiDjModels(saved, saved.baseUrl, undefined, [], clearKey && !apiKeyDraft.trim(),controller.signal);}
        catch (err) {
          if(controller.signal.aborted)throw {code:'timeout'};
          throw err;
        } finally {
          clearTimeout(timer);
          if(savingDiscovery.current===controller)savingDiscovery.current=null;
        }
        if (!live())return;
        if (JSON.stringify(await customProviderConfigRepository.load(true))!==JSON.stringify(saved)) {
          setErrorCode('stale_config');return;
        }
        if(!live())return;
        const chosen = saved.modelId && fetched.some((model) => model.id === saved.modelId) ? saved.modelId : fetched[0].id;
        stage = 'save_models';
        const updated = await saveAiDjProviderConfig({ ...saved, models: fetched, modelId: chosen });
        if(!live())return;
        setSavedConnection(updated);setModels(updated.models);
        manualSelection.current=false;setModelId(chosen);
        if (chosen!==saved.modelId && saved.modelId) {
          setStatus(vi?'Danh sách đã đổi. Đã chọn '+chosen+' với thông số riêng của model đó.':'Model list changed. Selected '+chosen+' with its own parameters.');
          return;
        }
      }
      setStatus(vi ? 'Đã lưu endpoint và lựa chọn model. API key không nằm trong cài đặt thường.' : 'Endpoint and model settings saved. The API key is not in regular app settings.');
    } catch (error: any) {
      if(!live())return;
      if (configSaved && stage === 'fetch_models') {
        setStatus(vi ? 'Endpoint đã lưu nhưng chưa tải được danh sách model. Bạn vẫn có thể nhập Model ID thủ công hoặc bấm Tải model.' : 'Endpoint is saved, but model discovery did not finish. You can enter a model ID manually or press Fetch models.');
      } else if (configSaved && stage === 'save_key') {
        setStatus(vi ? 'Endpoint đã lưu; API key chưa được lưu.' : 'Endpoint is saved; the API key was not saved.');
      } else if (configSaved && stage === 'save_headers') {
        setStatus(vi ? 'Endpoint đã lưu; header bí mật chưa được lưu.' : 'Endpoint is saved; custom header secrets were not saved.');
      }
      const fallbackCode = stage === 'save_key' ? 'api_key_storage_error' : stage === 'save_headers' ? 'custom_header_storage_error' : stage === 'fetch_models' ? 'provider_error' : 'storage_error';
      setErrorCode(error?.code || fallbackCode);
      setErrorStatus(error?.providerStatus);
    } finally { savingConnection.current=false;setBusy(false); }
  };

  const toggleMaster = async (value: boolean) => {
    setBusy(true); setErrorCode(undefined);
    try {
      await setAiMasterEnabled(value);
      setSettings((current) => ({ ...current, masterEnabled: value }));
    } catch (error: any) { setErrorCode(error?.code || 'storage_error'); }
    finally { setBusy(false); }
  };

  const toggleFeature = async (value: boolean) => {
    setBusy(true); setErrorCode(undefined);
    try {
      await setAiDjEnabled(value);
      setSettings((current) => ({ ...current, featureEnabled: value, masterEnabled: value ? true : current.masterEnabled }));
    } catch (error: any) { setErrorCode(error?.code || 'storage_error'); }
    finally { setBusy(false); }
  };

  const openConsentDialog = async () => {
    try {
      const [current, recipient] = await Promise.all([loadAiPlatformSettings(), customProviderConfigRepository.load()]);
      if (!savedEndpoint || recipient?.baseUrl !== savedEndpoint) { navigate('connection'); setErrorCode('invalid_endpoint'); return; }
      const actual = savedDoorSettings(current);
      setSettings(actual);
      setShareRequestedDraft(actual.shareRequestedMemory);
      setShareProfileDraft(actual.shareListenerProfile);
      setShareLocalTimeDraft(actual.shareLocalTime); setShareTasteDraft(actual.shareListeningTaste);
      setSharePlaybackDraft(actual.sharePlayback); setShareLibraryDraft(actual.shareLibrary); setShareRecallDraft(actual.shareRecall);setShareMusicDraft(actual.shareMusic);
      setScopeDetails(false);setConsentDialog(true);
    } catch { setErrorCode('storage_error'); }
  };

  const saveConsentChoices = async () => {
    // Granting consent is about the recipient, so the refusal has to name the recipient problem.
    // 'unsupported' ("could not complete the action") said nothing a person could act on.
    if (recipientChanged || !validEndpoint) { setErrorCode(!endpoint.trim() ? 'endpoint_missing' : 'invalid_endpoint'); return; }
    setBusy(true); setErrorCode(undefined);
    try {
      await grantAiDjPromptConsent({ expectedBaseUrl: savedEndpoint, shareRequestedMemory:shareRequestedDraft, shareListenerProfile:shareProfileDraft, shareLocalTime: shareLocalTimeDraft, sharePlayback: sharePlaybackDraft, shareLibrary:shareLibraryDraft, shareMusic:shareMusicDraft, shareRecall:shareRecallDraft, shareListeningTaste: shareTasteDraft });
      const [saved, config] = await Promise.all([loadAiPlatformSettings(), customProviderConfigRepository.load()]);
      const consented = aiDjFamilyConsent(saved, AI_DJ_POLICY_VERSION);
      setSettings((current) => ({ ...current, consented, chatConsented:savedDoorSettings(saved).chatConsented, shareRequestedMemory:savedDoorSettings(saved).shareRequestedMemory, shareListenerProfile:savedDoorSettings(saved).shareListenerProfile, shareChatTime:savedDoorSettings(saved).shareChatTime, shareLocalTime: shareLocalTimeDraft, sharePlayback: sharePlaybackDraft, shareLibrary:shareLibraryDraft, shareMusic:shareMusicDraft, shareRecall:shareRecallDraft, shareListeningTaste: shareTasteDraft }));
      if (!consented || config?.baseUrl !== savedEndpoint) { setErrorCode('consent_required'); return; }
      setConsentDialog(false);
      const ready = checkAiDjReadiness({ settings: saved, config, policyVersion: AI_DJ_POLICY_VERSION,
        ...aiDjConversationRequirements('ai-dj-agent', 'ai-dj-search', { sharesMemory: aiDjCanShareNotes(saved,AI_DJ_POLICY_VERSION,'ai-dj-agent') }) });
      setStatus(ready.ready
        ? (vi ? 'Đã lưu sự đồng ý. AI DJ đã sẵn sàng trong khung chat.' : 'Consent saved. AI DJ is ready in the chat.')
        : (vi ? 'Đã lưu sự đồng ý. ' : 'Consent saved. ') + aiDjBlockMessage(ready.blockedBy!, vi));
    } catch (error: any) { setErrorCode(error?.code || 'storage_error'); }
    finally { setBusy(false); }
  };

  const revokeConsent = async () => {
    setBusy(true); setErrorCode(undefined);
    try {
      await revokeAiDjPromptConsent();
      setSettings((current) => ({ ...current, consented: false, chatConsented: false, shareRequestedMemory:false, shareListenerProfile: false, shareChatTime: false, shareLocalTime: false, sharePlayback: false, shareLibrary:false, shareMusic:false, shareRecall:false, shareListeningTaste: false }));
      setConsentDialog(false);
    } catch (error: any) { setErrorCode(error?.code || 'storage_error'); }
    finally { setBusy(false); }
  };

  /**
   * Context window is a property of the endpoint, so it is saved with the platform settings rather
   * than with the DJ prompt. Too large and the provider rejects the request; too small and the DJ
   * forgets. The numbers below are the ones `contextPlan.ts` actually uses.
   */
  /**
   * What this device remembers, counted from storage rather than promised.
   *
   * Conversations have no product expiry. Device storage is finite; this screen
   * intentionally uses the very same current primary as Chat.
   */
  const [stored, setStored] = useState<{ sessions: number; lastTouched: number } | null>(null);
  const [clearState, setClearState] = useState<'idle' | 'confirm' | 'done' | 'failed'>('idle');
  // A second, narrower delete: conversations nobody will reopen. `empty` is a real answer.
  const [oldestDaysAgo, setOldestDaysAgo] = useState<number | null>(null);
  /**
   * "Delete all AI data" (AI-SETTINGS-SPEC §4G).
   *
   * Two steps, then a list of exactly what happened: which parts were removed, and which storage
   * refused. AI memory and conversations were deletable one at a time and never together, and a
   * person who wants the DJ's data gone should not have to hunt through four panels for it.
   */
  const [resetState, setResetState] = useState<{ status: 'idle' } | { status: 'confirm' } | { status: 'busy' } | { status: 'done'; failed: readonly AiDataPartId[] }>({ status: 'idle' });
  const [exportState, setExportState] = useState<{ status: 'idle' | 'busy' | 'done' | 'copied' | 'failed' }>({ status: 'idle' });

  const refreshStored = useCallback(async () => {
    try {
      const sessions = await loadAiDjSessions();
      setStored({ sessions: sessions.length, lastTouched: sessions[0]?.updatedAt ?? 0 });
      setOldestDaysAgo(sessions.length ? sessionAgeDays(sessions[sessions.length - 1]) : null);
    } catch {
      setStored(null);
    }
  }, []);

  useEffect(() => { void refreshStored(); }, [refreshStored]);

  const deleteAllConversations = async () => {
    try {
      await clearAiDjSessions();
      setClearState('done');
    } catch {
      setClearState('failed');
    }
    await refreshStored();
  };

  const deleteAllAiData = async () => {
    setResetState({ status: 'busy' });
    const result = await clearAllAiData();
    setEdit(undefined);
    if(!result.failed.includes('provider_profile')){
      setSavedConnection(undefined);setSavedEndpoint('');setEndpoint('');setModels([]);setModelId('');
      setProviderLabel('Custom provider');setModelMode('manual');manualSelection.current=false;
      setApiKeyDraft('');setApiKeyConfigured(false);setClearKey(false);setStoredHeaderSecrets([]);setHeaderDrafts([]);
      setStreamingOverride(undefined);setCompatibilityMode(false);setCompactTools(false);setRequestSummary(false);
      setAllowInsecureHttp(false);setApiFormat('chat_completions');setCheckResult(null);setStatus('');
    }
    // Re-read the screen from storage rather than assuming: whatever was not removed must still be
    // shown, so the person sees the real state instead of an optimistic one.
    const [storedSettings, savedNotes] = await Promise.all([loadAiPlatformSettings(), loadAiDjMemoryNotes()]);
    setSettings(savedDoorSettings(storedSettings));
    setMemorySharing(aiDjCanShareNotes(storedSettings,AI_DJ_POLICY_VERSION,'ai-dj-agent') || aiDjCanShareNotes(storedSettings,AI_DJ_POLICY_VERSION,'ai-dj'));
    syncLocalMode(storedSettings);
    setMemoryNotes(savedNotes);
    setClearState('idle');
    await refreshStored();
    setResetState({ status: 'done', failed: result.failed });
  };

  /**
   * "Export AI data" (AI-SETTINGS-SPEC §4G): memory + AI settings in a readable local file.
   *
   * Deliberately not included, and the file says so: credentials (the API key and header values
   * live in the Keychain and are never serialised), conversations and prompts, and listening
   * history. What is here is what a person would want to read to understand what the DJ knows.
   * The app never sends it anywhere; the share sheet is the only exit, and it is the person's.
   */
  const exportAiData = async () => {
    setExportState({ status: 'busy' });
    try {
      const [storedSettings, preferences, notes, conversations] = await Promise.all([
        loadAiPlatformSettings(),
        loadAiDjPreferences(),
        loadAiDjMemoryNotes(),
        loadAiDjSessions(),
      ]);
      const payload = {
        format: 'holysic-ai-data-v1',
        exportedAt: new Date().toISOString(),
        note: vi
          ? 'Bản xuất này chỉ chứa dữ liệu AI trên thiết bị: ghi chú, cài đặt, đồng ý và hướng dẫn AI DJ. Không có API key, header bí mật, nội dung hội thoại hay lịch sử nghe. Được xem là dữ liệu nhạy cảm.'
          : 'This export contains only on-device AI data: notes, settings, consent receipts and the DJ instructions. No API key, no secret header values, no conversation transcripts and no listening history. Treat it as sensitive.',
        counts: { conversations: conversations.length, notes: notes.length, consents: storedSettings.consents.length },
        notes: notes.map((note) => ({ text: note.text, createdAt: new Date(note.createdAt).toISOString(), usedCount: note.usedCount })),
        preferences: { systemPrompt: preferences.systemPrompt, timeoutSeconds: preferences.timeoutSeconds, temperature: preferences.temperature },
        settings: storedSettings,
      };
      const json = JSON.stringify(payload, null, 2);
      if (Platform.OS === 'web') {
        // expo-sharing's shareAsync is a native API; in a browser it rejects. The web build still
        // has this feature, so the same JSON goes to the clipboard instead of the button failing.
        await Clipboard.setStringAsync(json);
        setExportState({ status: 'copied' });
        return;
      }
      const file = new File(Paths.cache, 'holysic-ai-data.json');
      if (file.exists) file.delete();
      file.create();
      file.write(json);
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: vi ? 'Dữ liệu AI của bạn' : 'Your AI data' });
      setExportState({ status: 'done' });
    } catch {
      setExportState({ status: 'failed' });
    }
  };

  const applyLocalNote = async (action: Parameters<typeof mutateAiDjMemoryNote>[0]) => {
    if(noteWriting.current)return;
    noteWriting.current=true; setNoteBusy(true); setNoteMessage('');
    try {
      setMemoryNotes(await mutateAiDjMemoryNote(action,aiDjStorageVersion('notes')));
      setNoteDraft(null);
      setNoteMessage(action.kind==='remove' ? (vi?'Đã xoá trên máy.':'Deleted on this device.') : (vi?'Đã lưu trên máy.':'Saved on this device.'));
    } catch (e) {
      if(e instanceof AiDjMemoryConflict){
        setMemoryNotes(e.notes);
        // Preserve the text typed by the person; never rebase an edit onto a changed note implicitly.
        if(e.reason==='changed')setNoteMessage(vi?'Ghi chú đã thay đổi. Chưa áp dụng; hãy xem lại ghi chú mới nhất.':'This note changed. Nothing was applied; review the latest note.');
        else if(e.reason==='duplicate')setNoteMessage(vi?'Đã có ghi chú này.':'This note already exists.');
        else if(e.reason==='full')setNoteMessage(vi?'Không còn chỗ cho ghi chú mới.':'No room for another note.');
        else setNoteMessage(vi?'Kiểm tra lại nội dung ghi chú.':'Check the note text.');
      }else setNoteMessage(vi?'Chưa lưu được thay đổi trên máy. Hãy thử lại.':'Could not save the change on this device. Try again.');
    } finally { noteWriting.current=false; setNoteBusy(false); }
  };
  const saveLocalNote = () => {
    if(!noteDraft)return;
    if(noteDraft.base){void applyLocalNote({kind:'edit',base:noteDraft.base,text:noteDraft.text});return;}
    const note=createMemoryNote(noteDraft.text); if(note) void applyLocalNote({kind:'add',note,baseNotes:noteDraft.baseNotes});
  };

  const chooseMemoryMode=async(mode:AiDjLocalMemoryMode,undo=false)=>{
    if(writingMode.current||mode===localMode)return;
    writingMode.current=true;setReviewBusy(true);setModeHint('');
    const prior=localMode,expected=undo?modeUndo?.version:modeVersion.current;
    try{
      const saved=await aiSettingsRepository.setLocalMemoryMode(mode,expected);
      syncLocalMode(saved);setModeUndo(undo?null:{mode:prior,version:saved.memory.reviewRevision??0});
      setModeHint(undo?(vi?'Đã hoàn tác.':'Change undone.'):(vi?'Đã đổi trên máy.':'Changed on this device.'));
    }catch{try{syncLocalMode(await loadAiPlatformSettings());}catch{}setModeUndo(null);setModeHint(vi?'Chưa đổi. Hãy kiểm tra lựa chọn đang lưu.':'Not changed. Check the saved choice.');}
    finally{writingMode.current=false;setReviewBusy(false);}
  };

  const toggleMemorySharing = async (value: boolean) => {
    setMemorySharing(value);
    try {
      await setAiDjMemorySharing(value);
      const now=await loadAiPlatformSettings();
      const allowed=aiDjCanShareNotes(now,AI_DJ_POLICY_VERSION,'ai-dj-agent') || aiDjCanShareNotes(now,AI_DJ_POLICY_VERSION,'ai-dj');
      setMemorySharing(allowed);
      if(value&&!allowed)setErrorCode('consent_required');
    } catch {
      setMemorySharing(!value);
    }
  };

  // Commit only context, using the current canonical record, never old receipt data from this view.
  // Failed custom saves leave the draft editable; a selected preset changes only after persistence.
  const persistContext = async (budget: AiContextBudget) => {
    if (contextSavingRef.current) return;
    contextSavingRef.current = true; setSavingContext(true); setContextStatus('');
    try {
      const next = await aiSettingsRepository.setContextBudget(budget);
      syncContext(next.context);
      setContextStatus(vi ? 'Đã lưu ngữ cảnh cho lượt Chat kế tiếp.' : 'Context saved for the next Chat turn.');
    } catch {
      setContextStatus(vi ? 'Không lưu được. Vẫn dùng giá trị trước đó.' : 'Could not save. Previous settings are still active.');
    } finally { contextSavingRef.current = false; setSavingContext(false); }
  };
  const chooseContextSize = (size: AiContextSize) => persistContext(AI_CONTEXT_SIZE_PRESETS[size]);

  const applyTimeoutChoice = (seconds: number) => {
    setTimeoutDraft(String(seconds)); setTimeoutEdited(true);
    setBehaviorDirty(true);
    setBehaviorError('');
    setBehaviorStatus('');
  };

  const saveBehavior = async () => {
    const cleanedPrompt = systemPrompt.trim();
    if (!cleanedPrompt || cleanedPrompt.length > 4_000) {
      setBehaviorError(vi ? 'System prompt không được để trống và tối đa 4.000 ký tự.' : 'The system prompt must not be empty and cannot exceed 4,000 characters.');
      setBehaviorStatus('');
      return;
    }
    if (!validTimeout) {
      setBehaviorError(vi ? `Thời hạn phải từ ${AI_DJ_MIN_TIMEOUT_SECONDS} đến ${AI_DJ_MAX_TIMEOUT_SECONDS} giây, hoặc để trống để dùng ${AI_DJ_DEFAULT_TIMEOUT_SECONDS} giây.` : `Timeout must be ${AI_DJ_MIN_TIMEOUT_SECONDS}–${AI_DJ_MAX_TIMEOUT_SECONDS} seconds, or blank for the ${AI_DJ_DEFAULT_TIMEOUT_SECONDS}-second default.`);
      setBehaviorStatus('');
      return;
    }
    setBusy(true); setBehaviorError(''); setBehaviorStatus('');
    try {
      const saved = await saveAiDjPreferences({ systemPrompt: cleanedPrompt, timeoutSeconds, temperature, ...(timeoutEdited || exactChatTimeout ? {exactChatTimeout:true} : {}) });
      setSystemPrompt(saved.systemPrompt);
      setTimeoutDraft(String(saved.timeoutSeconds));
      setAppliedTimeoutSeconds(effectiveChatTimeoutSeconds(saved));
      setExactChatTimeout(saved.exactChatTimeout === true); setTimeoutEdited(false);
      setBehaviorDirty(false);
      setBehaviorStatus(vi ? 'Đã lưu.' : 'Saved.');
    } catch (error: any) {
      setBehaviorError(messageFor(error?.code || 'storage_error', vi));
    } finally { setBusy(false); }
  };

  const doors: readonly { id: AiSettingsDoor; icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; tags: string }[] = [
    { id: 'memory', icon: 'bookmark-outline', title: vi ? 'Cá nhân hóa & ký ức' : 'Personalization & memory',
      detail: vi ? `${memoryNotes.length} ghi chú · ${memorySharing || settings.shareRequestedMemory && localMode==='direct' ? 'cho phép chia sẻ' : 'chỉ trên máy'}` : `${memoryNotes.length} notes · ${memorySharing || settings.shareRequestedMemory && localMode==='direct' ? 'sharing enabled' : 'device only'}`,
      tags: 'ghi nhớ trí nhớ thông tin cá nhân tên gọi profile cá nhân hóa remember token cửa sổ giới hạn context window thời gian mốc thời gian lịch sử ngày tháng ngữ cảnh context dates listening recall notes' },
    { id: 'privacy', icon: 'shield-checkmark-outline', title: vi ? 'Quyền & dữ liệu' : 'Permissions & data',
      detail: settings.consented ? (vi ? 'Đã xác nhận phạm vi chia sẻ' : 'Sharing permissions confirmed') : settings.chatConsented?(vi?'Đã cho phép Chat':'Chat allowed'):(vi ? 'Chưa xác nhận chia sẻ' : 'Sharing not confirmed'),
      tags: 'tên gọi hồ sơ nhớ qua các cuộc trò chuyện profile preferences web tavily tra cứu tìm kiếm đọc trang mạng bật tắt cho phép xác nhận quyền riêng tư thu hồi thư viện phát consent library playback revoke' },
    { id: 'connection', icon: 'link-outline', title: vi ? 'Kết nối & mô hình' : 'Connection & model',
      detail: savedEndpoint ? (vi ? 'Đã cấu hình endpoint' : 'Endpoint configured') : (vi ? 'Chưa có endpoint' : 'No endpoint yet'),
      tags: 'api khoá key headers gateway model mô hình provider miu linh vật streaming hiện dần hiệu ứng mascot animation thông số nâng cao nhiệt độ temperature top p top_p output token giới hạn seed penalty effort reasoning suy luận verbosity advanced parameters' },
    ...(djEntries?[{ id:'listening' as const, icon:'headset-outline' as const, title:vi?'DJ khi nghe':'DJ while listening',
      detail:policy.enabled?(snoozed?(vi?'Đang tạm nghỉ':'Snoozed'):(vi?'Gợi ý trong Hàng chờ · trên máy':'Queue suggestions · on this device')):
        (vi?'Gợi ý bài tiếp theo trên máy · Tắt':'On-device queue suggestions · Off'),
      tags:'bài kế tiếp gợi ý tự động hàng chờ tạm nghỉ miu local suggestions queue automatic listening dj'
    }]:[]),
    { id: 'behavior', icon: 'options-outline', title: vi ? 'Vai trò của DJ' : 'DJ roles',
      detail: vi ? `Vai trò mặc định · chờ ${appliedTimeoutSeconds} giây` : `Default role · ${appliedTimeoutSeconds}s timeout`,
      tags: 'vai trò roles phong cách cá tính thời hạn prompt nhiệt độ timeout temperature style instructions' },
    { id: 'data', icon: 'folder-outline', title: vi ? 'Quản lý dữ liệu' : 'Manage local data',
      detail: vi ? 'Xuất, kiểm tra hoặc xoá dữ liệu AI' : 'Export, inspect or erase AI data',
      tags: 'xoá xuất lưu trữ xóa dữ liệu hội thoại delete erase export reset' },
  ];
  const currentDoor = doors.find((item) => item.id === door);
  const matchingDoors = doors.filter(item => doorSearchKey(item.title + ' ' + item.detail + ' ' + item.tags).includes(doorSearchKey(doorSearch.trim())));
  const reviewLabel = settings.consented ? (vi ? 'Xem quyền chia sẻ' : 'Review sharing') : settings.chatConsented?(vi?'Tuỳ chỉnh chia sẻ':'Customize sharing'):(vi ? 'Xem và xác nhận' : 'Review and allow');
  const reviewOrConfigure = () => {
    if (!validEndpoint || recipientChanged) {
      navigate('connection');
      setStatus(vi ? 'Lưu địa chỉ endpoint hợp lệ trước khi xác nhận người nhận.' : 'Save a valid endpoint before confirming its recipient.'); return;
    }
    void openConsentDialog();
  };
  const localNotes = <View testID="settings-local-notes" style={styles.card}>
    <Text style={styles.cardTitle}>{vi?'Ghi chú trên máy':'Notes on this device'}</Text>
    <Text style={styles.helper}>{vi?'Bạn có thể sửa ghi chú ngay cả khi AI tắt. Quản lý ở đây không gửi dữ liệu cho nhà cung cấp.':'Manage your notes even when AI is off. Editing them here sends nothing to a provider.'}</Text>
    {memoryNotes.length === 0 ? <Text style={styles.helper}>{vi?'Chưa có ghi chú nào.':'No notes yet.'}</Text> : memoryNotes.map(note=>(
      <View key={note.id} style={styles.noteRow}>
        <Tap accessibilityRole="button" accessibilityLabel={(vi?'Sửa ghi chú: ':'Edit note: ')+note.text} disabled={noteBusy}
          onPress={()=>{setNoteDraft({base:note,text:note.text});setNoteMessage('');}} style={styles.heroCopy}>
          <Text style={styles.noteBody}>{note.text}</Text>
          <Text style={styles.helper}>{note.requestedFor?(vi?'Bạn nhờ nhớ · ':'Requested · '):note.autoLocalOnly?(vi?'Tự ghi · chỉ trên máy · ':'Auto-saved · device only · '):''}{describeAiDjMemoryDate(note,vi?'vi':'en')}</Text>
        </Tap>
        <Tap accessibilityRole="button" accessibilityLabel={(vi?'Xoá ghi chú: ':'Delete note: ')+note.text}
          disabled={noteBusy} onPress={()=>void applyLocalNote({kind:'remove',base:note})} style={styles.noteRemove}><Ionicons name="close" size={15} color={UI.text3}/></Tap>
      </View>
    ))}
    {noteDraft ? <>
      <TextInput testID="settings-local-note-text" accessibilityLabel={vi?'Nội dung ghi chú':'Note text'}
        style={styles.field} multiline maxLength={AI_DJ_MEMORY_MAX_NOTE_LENGTH} editable={!noteBusy}
        value={noteDraft.text} onChangeText={text=>setNoteDraft({...noteDraft,text})}/>
      <View style={styles.buttonRow}><ActionButton primary disabled={noteBusy || !noteDraft.text.trim() || (!!noteDraft.base && noteDraft.text===noteDraft.base.text)}
        onPress={saveLocalNote} label={vi?'Lưu ghi chú':'Save note'}/>
        <ActionButton disabled={noteBusy} onPress={()=>{setNoteDraft(null);setNoteMessage('');}} label={vi?'Huỷ':'Cancel'}/></View>
    </> : <ActionButton disabled={noteBusy} onPress={()=>{setNoteDraft({text:'',baseNotes:memoryNotes});setNoteMessage('');}} label={vi?'Thêm ghi chú':'Add note'}/>}
    {!!noteMessage && <Text accessibilityLiveRegion="polite" style={styles.helper}>{noteMessage}</Text>}
  </View>;
  if (loading) return <ActivityIndicator style={{ margin: 28 }} color={UI.gold} />;
  // While disabled only the switch and local data management remain reachable.
  if (!djEntries) return (
    <ScrollView ref={scrollRef} automaticallyAdjustKeyboardInsets contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <ToggleRow label={vi ? 'Cho phép tính năng AI' : 'Enable AI features'}
          testID="ai-settings-master" value={false}
          onChange={value => {setDoor(null); void toggleMaster(value);}} disabled={busy} />
        <Text style={styles.helper}>{vi?'Đang tắt. Các công cụ AI được ẩn trong ứng dụng.':'Off. AI tools are hidden throughout the app.'}</Text>
      </View>
      {errorCode ? <Text accessibilityLiveRegion="polite" style={styles.error}>{messageFor(errorCode, vi, errorStatus)}</Text> : null}
      {localNotes}
    </ScrollView>
  );

  return (
    <>
    <ScrollView key={routeRequest.seq+':'+(door??'hub')} ref={scrollRef} testID="ai-settings-scroll"
      automaticallyAdjustKeyboardInsets keyboardDismissMode={Platform.OS==='web'?'none':'on-drag'}
      onLayout={Platform.OS!=='web'?undefined:({nativeEvent})=>{
        const {layout,target:pane}=nativeEvent as typeof nativeEvent & {target:HTMLElement};
        // A keyboard can shorten the pane without moving the focused field.
        // Ignore rotation, expansion and fields the listener has scrolled past.
        const previous=paneSize.current; paneSize.current=layout;
        if(!previous||previous.width!==layout.width||previous.height<=layout.height)return;
        const field=document.activeElement;
        if(!field?.matches('input,textarea')||!pane.contains(field))return;
        const box=field.getBoundingClientRect(), frame=pane.getBoundingClientRect();
        if(box.top<frame.top||box.bottom>frame.top+previous.height)return;
        if(box.bottom>frame.bottom||!field.contains(document.elementFromPoint(box.left+box.width/2,box.bottom-2)))
          field.scrollIntoView({block:'center',inline:'nearest'});
      }}
      onScroll={door ? undefined : ({nativeEvent})=>{hubOffset.current=Math.max(0,nativeEvent.contentOffset.y);}}
      scrollEventThrottle={16} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {!currentDoor ? <View testID="ai-settings-hub"  style={styles.hub}>
        <View style={styles.hero}>
          <View style={styles.heroTop}>
            <View style={styles.heroIcon}><Ionicons name="sparkles-outline" size={22} color={UI.gold} /></View>
            <View style={styles.heroCopy}>
              <Text style={styles.heroTitle}>{vi ? 'AI & Quyền riêng tư' : 'AI & Privacy'}</Text>
              <Text style={styles.heroDescription}>{!djEntries ? (vi?'AI đang tắt':'AI is off') : !aiDjReady&&policy.enabled ? (vi?'DJ trên máy · Chat chưa thiết lập':'On-device DJ · Chat not set up') : aiDjReady ? (vi ? 'DJ đã sẵn sàng' : 'DJ ready') : (vi ? 'DJ chưa sẵn sàng' : 'DJ needs setup')}</Text>
            </View>
          </View>
          <Text style={styles.bodyShort}>{!djEntries ? (vi?'Không hiện DJ trong app. Bạn vẫn nghe nhạc và quản lý ghi chú trên máy như thường.':'DJ is hidden. Music and your local notes are still available.') : settings.chatConsented && !recipientChanged
            ? (vi ? 'Đã cho phép yêu cầu. Bạn có thể đổi quyền bất cứ lúc nào.' : 'Requests allowed. You can change permissions at any time.')
            : (vi ? 'Chọn endpoint và kiểm tra dữ liệu trước khi chia sẻ.' : 'Choose your endpoint and review what is shared.')}</Text>
          <ActionButton disabled={busy} label={djEntries ? reviewLabel : (vi?'Tuỳ chỉnh bật AI':'AI enablement settings')} onPress={djEntries ? reviewOrConfigure : ()=>navigate('privacy')} primary />
        </View>
        <View style={styles.doorHeading}>
          <Text style={styles.headingText}>{vi ? 'Tuỳ chỉnh AI DJ' : 'Customize AI DJ'}</Text>
          <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Tìm cài đặt AI' : 'Search AI settings'} accessibilityState={{ expanded: searchOpen }}
            style={styles.searchButton} onPress={() => { setSearchOpen(!searchOpen); setDoorSearch(''); }}>
            <Ionicons name={searchOpen ? 'close' : 'search-outline'} size={19} color={UI.gold} />
          </Tap>
        </View>
        {searchOpen ? <TextInput ref={searchInput} value={doorSearch} onChangeText={setDoorSearch} style={styles.field}
          accessibilityLabel={vi ? 'Từ khoá cài đặt AI' : 'AI settings search terms'} placeholder={vi ? 'Tìm ghi nhớ, mốc thời gian…' : 'Find notes, dates…'} placeholderTextColor={UI.text3} /> : null}
        <View style={styles.doorList}>{matchingDoors.map((item) => (
          <Tap key={item.id} ref={node=>{rows.current[item.id]=node;}} testID={'ai-settings-door-' + item.id} accessibilityRole="button" accessibilityLabel={item.title}
            accessibilityHint={item.detail} style={styles.doorRow} onPress={() => navigate(item.id)}>
            <View style={styles.doorIcon}><Ionicons name={item.icon} size={19} color={UI.gold} /></View>
            <View style={styles.heroCopy}><Text style={styles.doorTitle}>{item.title}</Text><Text style={styles.helper}>{item.detail}</Text></View>
            <Ionicons name="chevron-forward" size={17} color={UI.text3} />
          </Tap>
        ))}{showScheduleDoor && <Tap accessibilityRole="button" testID="ai-settings-schedule-door"
          accessibilityLabel={vi?'Lịch DJ':'DJ schedules'} style={styles.doorRow} onPress={()=>void withAiDjEntry(()=>setSchedulePage('list'))}>
          <View style={styles.doorIcon}><Ionicons name="calendar-outline" size={19} color={UI.gold}/></View>
          <View style={styles.heroCopy}><Text style={styles.doorTitle}>{vi?'Lịch DJ':'DJ schedules'}</Text>
            <Text style={styles.helper}>{vi?'Hẹn tác vụ, chỉnh yêu cầu và xem kết quả':'Schedule tasks, edit requests and view results'}</Text></View>
          <Ionicons name="chevron-forward" size={17} color={UI.text3}/></Tap>}</View>
        {!matchingDoors.length && !showScheduleDoor ? <Text style={styles.helper}>{vi ? 'Không có mục phù hợp.' : 'No matching settings.'}</Text> : null}
      </View> : <View testID={'ai-settings-detail-' + currentDoor.id} style={styles.detailHeader}>
        <View style={styles.detailHeading}>
          <Text accessibilityRole="header" style={styles.heroTitle}>{currentDoor.title}</Text>
          <Tap ref={detailBack} testID="ai-settings-detail-back" accessibilityRole="button" accessibilityLabel={vi ? 'Quay lại các cài đặt AI' : 'Back to AI settings'}
            style={styles.detailBack} onPress={() => navigate(null)}><Ionicons name="grid-outline" size={16} color={UI.gold}/><Text style={styles.link}>{vi ? 'Tất cả' : 'All settings'}</Text></Tap>
        </View>
        {door !== 'listening' && door !== 'privacy' && !settings.chatConsented && (door !== 'connection' || (validEndpoint && !recipientChanged)) ? <ActionButton label={reviewLabel} onPress={reviewOrConfigure} disabled={busy} /> : null}
      </View>}
      {status ? <Text accessibilityLiveRegion="polite" style={styles.success}>{status}</Text> : null}
      {errorCode ? <Text accessibilityLiveRegion="polite" style={styles.error}>{messageFor(errorCode, vi, errorStatus)}</Text> : null}

      {door==='listening'&&djEntries&&<View style={styles.card} testID="listening-dj-settings">
        <ToggleRow label={vi?'Gợi ý bài tiếp theo':'Suggest what to play next'} testID="listening-dj-toggle"
          value={policy.enabled} disabled={!listening.allowed||listening.pending}
          onChange={enabled=>void changeListeningSettings({enabled,pauseUntil:0},policy)}/>
        <Text style={styles.helper}>{vi?
          'Khi sắp hết nhạc, DJ gợi ý tối đa 3 bài từ bản tải và tệp trên máy. Chạm Hàng chờ để xem. Chỉ thêm bài bạn chọn.':
          'Near the end of the queue, DJ suggests up to 3 downloads or local files. Open Queue to review. Only your picks are added.'}</Text>
        <Text style={styles.helper}>{vi?
          'Không gửi dữ liệu đi. Tạm nghỉ khi ra khỏi app, hẹn giờ ngủ, trộn bài, lặp lại hoặc mở phiên DJ khác.':
          'No data is sent. Pauses when you leave the app, set a sleep timer, shuffle, repeat or start a manual DJ session.'}</Text>
        {!listening.allowed&&!listening.pending&&!listening.failed&&<ActionButton
          label={vi?'Bật AI DJ trong Quyền & dữ liệu':'Enable AI DJ in Permissions & data'}
          onPress={()=>navigate('privacy')}/>}
        {policy.enabled&&<>
          <Text style={styles.heading}>{vi?'Khoảng cách giữa các gợi ý':'Time between suggestions'}</Text>
          <View style={styles.modeRow}>
            {([0,5,15,30] as const).map(interval=><ModePill key={interval} selected={policy.interval===interval}
              label={interval?interval+(vi?' phút':' min'):(vi?'Mỗi bài':'Each song')}
              onPress={()=>{if(interval!==policy.interval)void changeListeningSettings({interval},policy);}}/>)}
          </View>
          <ToggleRow label={vi?'Dựa thêm vào gu nghe':'Use listening habits too'} testID="listening-dj-history"
            value={policy.history} disabled={listening.pending}
            onChange={history=>void changeListeningSettings({history},policy)}/>
          <Text style={styles.helper}>{vi?'Ưu tiên nhạc bạn thích và tránh bài vừa nghe. Chỉ dùng lượt thích và lịch sử trên máy.':
            'Favor your likes and avoid recent repeats. Uses likes and listening history on this device only.'}</Text>
          {snoozed&&<Text style={styles.helper}>{(vi?'Nghỉ đến ':'Paused until ')+new Date(policy.pauseUntil).toLocaleTimeString(
            vi?'vi-VN':'en-US',{hour:'2-digit',minute:'2-digit'})}</Text>}
          <View style={styles.buttonRow}>
            <ActionButton disabled={listening.pending} label={snoozed?(vi?'Tiếp tục gợi ý':'Resume suggestions'):(vi?'Tạm nghỉ 1 giờ':'Snooze for 1 hour')}
              onPress={()=>void changeListeningSettings({pauseUntil:snoozed?0:Date.now()+3600000},policy)}/>
          </View>
        </>}
        {listening.failed&&<Text style={styles.error} accessibilityLiveRegion="polite">{vi?
          'Chưa xác nhận được cài đặt. Mở lại để kiểm tra trước khi thử lại.':
          'Could not confirm this setting. Reopen to check before trying again.'}</Text>}
      </View>}

      {door === 'connection' ? (
      <View style={styles.card}>
      <Text style={styles.heading}>{vi ? 'Provider tương thích OpenAI' : 'OpenAI-compatible provider'}</Text>
      <Text style={styles.helper}>{vi ? 'Chọn Responses API hoặc Chat Completions; tải danh sách model dùng /models theo kiểu OpenAI-compatible.' : 'Choose the Responses API or Chat Completions; model discovery uses the OpenAI-compatible /models endpoint.'}</Text>
      <Field label={vi ? 'Tên hiển thị' : 'Display name'} value={providerLabel} onChangeText={v=>editConnection(()=>setProviderLabel(v))} placeholder="My AI" />
      <Field label={vi ? 'API base URL' : 'API base URL'} value={endpoint} onChangeText={(value) => {
        if(value===endpoint)return;
        editConnection(()=>{
          if(validateCustomEndpoint(value,allowInsecureHttp)!==validateCustomEndpoint(endpoint,allowInsecureHttp)){
            setApiKeyDraft('');setClearKey(false);setRequestSummary(false);setCompatibilityMode(false);setStreamingOverride(undefined);setCompactTools(false);
            setHeaderDrafts(rows=>rows.map(h=>({...h,value:''})));
          }
          setEndpoint(value);
        });
      }} placeholder="https://api.example.com/v1" autoCapitalize="none" keyboardType="url" />
      {recipientChanged && savedEndpoint ? <Text style={styles.warning}>{vi ? 'Endpoint mới không được dùng khoá hoặc giá trị header cũ. Nhập lại nếu cần; lưu endpoint sẽ xoá thông tin xác thực cũ.' : 'The new endpoint cannot use the previous key or secret headers. Enter new values if needed; saving clears the old credentials.'}</Text> : null}
      {endpoint.trim() && !validEndpoint ? <Text style={styles.error}>{vi ? 'URL không hợp lệ. Dùng HTTPS; không nhập query, fragment hay username/password.' : 'Invalid URL. Use HTTPS; do not include query, fragment, username, or password.'}</Text> : null}
      <Text style={styles.heading}>{vi ? 'Định dạng API tạo nội dung' : 'Generation API format'}</Text>
      <View style={styles.modeRow}>
        <ModePill selected={apiFormat === 'chat_completions'} label="Chat Completions" onPress={() => editConnection(()=>setApiFormat('chat_completions'),true)} />
        <ModePill selected={apiFormat === 'responses'} label="Responses" onPress={() => editConnection(()=>setApiFormat('responses'),true)} />
      </View>
      <ToggleRow testID="ai-provider-streaming" label={vi?'Hiện dần câu trả lời (Streaming)':'Stream replies'}
        value={streamingEnabled} disabled={busy} onChange={v=>editConnection(()=>setStreamingOverride(v),true)}/>
      <Text style={styles.helper}>{streamingEnabled
        ? (vi?'Hiển thị khi DJ đang trả lời.':'Show the reply as it arrives.')
        : (vi?'Nhận trọn câu trả lời một lần. DJ vẫn dùng được công cụ.':'Receive the complete reply at once. Tools stay available.')}</Text>
      <ToggleRow testID="dj-mascot" label={vi?'Miu · Linh vật DJ':'Miu · DJ companion'}
        value={appearance.mascot} disabled={!appearance.ready||appearance.saving} onChange={mascot=>void setDjAppearance({mascot})}/>
      <ToggleRow testID="dj-progressive-reveal" label={vi?'Hiện dần khi đã nhận đủ':'Reveal complete replies gradually'}
        value={appearance.reveal} disabled={!appearance.ready||appearance.saving} onChange={reveal=>void setDjAppearance({reveal})}/>
      <Text style={styles.helper}>{vi?'Nếu máy chủ gửi cả câu một lần, có thể cho chữ hiện theo nhịp Miu hoặc bấm Hiện ngay. Chỉ đổi cách hiển thị trên máy. Khi giảm chuyển động, chữ hiện ngay.':'When the server sends one complete reply, reveal it in time with Miu or tap Show now. Display only. Reduced motion shows the full answer immediately.'}</Text>
      {appearance.failed&&<Text style={styles.error}>{vi?'Không lưu hoặc đọc được tuỳ chọn hiển thị trên máy.':'Could not read or save local appearance settings.'}</Text>}
      <ToggleRow testID="ai-provider-compatibility" label={vi?'Chế độ tương thích':'Compatibility mode'}
        value={compatibilityMode} disabled={busy} onChange={v=>editConnection(()=>setCompatibilityMode(v),true)}/>
      <Text style={styles.helper}>{vi?'Theo nhiệt độ của model và tắt Streaming nếu chưa tùy chỉnh riêng.':'Model default temperature and no streaming unless explicitly customized.'}</Text>
      <ToggleRow testID="ai-provider-compact-tools" label={vi?'Gửi công cụ dạng gọn':'Compact tool requests'}
        value={compactTools} disabled={busy} onChange={v=>editConnection(()=>setCompactTools(v),true)}/>
      <Text style={styles.helper}>{vi?'Thử khi Chat thường gặp lỗi nhưng “Chỉ dùng tin này” vẫn chạy. Giữ nguyên công cụ và kiểm tra quyền trên máy.':'If regular Chat fails, try this setting. Tools and local permission checks stay in place.'}</Text>
      {apiFormat==='responses'&&streamingEnabled&&<View>
        <Tap accessibilityRole="button" accessibilityState={{expanded:responseOptionsOpen}} aria-expanded={responseOptionsOpen}
          onPress={()=>setResponseOptionsOpen(v=>!v)}><Text style={styles.link}>{vi?'Tùy chọn Responses':'Responses options'} {responseOptionsOpen?'▴':'▾'}</Text></Tap>
        {responseOptionsOpen&&<View style={styles.advancedBox}>
          <ToggleRow testID="ai-provider-public-summary" label={vi?'Yêu cầu tóm tắt trong Chat':'Request summaries in Chat'} value={requestSummary} disabled={busy} onChange={v=>{if(!savingConnection.current)setRequestSummary(v);}}/>
          <Text style={styles.helper}>{vi?'Chỉ hiển thị tóm tắt do model cung cấp, không phải lời đáp hay hành động đã làm. Nếu endpoint không hỗ trợ, hãy tắt rồi gửi lại.':'Shows model-provided summaries, not answers or completed actions. If unsupported, turn this off before sending again.'}</Text>
        </View>}
      </View>}
      <Text style={styles.helper}>{vi ? `Yêu cầu gọi ${apiFormat === 'responses' ? '/responses' : '/chat/completions'} trên API base URL đã nhập; tải model gọi /models.` : `Generation uses ${apiFormat === 'responses' ? '/responses' : '/chat/completions'} on the configured API base URL; model discovery uses /models.`}</Text>
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowTitle}>{vi ? 'Cho phép HTTP không mã hoá' : 'Allow unencrypted HTTP'}</Text>
          <Text style={styles.helper}>{vi ? 'Chỉ bật cho endpoint tin cậy trong mạng riêng. API key có thể bị đọc trên đường truyền.' : 'Only for a trusted private-network endpoint. The API key may be readable in transit.'}</Text>
        </View>
        <Switch value={allowInsecureHttp} onValueChange={v=>editConnection(()=>setAllowInsecureHttp(v))} trackColor={{ false: UI.fg(0.16), true: UI.gold }} />
      </View>
      <Field
        label={vi ? 'API key (lưu riêng, không xuất cùng cài đặt)' : 'API key (stored separately; excluded from settings export)'}
        value={apiKeyDraft}
        onChangeText={v=>editConnection(()=>setApiKeyDraft(v))}
        placeholder={apiKeyConfigured && !recipientChanged ? (vi ? 'Đã lưu khoá · nhập để thay thế' : 'Key saved · enter to replace') : (vi ? 'Tuỳ chọn với endpoint không yêu cầu khoá' : 'Optional for endpoints without authentication')}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
      />
      {!aiApiKeyStore.persistentSecurely ? <Text style={styles.warning}>{vi ? 'Trên web, API key và giá trị header chỉ giữ trong bộ nhớ đến khi tải lại trang; không lưu vào localStorage.' : 'On web, API keys and header values stay in memory until reload; they are never stored in localStorage.'}</Text> : null}
      {apiKeyConfigured && !recipientChanged ? (
        <View style={styles.keyActions}>
          <Text style={styles.helper}>{vi ? 'Đã có API key trong kho bảo mật.' : 'An API key is present in secure storage.'}</Text>
          <Tap onPress={() => editConnection(()=>setClearKey(value=>!value))} accessibilityRole="button" accessibilityState={{ selected: clearKey }}>
            <Text style={[styles.link, clearKey && styles.error]}>{clearKey ? vi ? 'Huỷ xoá khoá' : 'Keep key' : vi ? 'Xoá khoá đã lưu' : 'Remove saved key'}</Text>
          </Tap>
        </View>
      ) : null}

      <Text style={styles.heading}>{vi ? 'Header yêu cầu tuỳ chỉnh' : 'Custom request headers'}</Text>
      <Text style={styles.helper}>{vi ? 'Header name/value sẽ gửi tới endpoint cả khi tải model lẫn tạo intent. Giá trị được lưu riêng trong kho bảo mật, không xuất cùng cài đặt. Nếu thêm Authorization, header này sẽ thay Bearer token từ trường API key.' : 'Header names and values are sent to this endpoint for model discovery and generation. Values stay in secure storage and are excluded from settings export. A custom Authorization header takes precedence over the API-key Bearer header.'}</Text>
      {headerDrafts.map((header) => {
        const saved = !recipientChanged && storedHeaderSecrets.some((entry) => entry.name.toLowerCase() === header.name.trim().toLowerCase());
        return <View key={header.id} style={styles.headerLine}>
          <View style={styles.headerField}>
            <Text style={styles.fieldLabel}>{vi ? 'Tên header' : 'Header name'}</Text>
            <TextInput value={header.name} onChangeText={name=>editConnection(()=>setHeaderDrafts(rows=>rows.map(row=>row.id===header.id?{...row,name}:row)))} placeholder="x-api-key" autoCapitalize="none" autoCorrect={false} style={styles.field} accessibilityLabel={vi ? 'Tên header tuỳ chỉnh' : 'Custom header name'} />
          </View>
          <View style={styles.headerField}>
            <Text style={styles.fieldLabel}>{vi ? 'Giá trị bí mật' : 'Secret value'}</Text>
            <TextInput value={header.value} onChangeText={value=>editConnection(()=>setHeaderDrafts(rows=>rows.map(row=>row.id===header.id?{...row,value}:row)))} placeholder={saved ? (vi ? 'Đã lưu · nhập để thay' : 'Saved · enter to replace') : 'value'} secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.field} accessibilityLabel={vi ? 'Giá trị bí mật của header' : 'Custom header secret value'} />
          </View>
          <Tap onPress={()=>editConnection(()=>setHeaderDrafts(rows=>rows.filter(row=>row.id!==header.id)))} style={styles.headerRemove} accessibilityRole="button" accessibilityLabel={vi ? 'Xoá header' : 'Remove header'}><Ionicons name="close" size={18} color={UI.text2} /></Tap>
        </View>;
      })}
      {headerResolution.error ? <Text style={styles.error}>{messageFor(headerResolution.error, vi)}</Text> : null}
      <View style={styles.buttonRow}><ActionButton disabled={headerDrafts.length >= 10} label={vi ? 'Thêm header' : 'Add header'} onPress={()=>editConnection(()=>setHeaderDrafts(rows=>[...rows,makeHeaderDraft()]))} /></View>

      <Text style={styles.heading}>{vi ? 'Chọn model' : 'Select a model'}</Text>
      <View style={styles.modeRow}>
        <ModePill selected={modelMode === 'manual'} label={vi ? 'Nhập thủ công' : 'Manual'} onPress={()=>{if(!savingConnection.current){++modelChoiceEpoch.current;setModelMode('manual');}}} />
        <ModePill selected={modelMode === 'auto'} label={vi ? 'Tải tự động' : 'Auto-fetch'} onPress={()=>{if(!savingConnection.current){++modelChoiceEpoch.current;setModelMode('auto');}}} />
      </View>
      <Field label={modelMode === 'auto' ? (vi ? 'Model đã chọn' : 'Selected model') : (vi ? 'Model ID' : 'Model ID')} value={modelId} onChangeText={v=>{if(!savingConnection.current){++modelChoiceEpoch.current;manualSelection.current=true;setModelId(v);}}} placeholder={vi ? 'vd. gpt-4o-mini hoặc qwen3:8b' : 'e.g. gpt-4o-mini or qwen3:8b'} autoCapitalize="none" />
      {modelMode === 'auto' && models.length > 0 ? (
        <View style={styles.modelList}>
          {models.slice(0, 30).map((model) => (
            <Tap key={model.id} onPress={()=>{if(!savingConnection.current){++modelChoiceEpoch.current;manualSelection.current=false;setModelId(model.id);}}} style={[styles.modelChip, modelId === model.id && styles.selectedChip]} accessibilityRole="radio" aria-checked={modelId===model.id} accessibilityState={{checked:modelId===model.id,selected:modelId===model.id}}>
              <Text numberOfLines={1} style={[styles.modelText, modelId === model.id && { color: UI.gold }]}>{model.label} · {model.id}</Text>
            </Tap>
          ))}
        </View>
      ) : null}
      {!!model&&!isAiModelId(model)&&<Text style={styles.error}>{vi?'Kiểm tra Model ID: tối đa 120 ký tự, không chứa khoảng trắng.':'Check the Model ID: up to 120 characters, no spaces.'}</Text>}
      <DjGenerationControls vi={vi} busy={busy} model={profileKey?.modelId??''} format={apiFormat}
        draft={draft} options={options} error={parameterError} dirty={dirty}
        isNewEndpoint={recipientChanged&&!!savedConnection?.generation} compatibility={compatibilityMode}
        context={savedContext} timeout={appliedTimeoutSeconds}
        onChange={value=>{if(!savingConnection.current&&profileKey){setEdit({owner,draft:value});setStatus('');setErrorCode(undefined);}}}
        onRevert={()=>{setEdit(undefined);setStatus('');setErrorCode(undefined);}}
        onBudget={target=>{if(target==='memory')setAdvancedOpen(true);else setBehaviorAdvancedOpen(true);navigate(target);}}/>
      <View style={styles.buttonRow}>
        <ActionButton
          disabled={busy}
          label={vi ? 'Kiểm tra & tải model' : 'Check & load models'}
          onPress={() => {
            // A blank endpoint is the most common state of this card, and a disabled button with no
            // explanation is where people stop. Say what is missing instead of refusing silently.
            if (!endpoint.trim()) { setErrorCode('endpoint_missing'); return; }
            if (!validEndpoint) { setErrorCode('invalid_endpoint'); return; }
            void fetchModels();
          }}
        />
        <ActionButton disabled={busy || !readyToSave} label={vi ? 'Lưu cấu hình' : 'Save config'} onPress={() => void save()} primary />
      </View>
      {checkResult ? (
        <View style={checkResult.ok ? styles.checkOk : styles.checkFail}>
          <Ionicons
            name={checkResult.ok ? 'checkmark-circle-outline' : 'alert-circle-outline'}
            size={16}
            color={checkResult.ok ? '#62C697' : '#E9B861'}
          />
          <Text style={styles.checkText}>
            {checkResult.ok
              ? `${vi ? 'Kết nối được' : 'Connected'} · ${checkResult.latencyMs} ms · ${checkResult.modelCount} model\n${checkResult.note}`
              : `${messageFor(checkResult.code, vi, checkResult.status)} · ${checkResult.latencyMs} ms`}
          </Text>
        </View>
      ) : null}
      {busy ? <ActivityIndicator style={{ margin: 8 }} color={UI.gold} /> : null}
      </View>) : null}

      {door==='memory' && <View style={styles.card} testID="dj-local-memory-modes">
        <Text style={styles.cardTitle}>{vi?'DJ ghi nhớ thế nào?':'How should the DJ remember?'}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={vi?'Ghi nhớ trên máy':'On-device memory'} style={styles.modeRow}>
          {(['off','review','direct'] as const).map((mode,i)=><Tap key={mode} testID={'dj-memory-mode-'+mode}
            accessibilityRole="radio" aria-checked={localMode===mode} accessibilityState={{checked:localMode===mode,disabled:reviewBusy}}
            disabled={reviewBusy} onPress={()=>void chooseMemoryMode(mode)} style={[styles.modePill,{minHeight:44,justifyContent:'center'},localMode===mode&&styles.selectedChip]}>
            <Text style={[styles.modeText,localMode===mode&&{color:UI.gold}]}>{(vi?['Tắt','Duyệt trước','Tự ghi nhớ']:['Off','Review first','Auto-remember'])[i]}</Text>
          </Tap>)}
        </View>
        <Text style={styles.helper}>{localMode==='direct'?(vi?'DJ tự lưu điều hữu ích trên máy, như sở thích lâu dài bạn chia sẻ, không cần nói “hãy nhớ”. Bạn có thể hoàn tác trong Chat hoặc sửa, xoá ghi chú bên dưới.':'The DJ can save lasting preferences you share without waiting for “remember this.” Undo in Chat, or edit and delete saved notes below.'):localMode==='review'?(vi?'DJ có thể đề nghị một ghi chú. Chỉ lưu khi bạn chọn Lưu.':'The DJ may offer a note. Nothing is saved until you choose Save.'):(vi?'DJ không tự đề nghị hoặc lưu ghi chú. Bạn vẫn có thể tự viết ở bên dưới.':'The DJ will not offer or save notes on its own. You can still write your own below.')}</Text>
        <Text style={styles.helper}>{vi?'Ghi chú nằm trên máy. Đổi cách ghi nhớ không bật chia sẻ.':'Notes are stored on this device. Changing this option never turns on sharing.'}</Text>
        {localMode==='direct'&&<Tap accessibilityRole="button" style={styles.secondaryLink} onPress={()=>navigate('privacy')}>
          <Text style={styles.link}>{vi?'Nhớ qua các cuộc trò chuyện':'Remember across chats'} · {settings.shareRequestedMemory?(vi?'Đang bật':'On'):(vi?'Chọn trong Quyền chia sẻ':'Set in Sharing')}</Text>
        </Tap>}
        {!!modeHint&&<View style={styles.buttonRow}><Text accessibilityLiveRegion="polite" style={styles.helper}>{modeHint}</Text>
          {modeUndo&&<ActionButton disabled={reviewBusy} label={vi?'Hoàn tác thay đổi':'Undo change'} onPress={()=>void chooseMemoryMode(modeUndo.mode,true)}/>}</View>}
      </View>}
      {door === 'memory' ? localNotes : null}
      {door === 'memory' ? <View style={styles.card}>
        <Text style={styles.cardTitle}>{vi ? 'Ngữ cảnh gửi cho Chat' : 'Context sent to Chat'}</Text>
        {/*
          One question, two answers. This card used to be five numbers — window, reserved tokens,
          characters per token, maximum turns, plus a save button — for a decision that is really
          "does your endpoint have a big window or not". The numbers still exist and are still
          bounded; they are just chosen for you, and the advanced escape hatch is one row below for
          anybody who actually knows their model.
        */}
        <View style={styles.modeRow}>
          <ModePill
            selected={contextSize === 'standard'}
            label={vi ? 'Vừa phải · mặc định' : 'Standard · default'}
            onPress={() => void chooseContextSize('standard')}
          />
          <ModePill
            selected={contextSize === 'big'}
            label={vi ? 'Ngữ cảnh dài' : 'Long context'}
            onPress={() => void chooseContextSize('big')}
          />
        </View>
        <Text style={styles.helper}>
          {vi
            ? `${contextSize === 'custom' ? 'Tùy chỉnh · ' : ''}${savedContext.contextWindowTokens} token ước tính · tối đa ${savedContext.maxHistoryTurns} lượt đã được phép gửi.`
            : `${contextSize === 'custom' ? 'Custom · ' : ''}${savedContext.contextWindowTokens} estimated tokens · up to ${savedContext.maxHistoryTurns} eligible messages.`}
        </Text>
        <Text style={styles.helper}>{vi
          ? 'Áp dụng khi gửi Chat, không xóa lịch sử trên máy và không tăng giới hạn thật của model.'
          : 'Applies when you send a Chat message. It neither erases local history nor increases the model’s own limit.'}</Text>
        {contextStatus ? <Text accessibilityLiveRegion="polite" style={styles.helper}>{contextStatus}</Text> : null}

        <Tap
          onPress={() => setAdvancedOpen((open) => !open)}
          style={styles.secondaryLink}
          accessibilityRole="button"
          accessibilityState={{ expanded: advancedOpen }}
        >
          <Text style={styles.link}>{advancedOpen ? (vi ? 'Ẩn tuỳ chỉnh nâng cao' : 'Hide advanced') : (vi ? 'Tuỳ chỉnh nâng cao' : 'Advanced options')}</Text>
        </Tap>
        {advancedOpen ? (
          <View style={styles.advancedBox}>
            <Text style={styles.fieldLabel}>{vi ? 'Cửa sổ ngữ cảnh (token ước tính)' : 'Context window (estimated tokens)'}</Text>
            <TextInput testID="ai-chat-context-window" accessibilityLabel={vi ? 'Cửa sổ ngữ cảnh (token)' : 'Context window (tokens)'}
              keyboardType="number-pad" editable={!savingContext} style={[styles.field, contextFields.error === 'window' && styles.invalidField]}
              value={windowDraft} onChangeText={t => { setWindowDraft(t); setContextStatus(''); }} />
            <Text style={styles.helper}>{vi
              ? `Nhập ${CONTEXT_WINDOW_MIN}–${CONTEXT_WINDOW_MAX} theo thông số model. Lượt cũ nhất được lược trước.`
              : `Enter ${CONTEXT_WINDOW_MIN}–${CONTEXT_WINDOW_MAX} based on your model. Older messages are omitted first.`}</Text>
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{vi ? 'Chừa cho câu trả lời' : 'Reserve for reply'}</Text>
                <TextInput testID="ai-chat-context-reserve" value={reserveDraft} onChangeText={t => { setReserveDraft(t); setContextStatus(''); }}
                  keyboardType="number-pad" editable={!savingContext} style={[styles.field, contextFields.error === 'reserve' && styles.invalidField]}
                  accessibilityLabel={vi ? 'Token chừa cho câu trả lời' : 'Tokens reserved for the answer'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{vi ? 'Lượt cũ tối đa' : 'Prior messages'}</Text>
                <TextInput testID="ai-chat-context-turns" value={turnsDraft} onChangeText={t => { setTurnsDraft(t); setContextStatus(''); }}
                  keyboardType="number-pad" editable={!savingContext} style={[styles.field, contextFields.error === 'turns' && styles.invalidField]}
                  accessibilityLabel={vi ? 'Số lượt hội thoại tối đa' : 'Maximum conversation turns'} />
              </View>
            </View>
            {contextFields.error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{contextFields.error === 'window'
              ? (vi ? 'Nhập số token nguyên từ 1024 đến 2000000.' : 'Enter a whole token count from 1024 to 2000000.')
              : contextFields.error === 'reserve'
              ? (vi ? 'Chừa ít nhất 16 token và không quá nửa cửa sổ.' : 'Reserve at least 16 tokens and no more than half the window.')
              : (vi ? 'Nhập từ 0 đến 40 lượt cũ; 0 là không gửi lịch sử.' : 'Enter 0 to 40 prior messages; 0 sends no history.')}</Text>
              : <Text style={styles.helper}>{vi
                ? `Còn khoảng ${contextFields.value.contextWindowTokens - contextFields.value.reserveForOutputTokens} token cho yêu cầu. 0 lượt cũ = không gửi lịch sử.`
                : `About ${contextFields.value.contextWindowTokens - contextFields.value.reserveForOutputTokens} tokens remain for the request. 0 prior messages sends no history.`}</Text>}
            <View style={styles.buttonRow}>
              <ActionButton disabled={savingContext || !contextFields.value || !contextUnsaved} label={vi ? 'Lưu ngữ cảnh' : 'Save context'}
                onPress={() => { if (contextFields.value) void persistContext(contextFields.value); }} primary />
            </View>
          </View>
        ) : null}

        <View style={styles.divider} />
        <ToggleRow
          label={vi ? 'Ghi chú DJ được nhớ và gửi đi' : 'Notes the DJ keeps and sends'}
          value={memorySharing}
          onChange={(value) => void toggleMemorySharing(value)}
          disabled={!settings.masterEnabled}
        />
        <Text style={styles.helper}>
          {vi
            ? 'Chỉ chia sẻ các ghi chú bạn viết hoặc duyệt. Điều bạn nhờ DJ nhớ có lựa chọn riêng trong Quyền chia sẻ.'
            : 'Only notes you write or review. Explicitly requested memories have a separate option in Sharing.'}
        </Text>
        <View style={styles.divider} />
        <Text style={styles.fieldLabel}>{vi ? 'Nhớ lại theo ngày' : 'Recall by date'}</Text>
        <Text style={styles.helper}>{vi
          ? `Ngày lưu ghi chú không phải ngày bạn nghe nhạc. Tra lịch nghe một ngày cụ thể: ${settings.shareRecall && settings.chatConsented ? 'đã cho phép' : 'chưa cho phép'}. Chỉ trả về mục có trên máy.`
          : `A note’s save date is not a listening date. Looking up music on a particular day is ${settings.shareRecall && settings.chatConsented ? 'allowed' : 'not allowed'}. Only on-device records count.`}</Text>
        <ActionButton label={vi ? 'Quản lý quyền nhớ lại theo ngày' : 'Manage dated-recall permission'} onPress={reviewOrConfigure} />
      </View> : null}

      {door === 'behavior' ? <View style={styles.card}>
        <AiDjConversationMode vi={vi}/>
        <View style={styles.divider}/>
        <Text style={styles.cardTitle}>{vi ? 'Thời gian chờ và mô hình' : 'Timeout & model'}</Text>
        {/*
          This card used to open with a 4,000-character system prompt and 30 seconds of timeout as
          editable text. Neither is a decision a person has: a prompt is a thing you write when you
          have something to say, and a timeout is only interesting when a request hangs. Both moved
          behind "Advanced", and the two questions that *are* decisions — how long to wait on a slow
          network, and how predictable the answers should be — are now pills with words on them.
        */}
        <Text style={styles.fieldLabel}>{vi ? 'Chờ tối đa' : 'Wait up to'}</Text>
        <View style={styles.modeRow}>
          {TIMEOUT_CHOICES.map((choice) => (
            <ModePill
              key={choice.seconds}
              selected={validTimeout && timeoutSeconds === choice.seconds}
              label={vi ? choice.vi : choice.en}
              onPress={() => { applyTimeoutChoice(choice.seconds); }}
            />
          ))}
        </View>
        <Text style={styles.helper}>
          {vi
            ? `Chat chờ ${effectiveDraftSeconds} giây nếu AI không phản hồi thêm. Mỗi công cụ có thời hạn riêng. Một lượt tối đa 1 giờ. Trình mô tả mix tính theo bước.`
            : `Chat waits ${effectiveDraftSeconds}s without new output. Tools have separate timeouts. One hour per turn at most. Mix Composer: per AI step.`}
        </Text>

        <Text style={styles.fieldLabel}>{vi ? 'Cách diễn đạt' : 'Wording'}</Text>
        {(hasProfile||savedConnection?.compatibilityMode)&&<Text style={styles.warning}>{vi?
          'Model hiện tại đang dùng thông số riêng hoặc Chế độ tương thích. Mức nhiệt bên dưới không áp dụng cho model này.':
          'This model uses custom parameters or Compatibility mode. The temperature preset below will not apply to it.'}</Text>}
        <View style={styles.modeRow}>
          <ModePill
            selected={temperature <= 0.35}
            label={vi ? 'Ổn định' : 'Steady'}
            onPress={() => { setTemperature(0.2); setBehaviorDirty(true); }}
          />
          <ModePill
            selected={temperature > 0.35 && temperature <= 0.7}
            label={vi ? 'Cân bằng' : 'Balanced'}
            onPress={() => { setTemperature(0.5); setBehaviorDirty(true); }}
          />
          <ModePill
            selected={temperature > 0.7}
            label={vi ? 'Phóng khoáng' : 'Loose'}
            onPress={() => { setTemperature(0.9); setBehaviorDirty(true); }}
          />
        </View>
        <Text style={styles.helper}>
          {vi
            ? 'Cùng một câu hỏi, ổn định = trả lời giống nhau hơn; phóng khoáng = cách diễn đạt khác nhau hơn. Một số model bỏ qua mục này.'
            : 'Same question, steady gives more repeatable answers, loose gives more variety. Some models ignore this.'}
        </Text>

        <Tap
          onPress={() => setBehaviorAdvancedOpen((open) => !open)}
          style={styles.secondaryLink}
          accessibilityRole="button"
          aria-expanded={behaviorAdvancedOpen} accessibilityState={{ expanded: behaviorAdvancedOpen }}
        >
          <Text style={styles.link}>
            {behaviorAdvancedOpen
              ? (vi ? 'Ẩn câu lệnh & thời hạn' : 'Hide prompt & timeout')
              : (vi ? 'Câu lệnh riêng & thời hạn tuỳ chỉnh' : 'Custom prompt & exact timeout')}
          </Text>
        </Tap>
        {behaviorAdvancedOpen ? (
          <View style={styles.advancedBox}>
            <Text style={styles.fieldLabel}>{vi ? 'Câu lệnh cho bước phân tích' : 'Instruction for intent analysis'}</Text>
            <TextInput
              value={systemPrompt}
              onChangeText={(value) => { setSystemPrompt(value); setBehaviorDirty(true); setBehaviorError(''); setBehaviorStatus(''); }}
              multiline
              textAlignVertical="top"
              maxLength={4_000}
              placeholder={AI_DJ_DEFAULT_SYSTEM_PROMPT}
              placeholderTextColor={UI.text3}
              style={[styles.field, styles.promptField]}
              accessibilityLabel={vi ? 'Câu lệnh của AI DJ' : 'AI DJ instruction'}
            />
            <Text style={styles.helper}>
              {vi
                ? `${systemPrompt.length}/4000 ký tự · chỉ gửi cùng yêu cầu AI DJ sau khi bạn đã đồng ý. Chỉ ảnh hưởng bước hiểu câu hỏi; bước chọn bài dùng hợp đồng cố định.`
                : `${systemPrompt.length}/4000 characters · sent only with an AI DJ request after consent. Affects only how your question is read; track selection uses a fixed contract.`}
            </Text>
            <Text style={styles.fieldLabel}>{vi ? 'Thời hạn chính xác' : 'Exact timeout'}</Text>
            <View style={styles.timeoutInputRow}>
              <TextInput
                value={timeoutDraft}
                onChangeText={(value) => { setTimeoutDraft(value); setTimeoutEdited(true); setBehaviorDirty(true); setBehaviorError(''); setBehaviorStatus(''); }}
                keyboardType="number-pad"
                placeholder={String(AI_DJ_DEFAULT_TIMEOUT_SECONDS)}
                placeholderTextColor={UI.text3}
                style={[styles.field, styles.timeoutInput, !validTimeout && styles.invalidField]}
                accessibilityLabel={vi ? 'Thời hạn chờ tính bằng giây; để trống dùng mặc định' : 'Timeout in seconds; blank uses the default'}
              />
              <Text style={styles.timeoutUnit}>{vi ? 'giây' : 'seconds'}</Text>
            </View>
            <Text style={styles.helper}>
              {vi
                ? `${AI_DJ_MIN_TIMEOUT_SECONDS}–${AI_DJ_MAX_TIMEOUT_SECONDS} giây. Để trống = ${AI_DJ_DEFAULT_TIMEOUT_SECONDS} giây. Có thể huỷ bất cứ lúc nào.`
                : `${AI_DJ_MIN_TIMEOUT_SECONDS}–${AI_DJ_MAX_TIMEOUT_SECONDS} seconds. Blank = ${AI_DJ_DEFAULT_TIMEOUT_SECONDS} seconds. Requests stay cancellable.`}
            </Text>
            {validTimeout && effectiveDraftSeconds < timeoutSeconds ? <Text style={styles.helper}>{vi
              ? 'Đang giữ giới hạn Chat cũ 120 giây. Để dùng số đã nhập cho cả Chat, chỉnh lại ô và bấm Lưu.'
              : 'Your previous 120s Chat cap is preserved. Edit the field and Save to use the entered value for Chat too.'}</Text> : null}
            {!validTimeout ? <Text style={styles.error}>{vi ? `Nhập số giây từ ${AI_DJ_MIN_TIMEOUT_SECONDS} đến ${AI_DJ_MAX_TIMEOUT_SECONDS}.` : `Enter a timeout from ${AI_DJ_MIN_TIMEOUT_SECONDS} to ${AI_DJ_MAX_TIMEOUT_SECONDS} seconds.`}</Text> : null}
            <View style={styles.buttonRow}>
              <ActionButton
                disabled={busy}
                label={vi ? 'Câu lệnh mặc định' : 'Default instruction'}
                onPress={() => { setSystemPrompt(AI_DJ_DEFAULT_SYSTEM_PROMPT); setBehaviorDirty(true); setBehaviorError(''); setBehaviorStatus(''); }}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.buttonRow}>
          <ActionButton
            disabled={busy || !behaviorDirty || !systemPrompt.trim() || systemPrompt.length > 4_000 || !validTimeout}
            label={vi ? 'Lưu' : 'Save'}
            onPress={() => void saveBehavior()}
            primary
          />
        </View>
        <Text style={styles.helper}>
          {behaviorDirty
            ? (vi ? 'Có thay đổi chưa lưu.' : 'You have unsaved changes.')
            : (vi ? 'Đang dùng đúng những gì đã lưu.' : 'Using exactly what is saved.')}
        </Text>
        {behaviorStatus ? <Text style={styles.success}>{behaviorStatus}</Text> : null}
        {behaviorError ? <Text style={styles.error}>{behaviorError}</Text> : null}
      </View> : null}

      {door === 'privacy' ? <View style={styles.card}>
      <ToggleRow label={vi ? 'Cho phép tính năng AI' : 'Enable AI features'} testID="ai-settings-master" value={djEntries} onChange={(value) => void toggleMaster(value)} disabled={busy} />
      <ToggleRow label={vi ? 'Bật AI DJ' : 'Enable AI DJ'} value={settings.featureEnabled} onChange={(value) => void withAiDjEntry(()=>void toggleFeature(value))} disabled={!djEntries || busy} />
      <View style={styles.consentBox}>
        <Text style={styles.cardTitle}>{vi ? 'Nơi nhận yêu cầu DJ' : 'Where DJ requests go'}</Text>
        <Text selectable style={styles.recipientText}>{endpoint || (vi ? 'Chưa cấu hình endpoint' : 'No endpoint configured')}</Text>
        {recipientChanged ? <Text style={styles.warning}>{vi ? 'Endpoint đang sửa chưa lưu; lưu trước rồi xác nhận người nhận và dữ liệu chia sẻ.' : 'The endpoint edit is unsaved; save it before confirming the recipient and shared data.'}</Text> : null}
        <View style={styles.consentSummary}>
          <View style={[styles.statusDot, settings.chatConsented && !recipientChanged ? styles.statusDotReady : null]} />
          <Text style={styles.helper}>{settings.consented && !recipientChanged
            ? (vi ? `Đã cho phép yêu cầu${settings.shareLocalTime ? (settings.shareChatTime?' · giờ địa phương':' · giờ địa phương chỉ ở Tạo mix') : ''}${settings.shareListeningTaste ? ' · gu nghe' : ''}.` : `Request allowed${settings.shareLocalTime ? (settings.shareChatTime?' · local time':' · local time in Mix only') : ''}${settings.shareListeningTaste ? ' · listening taste' : ''}.`)
            : settings.chatConsented && !recipientChanged ? (vi?'Đã cho phép gửi nội dung Chat. Tra cứu danh mục và chia sẻ nguồn khác là lựa chọn riêng.':'Chat messages are allowed. Catalogue lookup and other shared sources are separate choices.') : (vi ? 'Chưa xác nhận dữ liệu gửi tới endpoint.' : 'Sharing has not been confirmed for this endpoint.')}</Text>
        </View>
        {!validEndpoint && !recipientChanged ? (
          <Text style={styles.warning}>{vi
            ? 'Chưa có API base URL hợp lệ, nên chưa thể xác nhận người nhận. Điền URL trong Kết nối & mô hình trước.'
            : 'There is no valid API base URL yet, so a recipient cannot be confirmed. Enter the URL in Connection & model first.'}</Text>
        ) : null}
        <View style={styles.buttonRow}>
          <ActionButton disabled={busy} label={reviewLabel} onPress={reviewOrConfigure} primary={!settings.consented} />
          {settings.chatConsented || settings.consented ? <ActionButton disabled={busy} label={vi ? 'Thu hồi' : 'Revoke'} onPress={() => void revokeConsent()} /> : null}
        </View>
        <Text style={styles.helper}>{vi ? `Đổi địa chỉ cần xác nhận lại. Chính sách ${AI_DJ_POLICY_VERSION}.` : `Changing the endpoint requires fresh confirmation. Policy ${AI_DJ_POLICY_VERSION}.`}</Text>
      </View>
      <Text style={styles.helper}>{vi
        ? 'Chat và trình tạo mix dùng chung địa chỉ AI. Bạn có thể chỉ cho phép nhắn tin trong Chat.'
        : 'Chat and the mix composer use the same AI endpoint. You can allow messages alone in Chat.'}</Text>
      <Text style={styles.footer}>
        {vi ? 'Bấm “Tạo mix” một lần để AI phân tích yêu cầu rồi tự tìm trong nguồn bạn đã chọn. AI không tự phát, thêm vào hàng chờ hoặc lưu playlist; các thao tác đó vẫn cần bạn chọn.' : 'Press “Build my mix” once and AI will interpret the request and search your selected catalogues automatically. It will not play, queue, or save anything without your choice.'}
      </Text>
      </View> : null}

      {door==='privacy' && djEntries && settings.featureEnabled ?
        <DjWebSettings vi={vi} ready={settings.chatConsented && !recipientChanged && savedEndpoint.startsWith('https://')} recipient={savedEndpoint} />:null}

      {door === 'data' ? <View style={styles.card}>
        <View style={styles.divider} />
        <Text style={styles.fieldLabel}>{vi ? 'Đang lưu trên máy này' : 'Stored on this device'}</Text>
        <Text style={styles.helper}>
          {stored === null
            ? (vi ? 'Không đọc được bộ lưu trữ. Không có gì bị xoá.' : 'Storage could not be read. Nothing was deleted.')
            : stored.sessions === 0
              ? (vi ? 'Không có cuộc trò chuyện nào được lưu.' : 'No conversations are stored.')
              : (vi
                  ? `${stored.sessions} cuộc trò chuyện trên máy, không tự xoá theo ngày${oldestDaysAgo === null ? '' : ` — lâu nhất ${oldestDaysAgo} ngày trước`}.`
                  : `${stored.sessions} conversation${stored.sessions === 1 ? '' : 's'}, stored on this device without automatic expiry${oldestDaysAgo === null ? '' : ` — oldest ${oldestDaysAgo} days ago`}.`)}
        </Text>
        {stored !== null && stored.sessions > 0 ? (
          clearState === 'confirm' ? (
            <View style={styles.buttonRow}>
              <ActionButton
                label={vi ? 'Xoá tất cả cuộc trò chuyện' : 'Delete all conversations'}
                onPress={() => void deleteAllConversations()}
                primary
              />
              <ActionButton label={vi ? 'Giữ lại' : 'Keep them'} onPress={() => setClearState('idle')} />
            </View>
          ) : (
            <View style={styles.buttonRow}>
              <ActionButton
                label={vi ? 'Xoá tất cả cuộc trò chuyện' : 'Delete all conversations'}
                onPress={() => setClearState('confirm')}
              />
            </View>
          )
        ) : null}
        {clearState === 'done' ? (
          <Text style={styles.helper}>{vi ? 'Đã xoá các cuộc trò chuyện khỏi máy này.' : 'Conversations were deleted from this device.'}</Text>
        ) : null}
        {clearState === 'failed' ? (
          <Text style={styles.warning}>{vi ? 'Không xoá được — bộ lưu trữ từ chối thao tác. Thử lại sau.' : 'Could not delete — storage refused the operation. Try again later.'}</Text>
        ) : null}

        <Text style={styles.cardTitle}>{vi ? 'Xoá dữ liệu AI' : 'Delete AI data'}</Text>
        <Text style={styles.helper}>
          {vi
            ? 'Xoá cấu hình endpoint, API key, đồng ý, ghi chú DJ, các cuộc trò chuyện, công thức, bản mix nháp và hướng dẫn AI DJ khỏi thiết bị này. Lịch sử nghe, bài đã thích, playlist, bản tải xuống và thư viện của bạn không bị đụng tới.'
            : 'Removes the endpoint config, API key, consent, the DJ\'s notes, its conversations, mix recipes, drafts and instructions from this device. Your listening history, liked songs, playlists, downloads and library are not touched.'}
        </Text>
        {resetState.status === 'confirm' ? (
          <>
            <Text style={styles.rowTitle}>{vi ? 'Xoá tất cả những thứ trên?' : 'Delete all of that?'}</Text>
            <Text style={styles.helper}>
              {vi ? 'Không khôi phục được. Nếu nội dung nằm ở phía endpoint của bạn (ví dụ lịch sử request), việc này không xoá được ở đó — hãy kiểm tra nhà cung cấp.' : 'This cannot be undone. Anything your endpoint already stored (for example a request log) is not removed by this — check your provider for that.'}
            </Text>
            <View style={styles.buttonRow}>
              <ActionButton label={vi ? 'Giữ lại' : 'Keep my data'} onPress={() => setResetState({ status: 'idle' })} />
              <ActionButton label={vi ? 'Xoá tất cả' : 'Delete everything'} onPress={() => void deleteAllAiData()} primary />
            </View>
          </>
        ) : resetState.status === 'busy' ? (
          <ActivityIndicator style={{ margin: 8 }} color={UI.gold} />
        ) : (
          <View style={styles.buttonRow}>
            <ActionButton
              disabled={exportState.status === 'busy'}
              label={vi ? 'Xuất dữ liệu AI' : 'Export AI data'}
              onPress={() => void exportAiData()}
            />
            <ActionButton label={vi ? 'Xoá toàn bộ dữ liệu AI' : 'Delete all AI data'} onPress={() => setResetState({ status: 'confirm' })} />
          </View>
        )}
        {exportState.status === 'done' ? (
          <Text style={styles.helper}>{vi ? 'Đã xuất — bạn chọn nơi lưu. Tệp này là dữ liệu nhạy cảm.' : 'Exported — you chose where it went. The file is sensitive.'}</Text>
        ) : null}
        {exportState.status === 'copied' ? (
          <Text style={styles.helper}>{vi ? 'Đã sao chép JSON vào bộ nhớ tạm — dán vào ghi chú rồi xoá khi xong. Nội dung này là dữ liệu nhạy cảm.' : 'The JSON is on the clipboard — paste it somewhere and clear it when you are done. It is sensitive.'}</Text>
        ) : null}
        {exportState.status === 'failed' ? (
          <Text style={styles.warning}>{vi ? 'Không xuất được tệp. Không có dữ liệu nào rời khỏi thiết bị.' : 'The file could not be created. Nothing left this device.'}</Text>
        ) : null}
        {resetState.status === 'done' ? (
          resetState.failed.length === 0 ? (
            <Text style={styles.success}>{vi ? 'Đã xoá toàn bộ dữ liệu AI khỏi thiết bị này.' : 'All AI data was removed from this device.'}</Text>
          ) : (
            <Text style={styles.warning}>
              {vi
                ? `Một phần chưa xoá được: ${resetState.failed.map((part) => AI_DATA_PART_LABELS[part].vi).join(', ')}. Phần còn lại đã xoá. Thử lại sau.`
                : `Some parts could not be removed: ${resetState.failed.map((part) => AI_DATA_PART_LABELS[part].en).join(', ')}. The rest was deleted. Try again later.`}
            </Text>
          )
        ) : null}
      </View> : null}
    </ScrollView>

    <Modal visible={consentDialog} transparent animationType="fade" onRequestClose={() => setConsentDialog(false)}>
      <View style={styles.dialogBackdrop}>
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.sharingTitle}>
            <Ionicons name="shield-checkmark-outline" size={21} color={UI.gold} />
            <Text style={styles.dialogTitle}>{vi ? 'Chọn dữ liệu AI DJ được dùng' : 'Choose what AI DJ can use'}</Text>
          </View>
          <View style={styles.recipientCard}>
            <Text style={styles.dialogEyebrow}>{vi?'NƠI NHẬN TIN NHẮN VÀ YÊU CẦU MIX':'CHAT AND MIX RECIPIENT'}</Text>
            <Text selectable style={styles.recipientText}>{endpoint || (vi?'Chưa cấu hình endpoint':'No endpoint configured')}</Text>
          </View>
          <Text style={styles.dialogBody}>{vi
            ? 'Gửi yêu cầu, ngôn ngữ, chỉ dẫn và phần hội thoại phù hợp. Khi tra nhạc, các nguồn bạn chọn nhận cụm tìm kiếm; AI nhận kết quả rút gọn.'
            : 'Shares your request, language, instructions and relevant chat history. Your chosen music catalogues receive search phrases, and AI receives compact results.'}</Text>
          <View style={styles.scopeHeading}>
            <Text style={styles.dialogSectionTitle}>{vi?'Tuỳ chọn cá nhân hoá':'Optional personalization'}</Text>
            <Tap accessibilityRole="button" accessibilityState={{expanded:scopeDetails}} style={styles.scopeDetailButton} onPress={()=>setScopeDetails(v=>!v)}>
              <Text style={styles.link}>{scopeDetails?(vi?'Thu gọn':'Show less'):(vi?'Xem chi tiết':'Details')}</Text>
            </Tap>
          </View>
          <ConsentChoiceRow showDetail={scopeDetails}
            label={vi ? 'Tên gọi và kiểu trình phát' : 'Preferred name and player style'}
            detail={vi
              ? (displayName?'DJ có thể gọi bạn là “'+displayName+'”. ':'Đặt tên ở Trang chủ để dùng. ')+
                'Chỉ Chat thường gửi tên và kiểu trình phát, không gửi ảnh, chữ ký hay nhật ký.'
              : (displayName?'DJ can call you “'+displayName+'”. ':'Set a name on Home to use this. ')+
                'Regular chat only: your current name and default player style. No photo, signature or journal.'}
            checked={shareProfileDraft}
            onPress={() => setShareProfileDraft(v=>!v)}
          />
          <ConsentChoiceRow showDetail={scopeDetails}
            label={vi ? 'Nhớ qua các cuộc trò chuyện' : 'Remember across chats'}
            detail={vi
              ? 'Khi bật Tự ghi nhớ, Chat mới dùng lại điều bạn nhờ nhớ từ nay. Chỉ gửi cho cùng mô hình, không gửi ghi chú cũ hay điều DJ tự nhận ra.'
              : 'With Auto-remember on, reuse details you explicitly ask DJ to remember from now on, even in new chats. Only relevant notes go to this model. No old or inferred notes.'}
            checked={shareRequestedDraft}
            onPress={()=>setShareRequestedDraft(v=>!v)}
          />
          <ConsentChoiceRow showDetail={scopeDetails}
            label={vi ? 'Giờ địa phương hiện tại' : 'Current local date and time'}
            detail={vi ? 'Chat và Tạo mix dùng ngày, giờ và độ lệch UTC. Chat có thêm tên múi giờ nếu máy hỗ trợ. Không dùng GPS. Khi tắt, Chat chỉ biết giờ UTC.' : 'Chat and Mix use device date, time and UTC offset. Chat also gets the time zone name when available, never GPS. When off, Chat gets UTC only.'}
            checked={shareLocalTimeDraft}
            onPress={() => setShareLocalTimeDraft((value) => !value)}
          />
          <Text style={styles.dialogSectionTitle}>{vi?'Nhạc của bạn':'Your music'}</Text>
          <ConsentChoiceRow showDetail={scopeDetails}
            label={vi ? 'Gu nghe và bài yêu thích' : 'Listening taste and favourites'}
            detail={vi ? 'Khi tạo mix, tóm tắt tối đa 90 ngày: nghệ sĩ/thể loại nghe nhiều, bài hay nghe, bài gần đây và bài đã thích. Không gửi ID, thời điểm từng lượt nghe, ảnh bìa hay stream URL.' : 'For Build my mix, a compact 90-day summary: top artists/genres, favourite and recent tracks, and liked songs. No IDs, per-play timestamps, artwork, or stream URLs.'}
            checked={shareTasteDraft}
            onPress={() => setShareTasteDraft((value) => !value)}
          />
          <ConsentChoiceRow showDetail={scopeDetails}
            label={vi ? 'Nhớ lại nhạc đã nghe theo ngày' : 'Recall listening on a specific day'}
            detail={vi ? 'Chỉ khi bạn hỏi về một ngày: gửi ngày theo giờ trên máy, số lượt nghe và tối đa 12 bài đã nghe (tên và nghệ sĩ) tới endpoint AI. Không gửi giờ phát, ID, URL hay toàn bộ lịch sử.' : 'Only when you ask about a specific day: share the device-local date, play count, and up to 12 song/artist names with your AI endpoint. No play times, IDs, URLs or whole history.'}
            checked={shareRecallDraft} onPress={() => setShareRecallDraft(v => !v)}
          />
          <ConsentChoiceRow showDetail={scopeDetails}
            label={vi?'Thói quen nghe và chi tiết bản thu':'Listening patterns and recording details'}
            detail={vi?'Khi cần, Chat gửi tới AI thống kê tối đa 90 ngày, 8 bài mỗi lần tra, ngày nghe gần nhất và thông tin bản thu. Có thể kèm 8 từ trong lời nhạc đã tải, không gửi bản tự sửa. Bài đã thích và playlist cần quyền tra bên dưới.':'Chat can share up to 90 days of listening patterns, 8 tracks per lookup, last play dates and recording details with your AI. May include 8 words of saved catalogue lyrics, never your edits. Liked songs and playlists require the lookup below.'}
            checked={shareMusicDraft} onPress={()=>setShareMusicDraft(v=>!v)}
          />
          <ConsentChoiceRow showDetail={scopeDetails}
            checked={shareLibraryDraft}
            onPress={() => setShareLibraryDraft(v => !v)}
            label={vi ? 'Tra bài đã thích hoặc playlist được nêu tên' : 'Look up liked songs or a named playlist'}
            detail={vi ? 'Mỗi lần tra chỉ gửi tối đa 12 tiêu đề, nghệ sĩ, thời lượng và mã tạm tới endpoint AI. Không gửi danh sách playlist, mã thật hay URL. Sau khi đọc dữ liệu riêng, DJ chỉ tìm công khai bằng cụm từ trong tin nhắn của bạn.' : 'Each lookup sends at most 12 titles, artists, durations and temporary handles to your AI endpoint. Never playlist lists, real IDs or URLs. After private context is read, public searches only use phrases from your message.'}
          />
          <ConsentChoiceRow showDetail={scopeDetails}
            label={vi ? 'Bài đang phát và hàng chờ' : 'Current track and queue'}
            detail={vi ? 'Khi cần, DJ đọc tên bài, nghệ sĩ, trạng thái, số giây đã phát, thời lượng và tối đa 8 bài tiếp theo. Không gửi URL.' : 'Let DJ check title, artist, playback state, elapsed seconds, duration and up to 8 upcoming tracks when needed. No URLs.'}
            checked={sharePlaybackDraft}
            onPress={() => setSharePlaybackDraft((value) => !value)}
          />
          <Text style={styles.dialogFootnote}>{vi ? 'Trong chat, endpoint nhận một phần hội thoại và kết quả tra cứu rút gọn (mã bài, tên, nghệ sĩ, thời lượng). Không gửi URL phát, ảnh bìa hay lịch sử nghe thô. Có thể thu hồi bất cứ lúc nào.' : 'In chat your endpoint receives recent conversation and compact lookup results (track ID, title, artist, duration). No playback URLs, artwork or raw listening history. Revoke at any time.'}</Text>
          {errorCode ? <Text style={styles.error}>{messageFor(errorCode, vi, errorStatus)}</Text> : null}
          </ScrollView>
          <View style={styles.dialogActions}>
            <ActionButton disabled={busy} label={vi ? 'Để sau' : 'Not now'} onPress={() => setConsentDialog(false)} />
            <ActionButton disabled={busy || !validEndpoint || recipientChanged} label={busy ? (vi ? 'Đang lưu…' : 'Saving…') : (vi ? 'Cho phép và lưu' : 'Allow and save')} onPress={() => void saveConsentChoices()} primary />
          </View>
          {busy ? <ActivityIndicator color={UI.gold} /> : null}
        </View>
      </View>
    </Modal>
    {djEntries && !!schedulePage && <SheetModal visible title={vi?'Cài đặt AI':'AI settings'} closeLabel={vi?'Đóng':'Close'} onClose={()=>setSchedulePage(null)}>
      {schedulePage==='list'?<MusicSchedulePanel vi={vi} request="" onBrowseHistory={()=>setSchedulePage('history')}/>:<MusicScheduleHistory vi={vi} initial={{range:'week'}} backToSchedules onClose={()=>setSchedulePage('list')}/>}
    </SheetModal>}
    </>
  );
};

const Field: React.FC<{
  label: string; value: string; onChangeText: (value: string) => void; placeholder?: string;
  secureTextEntry?: boolean; autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean; keyboardType?: 'default' | 'url';
}> = ({ label, value, onChangeText, placeholder, ...inputProps }) => (
  <View style={styles.fieldWrap}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={UI.text3} style={styles.field} {...inputProps} />
  </View>
);

const ToggleRow: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean; testID?: string }> = ({ label, value, onChange, disabled, testID }) => (
  <View style={[styles.toggleRow, disabled && { opacity: 0.45 }]}>
    <Text style={styles.rowTitle}>{label}</Text>
    <Switch testID={testID} accessibilityLabel={label} accessibilityState={{checked:value,disabled:!!disabled}} aria-checked={value} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ false: UI.fg(0.16), true: UI.gold }} />
  </View>
);

const ModePill: React.FC<{ selected: boolean; label: string; onPress: () => void }> = ({ selected, label, onPress }) => (
  <Tap onPress={onPress} style={[styles.modePill, selected && styles.selectedChip]} accessibilityRole="radio" aria-checked={selected} accessibilityState={{ checked:selected,selected }}>
    <Text style={[styles.modeText, selected && { color: UI.gold }]}>{label}</Text>
  </Tap>
);

const ActionButton: React.FC<{ disabled?: boolean; label: string; onPress: () => void; primary?: boolean }> = ({ disabled, label, onPress, primary }) => (
  <Tap onPress={onPress} disabled={disabled} style={[styles.actionButton, primary && styles.primaryButton, disabled && { opacity: 0.45 }]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}>
    <Text style={[styles.actionText, primary && { color: UI.bg }]}>{label}</Text>
  </Tap>
);

const ConsentChoiceRow: React.FC<{ label: string; detail: string; checked: boolean; showDetail:boolean; onPress: () => void }> = ({ label, detail, checked, showDetail, onPress }) => (
  <Tap onPress={onPress} style={styles.choiceRow} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityHint={detail} accessibilityState={{ checked }} aria-checked={checked}>
    <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={21} color={checked ? UI.gold : UI.text3} />
    <View style={styles.choiceCopy}>
      <Text style={styles.choiceTitle}>{label}</Text>
      {(showDetail||checked)&&<Text style={styles.choiceDetail}>{detail}</Text>}
    </View>
  </Tap>
);

// This key belongs to this tab/process only. It is neither a DJ credential nor a
// provider header, so changing or deleting it must never disturb the audio player.
function DjWebSettings({vi,ready,recipient}:{vi:boolean;ready:boolean;recipient:string}){
  const mode=React.useSyncExternalStore(subscribeDjWebRequest,currentDjWebMode,currentDjWebMode);
  const [open,setOpen]=useState(false),[key,setKey]=useState(''),[read,setRead]=useState(false);
  const [failed,setFailed]=useState(false);
  const reset=()=>{setOpen(false);setRead(false);setKey('');setFailed(false);};
  const apply=()=>{
    const config=customProviderConfigRepository.getCached();
    if(!ready||!config||config.baseUrl!==recipient||!enableDjWeb(config,key,read))return setFailed(true);
    reset();
  };
  return <View style={styles.card}>
    <Text style={styles.cardTitle}>{vi?'Tra cứu nhạc trên web':'Music on the web'}</Text>
    <Text style={styles.helper}>{mode?(mode==='read'?
      (vi?'Tavily · Tìm và đọc tối đa một bài viết':'Tavily · Search and read up to one article'):
      (vi?'Tavily · Chỉ tìm kiếm':'Tavily · Search only')):
      ready?(vi?'Tìm thông tin nghệ sĩ, album trên một số trang âm nhạc và báo chí.':'Look up artists and albums on selected music and news sites.'):
      (vi?'Kết nối Chat qua HTTPS và cho phép nhắn tin trước.':'First connect Chat over HTTPS and allow messages.')}</Text>
    {mode||open?<Text style={styles.helper}>{vi?'Bạn duyệt cụm tìm trước khi gửi đến Tavily. Trích đoạn được gửi cho AI đã chọn. Có thể tốn lượt Tavily. Khóa chỉ giữ đến khi tắt hoặc khởi động lại ứng dụng.':
      'Review each phrase before sending it to Tavily. Excerpts go to your selected AI. Tavily credits may apply. The key stays only until disabled or the app restarts.'}</Text>:null}
    {mode?<ActionButton label={vi?'Tắt và xóa khóa':'Turn off and clear key'} onPress={disableDjWeb}/>:
      !ready?null:open?<View style={{gap:8}}>
        <TextInput accessibilityLabel={vi?'Khóa Tavily':'Tavily key'} testID="dj-web-key" autoCapitalize="none" autoComplete="off" autoCorrect={false}
          secureTextEntry placeholder="tvly-…" placeholderTextColor={UI.text3} style={styles.field} value={key} maxLength={160}
          onChangeText={v=>{setKey(v);setFailed(false);}}/>
        {failed||key.trim()&&!validDjWebKey(key)?<Text style={styles.error}>{vi?'Kiểm tra khóa tvly-… và kết nối đã lưu.':'Check the tvly-… key and saved connection.'}</Text>:null}
        <ToggleRow testID="dj-web-read-toggle" label={vi?'Cho DJ đọc thêm một trang trong kết quả':'Allow DJ to read one page from the results'} value={read} onChange={setRead}/>
        <View style={styles.buttonRow}>
          <ActionButton primary disabled={!validDjWebKey(key)} label={vi?'Bật cho phiên này':'Enable for this session'} onPress={apply}/>
          <ActionButton label={vi?'Hủy':'Cancel'} onPress={reset}/>
        </View>
      </View>:<ActionButton label={vi?'Thiết lập Tavily':'Set up Tavily'} onPress={()=>setOpen(true)}/>}
  </View>;
}

const styles = themedSheet(() => ({
  hub: { gap: 7 },
  bodyShort: { color: UI.text2, fontSize: 12.5, lineHeight: 18 },
  doorHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headingText: { flexShrink:1, color: UI.text, fontSize: 15, fontWeight: '700' },
  searchButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  doorList: { borderRadius: 16, overflow:'hidden', backgroundColor: UI.fg(0.035) },
  doorRow: { minHeight: 60, paddingHorizontal: 12, paddingVertical: 9, gap: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: UI.fg(0.09) },
  doorIcon: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  doorTitle: { color: UI.text, fontWeight: '700', fontSize: 14 },
  detailHeader: { gap: 4 },
  detailHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',columnGap:10},
  detailBack: { flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth:44, gap: 5 },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 185, gap: 12 },
  card: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.025), gap: 9 },
  cardTitle: { color: UI.text, fontSize: 15, fontWeight: '800', marginBottom: 2 },
  promptField: { minHeight: 150, maxHeight: 250, paddingTop: 12, lineHeight: 19 },
  hero: { padding: 17, borderRadius: 20, borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '0D', gap: 10, marginBottom: 3 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: UI.gold + '20', alignItems: 'center', justifyContent: 'center' },
  heroCopy: { flex: 1, minWidth:0, gap: 2 },
  heroEyebrow: { color: UI.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.25 },
  heroTitle: { maxWidth:'100%',color: UI.text, fontSize: 21, fontWeight: '800' },
  heroDescription: { color: UI.text2, fontSize: 12, lineHeight: 18 },
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroMetaText: { color: UI.text3, fontSize: 10.5 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 14, backgroundColor: '#E9B86112', borderWidth: 1, borderColor: '#E9B86133' },
  statusPillReady: { backgroundColor: '#62C69712', borderColor: '#62C69733' },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#E9B861' },
  statusDotReady: { backgroundColor: '#62C697' },
  statusText: { color: '#E9B861', fontSize: 10, fontWeight: '800' },
  statusTextReady: { color: '#8BD7B4' },
  disclosure: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: 15, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.025), marginBottom: 3 },
  body: { flex: 1, color: UI.text2, fontSize: 12.5, lineHeight: 18 },
  heading: { color: UI.gold, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8, marginTop: 8, paddingTop: 6 },
  helper: { flexShrink:1, color: UI.text2, fontSize: 12, lineHeight: 17 },
  fieldWrap: { gap: 6, marginTop: 2 },
  fieldLabel: { color: UI.text2, fontSize: 11.5, fontWeight: '700' },
  field: { minHeight: 46, borderWidth: 1, borderColor: UI.fg(0.12), borderRadius: 13, paddingHorizontal: 13, color: UI.text, backgroundColor: UI.fg(0.04), fontSize: 13 },
  timeoutInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timeoutInput: { width: 100, textAlign: 'center', fontVariant: ['tabular-nums'] },
  timeoutUnit: { color: UI.text2, fontSize: 13, flex: 1 },
  invalidField: { borderColor: '#E68181' },
  toggleRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: UI.fg(0.07), paddingVertical: 5 },
  rowTitle: { flex: 1, color: UI.text2, fontSize: 12.5, fontWeight: '600' },
  warning: { color: '#E9B861', fontSize: 11.5, lineHeight: 17 },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI.fg(0.08) },
  noteBody: { flex: 1, color: UI.text2, fontSize: 12, lineHeight: 17 },
  noteRemove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  checkOk: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, paddingVertical: 8 },
  checkFail: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, paddingVertical: 8 },
  checkText: { flex: 1, color: UI.text2, fontSize: 11.5, lineHeight: 17 },
  keyActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headerLine: { flexDirection: 'row', alignItems: 'flex-end', gap: 7 },
  headerField: { flex: 1, gap: 5 },
  headerRemove: { width: 40, height: 43, borderWidth: 1, borderColor: UI.fg(0.14), borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  link: { color: UI.gold, fontSize: 12, fontWeight: '700', paddingVertical: 6 },
  error: { color: '#E68181', fontSize: 12, lineHeight: 17 },
  success: { color: '#62C697', fontSize: 12, lineHeight: 17 },
  modeRow: { flexDirection: 'row', flexWrap:'wrap', gap: 8 },
  modePill: { minHeight:44,maxWidth:'100%', paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: UI.fg(0.14), alignItems: 'center', justifyContent: 'center' },
  selectedChip: { borderColor: UI.gold + 'AA', backgroundColor: UI.gold + '14' },
  modeText: { color: UI.text2, fontSize: 12, fontWeight: '700' },
  modelList: { gap: 5 },
  modelChip: { minHeight: 36, borderWidth: 1, borderColor: UI.fg(0.1), borderRadius: 10, paddingHorizontal: 10, justifyContent: 'center' },
  modelText: { color: UI.text2, fontSize: 11.5 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 9, marginTop: 6 },
  actionButton: { maxWidth:'100%',minHeight: 44, paddingHorizontal: 14, paddingVertical:6,borderRadius: 12, borderWidth: 1, borderColor: UI.fg(0.14), justifyContent: 'center', alignItems: 'center' },
  primaryButton: { backgroundColor: UI.gold, borderColor: UI.gold },
  actionText: { color: UI.text, fontSize: 12, fontWeight: '800' },
  consentBox: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: UI.gold + '44', backgroundColor: UI.gold + '08' },
  consentSummary: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 3 },
  dialogBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: '#000000B8' },
  dialogCard: { width: '100%', maxWidth: 520, maxHeight: '92%', padding: 16, borderRadius: 24, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.surface('#111117') },
  dialogScroll: { gap: 5, padding: 3, paddingBottom: 14 },
  sharingTitle:{flexDirection:'row',alignItems:'center',gap:9,marginBottom:7},
  scopeHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',columnGap:8},
  scopeDetailButton:{minHeight:44,justifyContent:'center'},
  dialogIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '16' },
  dialogTitle: { flexShrink:1, color: UI.text, fontSize: 18, fontWeight: '700', lineHeight:24 },
  dialogBody: { color: UI.text2, fontSize: 12, lineHeight: 18,marginTop:5 },
  recipientCard: { padding: 12, gap: 5, borderRadius: 14, backgroundColor: UI.fg(0.04), borderWidth: 1, borderColor: UI.fg(0.09) },
  dialogEyebrow: { color: UI.text2, fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  recipientText: { color: UI.text, fontSize: 12, lineHeight: 17 },
  dialogSectionTitle: { flexShrink:1,color: UI.text2,fontSize:12,fontWeight:'700',marginVertical:6 },
  scopeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  scopeText: { flex: 1, color: UI.text2, fontSize: 11.5, lineHeight: 17 },
  choiceRow: { flexDirection:'row', minHeight:44, alignItems:'flex-start', gap:10, paddingVertical:10, borderTopWidth:StyleSheet.hairlineWidth, borderColor:UI.fg(0.12) },
  choiceCopy: { flex: 1, gap: 4 },
  choiceTitle: { color:UI.text, fontSize:13, lineHeight:20, fontWeight:'600' },
  choiceDetail: { color:UI.text2, fontSize:12, lineHeight:17 },
  dialogFootnote: { color:UI.text2, fontSize:11.5, lineHeight:17 },
  dialogActions: {paddingTop:8, borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:UI.fg(0.12), flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  // ── context budget chips ──
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10,
    borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.03),
  },
  chipActive: { borderColor: UI.gold, backgroundColor: UI.gold + '18' },
  chipText: { color: UI.text2, fontSize: 12 },
  chipTextActive: { color: UI.gold, fontWeight: '600' },
  twoCol: { flexDirection: 'row', gap: 10 },
  // A quiet row of text that opens the numbers; not a button, not a warning.
  secondaryLink: { paddingVertical: 6, alignSelf: 'flex-start' },
  // The escape hatch is visually set apart, so it never reads as required configuration.
  advancedBox: { gap: 8, paddingTop: 4, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: UI.fg(0.12) },
  divider: { height: 1, backgroundColor: UI.fg(0.08), marginVertical: 4 },

  footer: { color: UI.text3, fontSize: 11, lineHeight: 16, marginTop: 4, paddingHorizontal: 3 },
}));
