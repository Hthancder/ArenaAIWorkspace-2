import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { enabledAiDjCatalogSources, type AiDjCatalogCandidate, type AiDjCatalogSearchProgress, type AiDjCatalogSource, type AiDjCatalogSearchResult } from '../../services/ai-dj/catalogSearch';
import { aiDjTrackIdentity, curateAiDjCandidates, filterAiDjReviewedTracks } from '../../services/ai-dj/curate';
import type { AiDjCurationResult } from '../../services/ai-dj/curate';
import type { AiDjExplicitMode, AiDjIntentV1, AiDjTarget } from '../../services/ai-dj/intent';
import { loadAiDjPreferences } from '../../services/ai-dj/preferences';
import { createAiDjCatalogSearchSessionId, registerAiDjCatalogSearchSession } from '../../services/ai-dj/searchTool';
import { tasteOf } from '../../services/home/tasteSignals';
import { AI_DJ_POLICY_VERSION, interpretAiDjRequest, loadAiPlatformSettings, runAiDjCatalogSearchWithAi, type AiDjRunCallbacks } from '../../services/ai/appRuntime';
import type { AiStreamEvent } from '../../services/ai/contracts/types';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import type { Track } from '../../types/music';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';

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

type ViewState = 'compose' | 'preview' | 'no_results';
type ActivityKind = 'user' | 'status' | 'assistant' | 'tool' | 'source' | 'result' | 'error';
interface ActivityEntry { readonly id: number; readonly at: number; readonly kind: ActivityKind; readonly title: string; readonly detail?: string; }
interface ToolCallPreview { readonly toolId: string; readonly argumentsText: string; readonly phase: 'proposed' | 'running' | 'completed'; }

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

function extractPartialSummary(jsonText: string): string {
  const key = jsonText.indexOf('"summary"');
  if (key < 0) return '';
  const colon = jsonText.indexOf(':', key + 9);
  if (colon < 0) return '';
  let start = colon + 1;
  while (/\s/.test(jsonText[start] || '') && start < jsonText.length) start++;
  if (jsonText[start] !== '"') return '';
  let raw = '';
  let escaped = false;
  for (let i = start + 1; i < jsonText.length; i++) {
    const char = jsonText[i];
    if (char === '"' && !escaped) {
      try { return JSON.parse(`"${raw}"`); } catch { return ''; }
    }
    raw += char;
    if (char === '\\' && !escaped) escaped = true;
    else escaped = false;
  }
  let candidate = raw.replace(/\\$/, '').replace(/\\u[0-9a-fA-F]{0,3}$/, '');
  try { return JSON.parse(`"${candidate}"`); } catch { return ''; }
}

function visibleToolArguments(value: unknown): string {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch {
      return value.replace(/("sessionId"\s*:\s*")[^"]*/, '$1[bound to this confirmed search]').slice(0, 4_096);
    }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const safe = { ...(parsed as Record<string, unknown>) };
    if ('sessionId' in safe) safe.sessionId = '[bound to this confirmed search]';
    try { return JSON.stringify(safe, null, 2).slice(0, 4_096); } catch { return '{ … }'; }
  }
  return typeof parsed === 'string' ? parsed.slice(0, 4_096) : JSON.stringify(parsed) || '';
}

function safeProgressLabel(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  const row = value as Record<string, unknown>;
  if (typeof row.candidateCount === 'number') return `${row.candidateCount} candidates · ${typeof row.sourceCount === 'number' ? row.sourceCount : 0} sources`;
  if (typeof row.sourceId === 'string' && typeof row.status === 'string') {
    const count = typeof row.resultCount === 'number' ? ` · ${row.resultCount} tracks` : '';
    return `${row.sourceId} · ${row.status}${count}`;
  }
  return '';
}

export const AiDjComposerModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onUseStandardMix: () => void;
  onOpenSettings: () => void;
}> = ({ visible, onClose, onUseStandardMix, onOpenSettings }) => {
  const {
    prefs, history, likedTracks, queue, playTrack, queueTracks, savePlaylistFromTracks,
    setIsPlayerOpen, searchAiDjCatalog, isBlocked,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const availableSources = useMemo(
    () => enabledAiDjCatalogSources(prefs.enabledModules, Platform.OS),
    [prefs.enabledModules]
  );
  const [prompt, setPrompt] = useState('');
  const [mustAvoid, setMustAvoid] = useState('');
  const [target, setTarget] = useState<AiDjTarget>('auto');
  const [customTarget, setCustomTarget] = useState('');
  const [useTaste, setUseTaste] = useState(false);
  const [avoidRecent, setAvoidRecent] = useState(false);
  const [explicitMode, setExplicitMode] = useState<AiDjExplicitMode>('default');
  const [sources, setSources] = useState<AiDjCatalogSource[]>([]);
  const [view, setView] = useState<ViewState>('compose');
  const [intent, setIntent] = useState<AiDjIntentV1 | null>(null);
  const [intentSignature, setIntentSignature] = useState('');
  const [terms, setTerms] = useState<string[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [streamText, setStreamText] = useState('');
  const [streamSummary, setStreamSummary] = useState('');
  const [toolPreview, setToolPreview] = useState<ToolCallPreview | null>(null);
  const [showRawStream, setShowRawStream] = useState(false);
  const [currentTask, setCurrentTask] = useState<'intent' | 'tool' | null>(null);
  const [confirmedSuggestions, setConfirmedSuggestions] = useState<string[]>([]);
  const [catalogResult, setCatalogResult] = useState<AiDjCatalogSearchResult | null>(null);
  const [candidatePool, setCandidatePool] = useState<readonly AiDjCatalogCandidate[]>([]);
  const [curation, setCuration] = useState<AiDjCurationResult | null>(null);
  const [previewTracks, setPreviewTracks] = useState<Track[]>([]);
  const [reserveTracks, setReserveTracks] = useState<Track[]>([]);
  const [requestId, setRequestId] = useState('');
  const [alternate, setAlternate] = useState(0);
  const [loading, setLoading] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const [endpointReady, setEndpointReady] = useState(false);
  const [consentReady, setConsentReady] = useState(false);
  const [timeoutSeconds, setTimeoutSeconds] = useState(30);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [error, setError] = useState('');
  const stageOpacity = useRef(new Animated.Value(1)).current;
  const stageOffset = useRef(new Animated.Value(0)).current;
  const [queueConfirm, setQueueConfirm] = useState<'play' | 'add' | null>(null);
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const controller = useRef<AbortController | null>(null);
  const activityId = useRef(0);
  const streamTextRef = useRef('');
  const toolArgumentsRef = useRef('');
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

  const formSignature = JSON.stringify({ prompt, mustAvoid, target, customTarget, useTaste, avoidRecent, explicitMode, sources });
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
  const pushActivity = (kind: ActivityKind, title: string, detail?: string) => {
    const entry = { id: ++activityId.current, at: Date.now(), kind, title, ...(detail ? { detail } : {}) };
    setActivity((current) => [...current, entry].slice(-36));
  };
  const resetStream = () => {
    streamTextRef.current = '';
    toolArgumentsRef.current = '';
    setStreamText(''); setStreamSummary(''); setToolPreview(null); setShowRawStream(false);
  };
  const onStreamEvent = (event: AiStreamEvent) => {
    if (event.type === 'text_delta') {
      const next = `${streamTextRef.current}${event.delta}`.slice(0, 8_000);
      streamTextRef.current = next;
      setStreamText(next);
      setStreamSummary(extractPartialSummary(next));
    } else if (event.type === 'tool_call_delta') {
      if (event.argumentsDelta) toolArgumentsRef.current = `${toolArgumentsRef.current}${event.argumentsDelta}`.slice(0, 4_096);
      setToolPreview((current) => ({
        toolId: event.toolId || current?.toolId || 'function',
        argumentsText: event.argumentsDelta ? visibleToolArguments(toolArgumentsRef.current) : current?.argumentsText || '',
        phase: current?.phase || 'proposed',
      }));
    } else if (event.type === 'tool_call') {
      setToolPreview({ toolId: event.toolId, argumentsText: visibleToolArguments(event.arguments), phase: 'proposed' });
      pushActivity('tool', vi ? 'Model đề xuất gọi tool' : 'Model proposed a tool call', event.toolId);
    } else if (event.type === 'tool_started') {
      setToolPreview({ toolId: event.toolId, argumentsText: visibleToolArguments(event.arguments), phase: 'running' });
      pushActivity('status', vi ? 'App bắt đầu thực thi tool đã được kiểm tra' : 'App started the validated tool call', event.toolId);
    } else if (event.type === 'tool_progress') {
      const detail = event.data ? safeProgressLabel(event.data) : '';
      pushActivity('source', event.title, detail || event.detail);
    } else if (event.type === 'tool_completed') {
      setToolPreview((current) => current ? { ...current, phase: 'completed' } : current);
      pushActivity('result', vi ? 'Tool hoàn tất' : 'Tool completed', safeProgressLabel(event.result));
    }
  };
  const onRunEvent: NonNullable<AiDjRunCallbacks['onEvent']> = (event) => {
    if (event.stage === 'authorizing') pushActivity('status', vi ? 'Kiểm tra quyền và consent trên thiết bị' : 'Checking local permissions and consent');
    if (event.stage === 'provider_call') pushActivity('status', vi ? 'Đã gửi request đến endpoint đã chọn' : 'Request sent to the selected endpoint');
    if (event.stage === 'tool_dispatch') pushActivity('status', vi ? 'Runtime cho phép dispatch tool catalogue' : 'Runtime authorized catalogue-tool dispatch');
    if (event.stage === 'completed') pushActivity('result', vi ? 'Runtime xác nhận hoàn tất' : 'Runtime confirmed completion');
    if (event.stage === 'failed') pushActivity('error', vi ? 'AI DJ dừng do lỗi' : 'AI DJ stopped with an error', event.errorCode);
    if (event.stage === 'cancelled') pushActivity('status', vi ? 'Đã huỷ request' : 'Request cancelled');
  };
  const runCallbacks: AiDjRunCallbacks = { onEvent: onRunEvent, onStreamEvent };

  useEffect(() => {
    if (!visible) {
      controller.current?.abort();
      controller.current = null;
      return;
    }
    setSources([...availableSources]);
    setAiReady(false); setEndpointReady(false); setConsentReady(false);
    setPrompt(''); setMustAvoid(''); setTarget('auto'); setCustomTarget('');
    setUseTaste(false); setAvoidRecent(false); setExplicitMode('default');
    setView('compose'); setIntent(null); setIntentSignature(''); setTerms([]); setConfirmedSuggestions([]);
    setCatalogResult(null); setCandidatePool([]); setCuration(null); setPreviewTracks([]); setReserveTracks([]);
    setActivity([]); setStreamText(''); setStreamSummary(''); setToolPreview(null); setShowRawStream(false); setCurrentTask(null);
    streamTextRef.current = ''; toolArgumentsRef.current = ''; activityId.current = 0;
    setError(''); setActionMessage(''); setQueueConfirm(null); setAlternate(0);
    setPlaylistName(vi ? `AI Mix · ${new Date().toLocaleDateString('vi-VN')}` : `AI Mix · ${new Date().toLocaleDateString('en-US')}`);
    let current = true;
    (async () => {
      await customProviderConfigRepository.load();
      const [settings, config, behavior] = await Promise.all([
        loadAiPlatformSettings(), customProviderConfigRepository.load(), loadAiDjPreferences(),
      ]);
      if (!current) return;
      setTimeoutSeconds(behavior.timeoutSeconds);
      const consent = settings.consents.some((entry) => entry.providerId === 'custom-openai-compatible' && entry.featureId === 'ai-dj' && entry.policyVersion === AI_DJ_POLICY_VERSION && entry.categories.includes('prompt'));
      setAiReady(settings.masterEnabled && settings.enabledFeatureIds.includes('ai-dj') && settings.enabledFeatureIds.includes('ai-dj-search') && settings.providerProfileId === 'custom-openai-compatible' && !!settings.modelId);
      setEndpointReady(!!config?.baseUrl && !!config.modelId);
      setConsentReady(consent && settings.remoteDataCategories.includes('prompt'));
    })().catch(() => { if (current) setError(vi ? 'Không đọc được cấu hình AI. Không gửi yêu cầu.' : 'Could not read AI settings. No request was sent.'); });
    return () => { current = false; controller.current?.abort(); };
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
  const allGuardsReady = aiReady && endpointReady && consentReady;

  const onDismiss = () => {
    controller.current?.abort(); controller.current = null;
    onClose();
  };

  const interpret = async () => {
    setError(''); setActionMessage('');
    if (!prompt.trim() || overLimit || !sources.length || (customTarget.length > 0 && !validCustom)) return;
    if (!allGuardsReady) {
      setError(!endpointReady
        ? (vi ? 'Cấu hình endpoint và model trong Cài đặt → AI & Quyền riêng tư.' : 'Configure an endpoint and model in Settings → AI & Privacy.')
        : !consentReady
          ? (vi ? 'Chưa đồng ý gửi prompt đến endpoint đã cấu hình.' : 'Prompt consent is not enabled for the configured endpoint.')
          : (vi ? 'Hãy bật AI và AI DJ trong Cài đặt → AI & Quyền riêng tư.' : 'Enable AI and AI DJ in Settings → AI & Privacy.'));
      return;
    }
    const signatureAtStart = formSignatureRef.current;
    const aborter = new AbortController(); controller.current = aborter;
    resetStream();
    pushActivity('user', vi ? 'Yêu cầu của bạn' : 'Your request', prompt.trim());
    pushActivity('status', vi ? 'Chuẩn bị phân tích intent bằng model đã chọn' : 'Preparing intent analysis with the selected model');
    setCurrentTask('intent');
    setLoading(true);
    try {
      const [configAtStart, settingsAtStart] = await Promise.all([
        customProviderConfigRepository.load(),
        loadAiPlatformSettings(),
      ]);
      const authorizedAtStart = !!configAtStart?.baseUrl && !!configAtStart.modelId &&
        settingsAtStart.masterEnabled && settingsAtStart.enabledFeatureIds.includes('ai-dj') &&
        settingsAtStart.providerProfileId === 'custom-openai-compatible' &&
        settingsAtStart.modelId === configAtStart.modelId &&
        settingsAtStart.remoteDataCategories.includes('prompt') &&
        settingsAtStart.consents.some((entry) => entry.providerId === 'custom-openai-compatible' && entry.featureId === 'ai-dj' && entry.policyVersion === AI_DJ_POLICY_VERSION && entry.categories.includes('prompt'));
      if (!authorizedAtStart) { setError(vi ? 'Cấu hình AI hoặc đồng ý đã thay đổi. Hãy kiểm tra Cài đặt.' : 'AI settings or consent changed. Recheck Settings.'); return; }
      const result = await interpretAiDjRequest({
        prompt: prompt.trim(), target: selectedTarget, useListeningTaste: useTaste,
        avoidRecentlyPlayed: avoidRecent, explicitMode, sources,
      }, aborter.signal, runCallbacks);
      if (aborter.signal.aborted) return;
      const [configNow, settingsNow] = await Promise.all([
        customProviderConfigRepository.load(),
        loadAiPlatformSettings(),
      ]);
      const stillAuthorized = !!configNow && configNow.baseUrl === configAtStart.baseUrl && configNow.modelId === configAtStart.modelId &&
        settingsNow.masterEnabled && settingsNow.enabledFeatureIds.includes('ai-dj') &&
        settingsNow.providerProfileId === 'custom-openai-compatible' && settingsNow.modelId === configNow.modelId &&
        settingsNow.remoteDataCategories.includes('prompt') &&
        settingsNow.consents.some((entry) => entry.providerId === 'custom-openai-compatible' && entry.featureId === 'ai-dj' && entry.policyVersion === AI_DJ_POLICY_VERSION && entry.categories.includes('prompt'));
      if (!stillAuthorized || signatureAtStart !== formSignatureRef.current) {
        setError(vi ? 'Yêu cầu hoặc cấu hình đã thay đổi; bỏ intent cũ. Hãy thử lại.' : 'The request or AI configuration changed; discarded the stale intent. Try again.');
        return;
      }
      setRequestId(result.requestId);
      setIntent(result.value);
      setIntentSignature(signatureAtStart);
      setTerms([...result.value.searchTerms]);
      setConfirmedSuggestions([]);
      pushActivity('assistant', vi ? 'Intent đã được phân tích · hãy kiểm tra gợi ý' : 'Intent parsed · review the suggestions', result.value.summary);
    } catch (caught: any) {
      if (!aborter.signal.aborted) setError(errorCopy(caught?.code, vi, caught?.providerStatus, caught?.validationPath, timeoutSeconds));
    } finally {
      if (controller.current === aborter) controller.current = null;
      setLoading(false);
      setCurrentTask(null);
    }
  };

  const localTaste = useMemo(() => useTaste ? tasteOf(history) : null, [history, useTaste]);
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

  const curate = (pool: readonly AiDjCatalogCandidate[], seed: string) => curateAiDjCandidates({
    candidates: pool,
    target: selectedTarget,
    explicitMode,
    confirmedExclusions,
    isBlocked,
    useListeningTaste: useTaste,
    tasteAvailable: !!localTaste,
    tasteScores: localTasteScores,
    likedIdentities,
    avoidRecentlyPlayed: avoidRecent,
    recentlyPlayedIdentities: recentIdentities,
    seed,
  });

  const search = async () => {
    if (!intentIsCurrent || !intent || terms.length < 1 || terms.length > 2 || terms.some((term) => !term.trim() || term.trim().length > 120) || !sources.length) return;
    setError(''); setActionMessage('');
    const aborter = new AbortController(); controller.current = aborter;
    resetStream();
    const confirmedQueries = terms.map((term) => term.trim());
    pushActivity('user', vi ? 'Bạn xác nhận tìm catalogue' : 'You confirmed catalogue search', `${confirmedQueries.join(' · ')} — ${sources.join(', ')}`);
    pushActivity('status', vi ? 'Đang gửi lệnh tool bắt buộc đến model' : 'Sending the required tool-call request to the model');
    setCurrentTask('tool');
    setLoading(true);
    const sessionId = createAiDjCatalogSearchSessionId();
    const searchSession = registerAiDjCatalogSearchSession(
      { sessionId, queries: confirmedQueries, sources },
      (signal, onProgress) => searchAiDjCatalog(confirmedQueries, sources, signal, timeoutSeconds * 1_000, onProgress)
    );
    try {
      await runAiDjCatalogSearchWithAi({ sessionId, queries: confirmedQueries, sources }, aborter.signal, runCallbacks);
      if (aborter.signal.aborted) {
        setView('compose');
        setActionMessage(vi ? 'Đã huỷ tìm kiếm; chưa thay đổi hàng chờ.' : 'Search cancelled; your queue was not changed.');
        return;
      }
      const result = searchSession.getResult();
      if (!result) throw Object.assign(new Error('Search tool did not return an app-owned result'), { code: 'tool_error' });
      const ranked = curate(result.candidates, `${requestId}:0`);
      setCatalogResult(result);
      setCandidatePool(result.candidates);
      setCuration(ranked);
      setPreviewTracks([...ranked.tracks]);
      setReserveTracks([...ranked.reserve]);
      setAlternate(0);
      setView(ranked.tracks.length ? 'preview' : 'no_results');
    } catch (caught: any) {
      if (aborter.signal.aborted) {
        setView('compose');
      } else if (caught?.code === 'invalid_output' || caught?.code === 'policy_rejected' || caught?.code === 'invalid_response') {
        setError(vi
          ? 'Model không gọi đúng tool tìm catalogue (cần đúng 1 lần gọi với cụm từ và nguồn bạn đã xác nhận). Chưa tìm catalogue nào; hãy thử lại hoặc dùng model hỗ trợ function calling.'
          : 'The model did not make exactly one valid catalogue-tool call with your confirmed terms and sources. No catalogue search ran; retry or use a model that supports function calling.');
        setView('compose');
      } else if (caught?.code === 'provider_request_rejected') {
        setError(vi
          ? `Provider từ chối yêu cầu tool${caught?.providerStatus ? ` (HTTP ${caught.providerStatus})` : ''}. Kiểm tra model có hỗ trợ function calling/JSON Schema và API format đã chọn; chưa tìm catalogue nào.`
          : `The provider rejected the tool request${caught?.providerStatus ? ` (HTTP ${caught.providerStatus})` : ''}. Check function-calling/JSON Schema support and the selected API format; no catalogue search ran.`);
        setView('compose');
      } else if (caught?.code === 'timeout') {
        setError(vi
          ? `Tool AI hoặc tìm catalogue vượt quá thời hạn ${timeoutSeconds} giây. Giảm số nguồn đã chọn hoặc tăng thời hạn trong AI & Quyền riêng tư; hàng chờ không đổi.`
          : `The AI tool call or catalogue search exceeded the ${timeoutSeconds}-second deadline. Reduce selected sources or raise the timeout in AI & Privacy; your queue is unchanged.`);
        setView('compose');
      } else if (['offline', 'unauthorized', 'rate_limited', 'provider_error', 'incomplete_response', 'provider_refused'].includes(caught?.code)) {
        setError(errorCopy(caught?.code, vi, caught?.providerStatus, caught?.validationPath, timeoutSeconds));
        setView('compose');
      } else {
        setError(vi ? 'Không thể chạy tool tìm catalogue. Cụm từ và hàng chờ vẫn được giữ nguyên.' : 'The catalogue tool could not run. Your confirmed terms and queue were preserved.');
        setView('compose');
      }
    } finally {
      searchSession.dispose();
      if (controller.current === aborter) controller.current = null;
      setLoading(false);
      setCurrentTask(null);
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

  const finalTracks = () => filterAiDjReviewedTracks(previewTracks, {
    confirmedExclusions, explicitMode, isBlocked, avoidRecentlyPlayed: avoidRecent,
    recentlyPlayedIdentities: recentIdentities,
  });

  const doPlay = async () => {
    const safe = finalTracks();
    setQueueConfirm(null);
    if (!safe.length) { setError(vi ? 'Danh sách không còn bài hợp lệ; hãy tạo lại preview.' : 'No reviewed tracks remain. Regenerate the preview.'); return; }
    try {
      await playTrack(safe[0], safe);
      setIsPlayerOpen(true);
      onDismiss();
    } catch {
      setError(vi ? 'Không thể bắt đầu phát. Hàng chờ hiện tại được giữ nguyên.' : 'Could not start playback. Your current queue was preserved.');
    }
  };

  const addToQueue = () => {
    const safe = finalTracks();
    const existing = new Set(queue.map(aiDjTrackIdentity));
    const append = allowDuplicates ? safe : safe.filter((track) => !existing.has(aiDjTrackIdentity(track)));
    const skipped = safe.length - append.length;
    if (!append.length) {
      setQueueConfirm(null);
      setActionMessage(vi ? `Không có bài mới để thêm${skipped ? ` · đã bỏ qua ${skipped} bài trùng` : ''}.` : `No new tracks to add${skipped ? ` · skipped ${skipped} duplicates` : ''}.`);
      return;
    }
    queueTracks(append);
    setQueueConfirm(null);
    setActionMessage(vi ? `Đã thêm ${append.length} bài${skipped ? ` · bỏ qua ${skipped} bài trùng` : ''}.` : `Added ${append.length} tracks${skipped ? ` · skipped ${skipped} duplicates` : ''}.`);
  };

  const savePlaylist = () => {
    const safe = finalTracks();
    const name = playlistName.trim();
    if (!safe.length || !name || name.length > 80) {
      setError(vi ? 'Nhập tên playlist (tối đa 80 ký tự) và giữ ít nhất một bài.' : 'Enter a playlist name (up to 80 characters) and keep at least one track.');
      return;
    }
    try {
      savePlaylistFromTracks(name, safe, `${vi ? 'AI DJ ·' : 'AI DJ ·'} ${safe.length} ${vi ? 'bài' : 'tracks'}`);
      setActionMessage(vi ? 'Đã lưu playlist trên thiết bị.' : 'Playlist saved on this device.');
    } catch {
      setError(vi ? 'Không lưu được playlist.' : 'Could not save the playlist.');
    }
  };

  const duration = previewTracks.reduce((sum, track) => sum + (!track.durationEstimated && track.durationSec > 0 ? track.durationSec : 0), 0);
  const durationUnknown = previewTracks.filter((track) => track.durationEstimated || !track.durationSec).length;
  const targetMetNow = selectedTarget === 'auto' ? previewTracks.length >= 12 : duration >= Number(selectedTarget) * 60;
  const aiAvailability = !endpointReady
    ? (vi ? 'Chưa cấu hình endpoint/model.' : 'Endpoint/model not configured.')
    : !aiReady
      ? (vi ? 'AI hoặc AI DJ đang tắt.' : 'AI or AI DJ is disabled.')
      : !consentReady
        ? (vi ? 'Chưa bật đồng ý gửi prompt.' : 'Prompt consent is off.')
        : '';
  return (
    <SheetModal
      visible={visible}
      onClose={onDismiss}
      title={view === 'preview' || view === 'no_results' ? (vi ? 'Mix của bạn' : 'Your mix') : (vi ? 'Tạo mix theo ý bạn' : 'Describe a mix')}
      subtitle="AI DJ"
      closeLabel={vi ? 'Đóng AI DJ' : 'Close AI DJ'}
    >
      <ScrollView ref={stageScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Animated.View style={[styles.stageContent, { opacity: stageOpacity, transform: [{ translateY: stageOffset }] }]}>
        {view === 'compose' ? (
          <>
            <LinearGradient colors={[UI.gold + '20', '#6F4C9E22', UI.fg(0.025)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
              <View style={styles.heroIcon}><Ionicons name="sparkles" size={23} color={UI.gold} /></View>
              <View style={styles.heroCopy}>
                <Text style={styles.heroEyebrow}>{vi ? 'AI DJ · MIX THEO CÁCH CỦA BẠN' : 'AI DJ · YOUR PERSONAL MIX'}</Text>
                <Text style={styles.heroTitle}>{vi ? 'Bắt đúng mood.' : 'Find your sound.'}</Text>
                <Text style={styles.heroBody}>{vi ? 'Mô tả cảm giác, xem lại ý định, rồi tự chọn bài trước khi phát.' : 'Describe the mood, review the intent, then choose tracks before playback.'}</Text>
              </View>
              <View style={styles.heroBadge}>
                <Equalizer active={false} reduced={reduceMotion} />
                <Text style={styles.heroBadgeText}>{vi ? 'BẠN CẦM NHỊP' : 'YOUR CALL'}</Text>
              </View>
            </LinearGradient>
            {!allGuardsReady ? <View style={styles.setupStatus}>
              <Ionicons name="information-circle-outline" size={17} color={UI.gold} />
              <Text style={styles.setupStatusText}>{aiAvailability} {vi ? 'Mix It vẫn dùng riêng, không cần AI.' : 'Mix It remains separate and works without AI.'}</Text>
              <Tap onPress={onOpenSettings} accessibilityRole="button"><Text style={styles.link}>{vi ? 'Thiết lập' : 'Setup'}</Text></Tap>
            </View> : <View style={styles.setupStatusReady}>
              <Ionicons name="shield-checkmark-outline" size={16} color="#62C697" />
              <Text style={styles.setupStatusReadyText}>{vi ? 'Endpoint, model và đồng ý đã sẵn sàng' : 'Endpoint, model, and consent are ready'}</Text>
              <Text style={styles.setupLatency}>{timeoutSeconds}s max</Text>
              <Tap onPress={onOpenSettings} accessibilityRole="button"><Text style={styles.link}>{vi ? 'Cài đặt' : 'Settings'}</Text></Tap>
            </View>}
            <View style={styles.notice} accessibilityRole="summary">
              <Ionicons name="shield-checkmark-outline" size={18} color={UI.gold} />
              <Text style={styles.noticeText}>
                {vi ? 'Tiếp tục gửi yêu cầu và system prompt đến endpoint AI. Sau khi duyệt intent và bấm Tìm bài, endpoint AI nhận lại cụm từ/nguồn bạn xác nhận để gọi tool; tool chỉ tìm trên catalogue được chọn. Lịch sử nghe, kết quả catalogue và stream URL không gửi đến model.' : 'Continue sends your request and system prompt to the AI endpoint. After you review the intent and press Find tracks, that endpoint receives your confirmed terms and sources for a tool call; the tool searches only the selected catalogues. Listening history, catalogue results, and stream URLs are never sent to the model.'}
              </Text>
            </View>
            <LiveActivity
              vi={vi} activity={activity} streamText={streamText} streamSummary={streamSummary}
              toolPreview={toolPreview} currentTask={currentTask} hasIntent={!!intent} showRaw={showRawStream}
              onToggleRaw={() => setShowRawStream((shown) => !shown)}
            />
            <View style={styles.quickGuide}>
              <Text style={styles.quickGuideTitle}>{vi ? 'Cách dùng' : 'How it works'}</Text>
              <Text style={styles.quickGuideText}>{vi ? '1  Cài endpoint, model và API key trong Cài đặt → AI & Quyền riêng tư.' : '1  Set an endpoint, model, and API key in Settings → AI & Privacy.'}</Text>
              <Text style={styles.quickGuideText}>{vi ? '2  Bật AI + AI DJ và đồng ý gửi prompt đến đúng endpoint.' : '2  Enable AI + AI DJ and consent to sending prompts to that endpoint.'}</Text>
              <Text style={styles.quickGuideText}>{vi ? '3  Mô tả → xem/sửa ý định → Tìm bài → duyệt rồi chọn Phát, Thêm hoặc Lưu.' : '3  Describe → review/edit intent → Find tracks → review, then Play, Add, or Save.'}</Text>
            </View>
            <View style={styles.composeCard}>
            <Text style={styles.cardHeading}>{vi ? 'Mô tả mix' : 'Describe the mix'}</Text>
            <Text style={styles.sectionTitle}>{vi ? 'Bạn muốn nghe gì?' : 'What would you like to hear?'}</Text>
            <TextInput value={prompt} onChangeText={setPrompt} placeholder={vi ? 'Ví dụ: Indie Việt nhẹ nhàng, không có ballad buồn…' : 'For example: mellow Vietnamese indie, no sad ballads…'} placeholderTextColor={UI.text3} multiline textAlignVertical="top" accessibilityLabel={vi ? 'Mô tả mix, tối đa 500 ký tự' : 'Describe a mix, up to 500 characters'} style={styles.prompt} />
            <View style={styles.counterRow}>
              <Text style={[styles.helper, overLimit && styles.error]}>{overLimit ? vi ? 'Yêu cầu vượt quá 500 ký tự' : 'Request exceeds 500 characters' : vi ? 'Không tự rút gọn nội dung' : 'Text will not be silently shortened'}</Text>
              <Text style={[styles.counter, overLimit && styles.error]}>{prompt.trim().length}/500</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {(vi ? ['Indie Việt', 'Acoustic nhẹ', 'Bắt đầu từ nghệ sĩ…'] : ['Vietnamese indie', 'Soft acoustic', 'Start from an artist…']).map((example) => <Tap key={example} onPress={() => setPrompt((current) => current ? `${current}, ${example}` : example)} style={styles.chip}><Text style={styles.chipText}>{example}</Text></Tap>)}
            </ScrollView>
            <Text style={styles.sectionTitle}>{vi ? 'Phải tránh (nghệ sĩ/bài hát chính xác, mỗi dòng một mục)' : 'Must avoid (exact artist/song, one per line)'}</Text>
            <TextInput value={mustAvoid} onChangeText={setMustAvoid} placeholder={vi ? 'Tên nghệ sĩ hoặc bài hát cần tránh' : 'Artist or song names to avoid'} placeholderTextColor={UI.text3} multiline style={[styles.prompt, styles.avoidInput]} accessibilityLabel={vi ? 'Các nghệ sĩ hoặc bài hát bắt buộc tránh' : 'Must-avoid artists or songs'} />
            </View>
            <View style={styles.composeCard}>
            <Text style={styles.cardHeading}>{vi ? 'Điều chỉnh lựa chọn' : 'Tune your mix'}</Text>
            <Text style={styles.sectionTitle}>{vi ? 'Thời lượng mục tiêu' : 'Target length'}</Text>
            <View style={styles.chipRowWrap}>
              {TARGETS.map((value) => {
                const selected = target === value && customTarget.length === 0;
                return <Tap key={String(value)} onPress={() => useTarget(value)} style={[styles.chip, selected && styles.chipSelected]} accessibilityRole="button" accessibilityState={{ selected }}><Text style={[styles.chipText, selected && styles.chipTextSelected]}>{value === 'auto' ? 'Auto · 12' : `${value} ${vi ? 'phút' : 'min'}`}</Text></Tap>;
              })}
              <TextInput value={customTarget} onChangeText={(value) => { setCustomTarget(value.replace(/[^0-9]/g, '').slice(0, 3)); setTarget('auto'); }} keyboardType="number-pad" placeholder={vi ? '15–180 phút' : '15–180 min'} placeholderTextColor={UI.text3} accessibilityLabel={vi ? 'Thời lượng tuỳ chỉnh 15–180 phút' : 'Custom length 15–180 minutes'} style={[styles.customInput, customTarget.length > 0 && !validCustom && styles.customInputError]} />
            </View>
            {customTarget.length > 0 && !validCustom ? <Text style={styles.error}>{vi ? 'Nhập số phút từ 15 đến 180' : 'Enter 15 to 180 minutes'}</Text> : null}
            <Text style={styles.sectionTitle}>{vi ? 'Nguồn tìm kiếm đang bật' : 'Enabled catalogue sources'}</Text>
            {availableSources.length ? <View style={styles.chipRowWrap}>{availableSources.map((source) => {
              const selected = sources.includes(source);
              return <Tap key={source} onPress={() => toggleSource(source)} style={[styles.chip, selected && styles.chipSelected]} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`${SOURCE_LABELS[source][vi ? 'vi' : 'en']}, ${selected ? vi ? 'đã chọn' : 'selected' : vi ? 'chưa chọn' : 'not selected'}`}><Text style={[styles.chipText, selected && styles.chipTextSelected]}>{SOURCE_LABELS[source][vi ? 'vi' : 'en']}</Text></Tap>;
            })}</View> : <Text style={styles.helper}>{vi ? 'Chưa bật nguồn catalogue nào.' : 'No catalogue source is enabled.'}</Text>}
            <Text style={styles.sectionTitle}>{vi ? 'Tuỳ chọn riêng cho lần này' : 'Per-mix options'}</Text>
            <ToggleRow label={vi ? 'Dùng gu nghe của tôi (chỉ trên thiết bị)' : 'Use my listening taste (on-device only)'} value={useTaste} onChange={setUseTaste} />
            <ToggleRow label={vi ? 'Tránh bài đã nghe trong 30 ngày qua' : 'Avoid tracks played in the last 30 days'} value={avoidRecent} onChange={setAvoidRecent} />
            {useTaste && !localTaste ? <Text style={styles.helper}>{vi ? 'Chưa đủ dữ liệu gu nghe (cần tối thiểu 20 lượt nghe và 3 nghệ sĩ); mix sẽ xếp hạng theo yêu cầu/catalogue.' : 'Not enough taste evidence (at least 20 plays and 3 artists); ranking will remain request/catalogue-led.'}</Text> : null}
            <Text style={styles.sectionTitle}>{vi ? 'Nội dung explicit' : 'Explicit-content handling'}</Text>
            <View style={styles.modeGroup}>{([
              ['default', vi ? 'Mặc định' : 'Default'],
              ['exclude_known_explicit', vi ? 'Loại bài được đánh dấu explicit' : 'Exclude known explicit'],
              ['metadata_confirmed_clean', vi ? 'Chỉ metadata xác nhận sạch' : 'Only metadata-confirmed clean'],
            ] as const).map(([value, label]) => <Tap key={value} onPress={() => setExplicitMode(value)} style={[styles.modeRow, explicitMode === value && styles.modeSelected]} accessibilityRole="radio" accessibilityState={{ selected: explicitMode === value }}><Ionicons name={explicitMode === value ? 'radio-button-on' : 'radio-button-off'} size={18} color={explicitMode === value ? UI.gold : UI.text3} /><Text style={styles.modeText}>{label}</Text></Tap>)}</View>
            </View>
            {intent ? (
              <View style={styles.intentReviewCard}>
                <View style={styles.reviewHeader}>
                  <View style={styles.reviewIcon}><Ionicons name="sparkles" size={18} color={UI.gold} /></View>
                  <View style={styles.reviewHeaderCopy}>
                    <Text style={styles.cardHeading}>{vi ? 'AI đang hiểu yêu cầu của bạn' : 'AI interpretation'}</Text>
                    <Text style={styles.helper}>{vi ? 'Đây là nội dung model thực sự sinh ra. Hãy sửa trước khi tìm.' : 'This is the model output. Review or edit it before searching.'}</Text>
                  </View>
                </View>
                <MarkdownBlock text={intent.summary} />
                {!intentIsCurrent ? <Text style={styles.warningText}>{vi ? 'Yêu cầu hoặc tuỳ chọn đã đổi. Hãy phân tích lại trước khi tìm.' : 'Your request or options changed. Re-analyze before searching.'}</Text> : null}
                {intent.needsClarification ? <View style={styles.warningBox}><Text style={styles.warningTitle}>{vi ? 'Cần làm rõ' : 'Clarification needed'}</Text><MarkdownBlock text={intent.clarificationQuestion || ''} /><Text style={styles.helper}>{vi ? 'Chưa tìm catalogue nào.' : 'No catalogue search has run.'}</Text></View> : null}
                {intent.uncertainties.length ? <Text style={styles.helper}>{vi ? `Điểm model chưa chắc: ${intent.uncertainties.join(' · ')}` : `Model uncertainties: ${intent.uncertainties.join(' · ')}`}</Text> : null}
                <Text style={styles.sectionTitle}>{vi ? 'Cụm tìm kiếm được đề xuất · có thể sửa' : 'Proposed catalogue terms · editable'}</Text>
                {terms.map((term, index) => <TextInput key={`term${index}`} value={term} onChangeText={(value) => setTerms((current) => current.map((item, i) => i === index ? value : item))} placeholder={vi ? 'Cụm từ tìm kiếm' : 'Search term'} placeholderTextColor={UI.text3} style={styles.termField} accessibilityLabel={`${vi ? 'Cụm từ tìm kiếm' : 'Search term'} ${index + 1}`} />)}
                <Text style={styles.helper}>{terms.some((term) => term.length > 120) ? (vi ? 'Mỗi cụm từ tối đa 120 ký tự.' : 'Each term must be at most 120 characters.') : vi ? `Nguồn đã chọn: ${sources.map((source) => SOURCE_LABELS[source].vi).join(', ')} · tối đa 2 cụm từ.` : `Selected sources: ${sources.map((source) => SOURCE_LABELS[source].en).join(', ')} · up to 2 terms.`}</Text>
                {intent.proposedExclusions.length ? <>
                  <Text style={styles.sectionTitle}>{vi ? 'Gợi ý cần tránh · chỉ mục bạn xác nhận mới có hiệu lực' : 'Suggested exclusions · only checked items are applied'}</Text>
                  {intent.proposedExclusions.map((suggestion) => {
                    const checked = confirmedSuggestions.includes(suggestion);
                    return <Tap key={suggestion} onPress={() => setConfirmedSuggestions((current) => checked ? current.filter((item) => item !== suggestion) : [...current, suggestion])} style={styles.suggestionRow} accessibilityRole="checkbox" accessibilityState={{ checked }}><Ionicons name={checked ? 'checkbox' : 'square-outline'} size={19} color={checked ? UI.gold : UI.text3} /><Text style={styles.modeText}>{suggestion}</Text></Tap>;
                  })}
                </> : null}
                {confirmedExclusions.length ? <Text style={styles.helper}>{vi ? `Đang áp dụng ${confirmedExclusions.length} mục loại trừ đã xác nhận.` : `Applying ${confirmedExclusions.length} confirmed exclusions.`}</Text> : null}
                <ActionButton disabled={loading || !intentIsCurrent || intent.needsClarification || !sources.length || terms.length < 1 || terms.some((term) => !term.trim() || term.length > 120)} label={vi ? 'Gọi tool tìm catalogue bằng các mục này' : 'Run catalogue tool with these reviewed terms'} onPress={() => void search()} primary />
              </View>
            ) : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <ActionButton disabled={loading || !prompt.trim() || overLimit || !sources.length || (customTarget.length > 0 && !validCustom)} label={intent ? (vi ? 'Phân tích lại yêu cầu' : 'Re-analyze request') : (vi ? 'Hỏi AI phân tích yêu cầu' : 'Ask AI to analyze')} onPress={() => void interpret()} primary={!intent} />
            {loading ? <View style={styles.loadingCard}><Equalizer active={!reduceMotion} reduced={reduceMotion} /><View style={styles.loadingCopy}><Text style={styles.loadingTitle}>{currentTask === 'tool' ? (vi ? 'Đang stream lệnh tool và tìm catalogue…' : 'Streaming tool call and searching catalogues…') : (vi ? 'Đang stream câu trả lời từ model…' : 'Streaming the model response…')}</Text><Text style={styles.helper}>{vi ? `Thời hạn bạn đặt: ${timeoutSeconds} giây. Nội dung và hoạt động hiện dần bên trên; có thể huỷ.` : `Your configured deadline: ${timeoutSeconds} seconds. Text and activity appear live above; you can cancel.`}</Text></View><Tap onPress={() => controller.current?.abort()} style={styles.cancelButton}><Text style={styles.link}>{vi ? 'Huỷ' : 'Cancel'}</Text></Tap></View> : null}
            <ActionButton label={vi ? 'Dùng Mix It 1 chạm' : 'Use one-tap Mix It'} onPress={onUseStandardMix} />
            <Text style={styles.footerNote}>{vi ? 'Mix It 1 chạm vẫn là luồng riêng, không gọi AI DJ.' : 'One-tap Mix It remains separate and does not invoke AI DJ.'}</Text>
          </>
        ) : null}

        {(view === 'preview' || view === 'no_results') ? (
          <>
            <LiveActivity
              vi={vi} activity={activity} streamText={streamText} streamSummary={streamSummary}
              toolPreview={toolPreview} currentTask={currentTask} hasIntent={!!intent} showRaw={showRawStream}
              onToggleRaw={() => setShowRawStream((shown) => !shown)}
            />
            <View style={styles.previewSummary}>
              <Text style={styles.previewTitle}>{view === 'no_results' ? (vi ? 'Chưa tìm được bài phù hợp' : 'No matching tracks') : `${previewTracks.length} ${vi ? 'bài' : 'tracks'} · ${vi ? 'khoảng' : 'about'} ${Math.round(duration / 60)} ${vi ? 'phút' : 'min'}${durationUnknown ? ' ≈' : ''}`}</Text>
              <Text style={styles.helper}>{vi ? 'Đã tìm thấy trong catalogue, chưa kiểm tra khả năng phát. Kết quả và provenance chỉ ở trên thiết bị.' : 'Found in catalogues, not playback-verified. Results and source provenance stay on this device.'}</Text>
              {!targetMetNow ? <Text style={styles.helper}>{vi ? 'Chưa đạt thời lượng/số bài mục tiêu; không tự nới bộ lọc.' : 'Target length/count not met; filters were not relaxed.'}</Text> : null}
              {curation?.unknownDurationCount ? <Text style={styles.helper}>{vi ? `${curation.unknownDurationCount} bài có thời lượng ước lượng/không rõ.` : `${curation.unknownDurationCount} tracks have estimated/unknown duration.`}</Text> : null}
            </View>
            {catalogResult?.sources.map((source) => <Text key={source.sourceId} style={source.status === 'failed' || source.status === 'timed_out' || source.status === 'partial' ? styles.warningText : styles.helper}>{SOURCE_LABELS[source.sourceId][vi ? 'vi' : 'en']}: {source.status === 'success' ? (vi ? 'có kết quả' : 'results') : source.status === 'empty' ? (vi ? 'không có kết quả' : 'no results') : source.status === 'partial' ? (vi ? 'kết quả một phần' : 'partial') : source.status === 'timed_out' ? (vi ? 'hết thời gian' : 'timed out') : source.status === 'cancelled' ? (vi ? 'đã huỷ' : 'cancelled') : (vi ? 'lỗi nguồn' : 'source error')} · {source.resultCount}</Text>)}
            {previewTracks.map((track, index) => {
              const provenance = candidatePool.find((candidate) => candidate.track.id === track.id)?.matches.map((match) => SOURCE_LABELS[match.sourceId][vi ? 'vi' : 'en']).filter((name, idx, all) => all.indexOf(name) === idx).join(', ');
              const runtime = track.durationSec > 0 ? `${track.durationEstimated ? '≈ ' : ''}${Math.floor(track.durationSec / 60)}:${String(track.durationSec % 60).padStart(2, '0')}` : (vi ? 'Chưa rõ thời lượng' : 'Duration unknown');
              return <View key={`${track.id}:${index}`} style={styles.trackRow} accessibilityLabel={`${track.title}, ${track.artist}`}>
                {track.artworkUrl ? <Image source={{ uri: track.artworkUrl }} style={styles.trackArtwork} resizeMode="cover" accessibilityIgnoresInvertColors /> : <View style={styles.trackArtworkFallback}><Ionicons name="musical-note" size={18} color={UI.text3} /></View>}
                <View style={styles.trackCopy}>
                  <Text numberOfLines={1} style={styles.trackTitle}>{track.title}</Text>
                  <Text numberOfLines={1} style={styles.trackArtist}>{track.artist}</Text>
                  <Text style={styles.helper}>{vi ? 'Tìm thấy qua' : 'Found via'} {provenance || SOURCE_LABELS[track.source as AiDjCatalogSource]?.[vi ? 'vi' : 'en'] || track.source} · {runtime}</Text>
                </View>
                <Tap onPress={() => replaceTrack(index)} accessibilityRole="button" accessibilityLabel={`${vi ? 'Thay bài' : 'Replace track'}: ${track.title}`} style={styles.removeButton}><Ionicons name="swap-horizontal" size={17} color={UI.gold} /></Tap>
                <Tap onPress={() => setPreviewTracks((current) => current.filter((_, i) => i !== index))} accessibilityRole="button" accessibilityLabel={`${vi ? 'Bỏ khỏi preview' : 'Remove from preview'}: ${track.title}`} style={styles.removeButton}><Ionicons name="close" size={17} color={UI.text2} /></Tap>
              </View>;
            })}
            {view === 'no_results' ? <View style={styles.buttonRow}><ActionButton label={vi ? 'Sửa intent' : 'Edit intent'} onPress={() => setView('compose')} /><ActionButton label={vi ? 'Dùng Mix It 1 chạm' : 'Use one-tap Mix It'} onPress={onUseStandardMix} primary /></View> : null}
            {view === 'preview' && previewTracks.length ? <>
              <Text style={styles.sectionTitle}>{vi ? 'Lưu tên playlist' : 'Playlist name'}</Text>
              <TextInput value={playlistName} onChangeText={setPlaylistName} maxLength={80} style={styles.termField} accessibilityLabel={vi ? 'Tên playlist đã chọn' : 'Playlist name'} />
              <View style={styles.buttonRow}>
                <ActionButton label={vi ? 'Thử danh sách khác' : 'Try another mix'} onPress={tryAnother} />
                <ActionButton label={vi ? 'Lưu playlist' : 'Save playlist'} onPress={savePlaylist} />
              </View>
              <View style={styles.buttonRow}>
                <ActionButton label={vi ? 'Thêm vào hàng chờ' : 'Add to queue'} onPress={() => { setAllowDuplicates(false); setQueueConfirm('add'); }} />
                <ActionButton label={vi ? 'Phát mix' : 'Play mix'} onPress={() => queue.length ? setQueueConfirm('play') : void doPlay()} primary />
              </View>
            </> : null}
            {queueConfirm ? <View style={styles.confirmBox}>
              {queueConfirm === 'play' ? <>
                <Text style={styles.warningTitle}>{vi ? 'Mix này sẽ thay hàng chờ hiện tại. Tiếp tục?' : 'This mix will replace the current queue. Continue?'}</Text>
                <View style={styles.buttonRow}><ActionButton label={vi ? 'Huỷ' : 'Cancel'} onPress={() => setQueueConfirm(null)} /><ActionButton label={vi ? 'Thay hàng chờ' : 'Replace queue'} onPress={() => void doPlay()} primary /></View>
              </> : <>
                <Text style={styles.warningTitle}>{vi ? 'Thêm các bài đã xem vào hàng chờ?' : 'Add these reviewed tracks to the queue?'}</Text>
                <ToggleRow label={vi ? 'Cho phép bài trùng với hàng chờ' : 'Allow duplicates already in the queue'} value={allowDuplicates} onChange={setAllowDuplicates} />
                <View style={styles.buttonRow}><ActionButton label={vi ? 'Huỷ' : 'Cancel'} onPress={() => setQueueConfirm(null)} /><ActionButton label={vi ? 'Thêm bài' : 'Add tracks'} onPress={addToQueue} primary /></View>
              </>}
            </View> : null}
            {actionMessage ? <Text style={styles.success}>{actionMessage}</Text> : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
          </>
        ) : null}
        </Animated.View>
      </ScrollView>
    </SheetModal>
  );
};

const LiveActivity: React.FC<{
  vi: boolean;
  activity: readonly ActivityEntry[];
  streamText: string;
  streamSummary: string;
  toolPreview: ToolCallPreview | null;
  currentTask: 'intent' | 'tool' | null;
  hasIntent: boolean;
  showRaw: boolean;
  onToggleRaw: () => void;
}> = ({ vi, activity, streamText, streamSummary, toolPreview, currentTask, showRaw, onToggleRaw, hasIntent }) => (
  <View style={styles.liveCard} accessibilityRole="summary">
    <View style={styles.liveHeader}>
      <View style={[styles.livePulse, currentTask && styles.livePulseActive]} />
      <View style={styles.liveHeaderCopy}>
        <Text style={styles.liveTitle}>{vi ? 'Phiên AI trực tiếp' : 'Live AI session'}</Text>
        <Text style={styles.liveSubtitle}>{currentTask === 'intent'
          ? (vi ? 'Đang stream nội dung model theo thời gian thực' : 'Streaming model output in real time')
          : currentTask === 'tool'
            ? (vi ? 'Đang theo dõi lệnh gọi tool và nguồn catalogue' : 'Watching the tool call and catalogue sources')
            : (vi ? 'Yêu cầu, đầu ra và thao tác thật sẽ hiện theo thứ tự tại đây' : 'Real requests, output, and actions appear here in order')}</Text>
      </View>
      {currentTask ? <Equalizer active reduced={false} /> : <Ionicons name="radio-outline" size={18} color={UI.text3} />}
    </View>

    {activity.length ? <View style={styles.activityList}>
      {activity.slice(-10).map((entry) => {
        const icon = entry.kind === 'user' ? 'person-outline' : entry.kind === 'tool' ? 'construct-outline' : entry.kind === 'source' ? 'search-outline' : entry.kind === 'result' ? 'checkmark-circle-outline' : entry.kind === 'error' ? 'alert-circle-outline' : 'sparkles-outline';
        const color = entry.kind === 'error' ? '#E68181' : entry.kind === 'result' ? '#62C697' : entry.kind === 'tool' || entry.kind === 'source' ? UI.gold : UI.text3;
        return <View key={entry.id} style={styles.activityItem}>
          <View style={[styles.activityIcon, { borderColor: color + '44', backgroundColor: color + '12' }]}><Ionicons name={icon as any} size={13} color={color} /></View>
          <View style={styles.activityCopy}>
            <View style={styles.activityTitleRow}><Text style={styles.activityTitle}>{entry.title}</Text><Text style={styles.activityTime}>{new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</Text></View>
            {entry.detail ? <Text style={styles.activityDetail}>{entry.detail}</Text> : null}
          </View>
        </View>;
      })}
    </View> : <Text style={styles.liveEmpty}>{vi ? 'Khi bạn hỏi AI, yêu cầu gửi đi, token trả về và lệnh tool sẽ xuất hiện tại đây — không dựng tiến trình giả.' : 'When you ask AI, the sent request, returned tokens, and tool calls appear here — no simulated progress.'}</Text>}

    {currentTask ? <View style={styles.streamBubble}>
      <View style={styles.streamLabelRow}><Text style={styles.streamLabel}>{currentTask === 'intent' ? (vi ? 'ĐẦU RA MODEL · LIVE' : 'MODEL OUTPUT · LIVE') : (vi ? 'VĂN BẢN MODEL · LIVE' : 'MODEL TEXT · LIVE')}</Text>{streamText ? <Text style={styles.streamCount}>{streamText.length.toLocaleString()} chars</Text> : null}</View>
      {currentTask === 'intent' && streamSummary
        ? <MarkdownBlock text={streamSummary} />
        : streamText
          ? <MarkdownBlock text={streamText} />
          : <Text style={styles.streamPlaceholder}>{vi ? 'Đang chờ token đầu tiên từ endpoint…' : 'Waiting for the first token from the endpoint…'}</Text>}
      {streamSummary && !hasIntent ? <Text style={styles.liveCursor}>▍</Text> : null}
    </View> : null}

    {toolPreview ? <View style={styles.toolCallCard}>
      <View style={styles.streamLabelRow}><Text style={styles.streamLabel}>{vi ? 'FUNCTION CALL THẬT' : 'LIVE FUNCTION CALL'}</Text><Text style={toolPreview.phase === 'running' ? styles.runningBadge : styles.safeBadge}>{toolPreview.phase === 'running' ? (vi ? 'ĐANG CHẠY' : 'RUNNING') : toolPreview.phase === 'completed' ? (vi ? 'HOÀN TẤT' : 'COMPLETED') : (vi ? 'ĐANG ĐỀ XUẤT' : 'PROPOSED')}</Text></View>
      <Text style={styles.toolName}>{toolPreview.toolId}</Text>
      <Text style={styles.toolCode}>{toolPreview.argumentsText || (vi ? 'Đang nhận đối số…' : 'Receiving arguments…')}</Text>
      <Text style={styles.helper}>{vi ? 'sessionId nội bộ đã được ẩn. Chỉ terms và sources bạn duyệt mới được dispatch; không có quyền phát/lưu bài.' : 'Internal session ID is hidden. Only your reviewed terms and sources are dispatched; no playback or save permission is granted.'}</Text>
    </View> : null}

    {currentTask === 'tool' && !toolPreview ? <View style={styles.toolWaiting}><Equalizer active reduced={false} /><Text style={styles.helper}>{vi ? 'Model chưa phát lệnh tool; chờ phản hồi thật từ endpoint.' : 'No tool command has arrived yet; waiting for the endpoint response.'}</Text></View> : null}

    {streamText ? <>
      <Tap onPress={onToggleRaw} feedback="opacity" accessibilityRole="button"><Text style={styles.link}>{showRaw ? (vi ? 'Ẩn raw stream' : 'Hide raw stream') : (vi ? 'Xem raw stream token' : 'Inspect raw streamed tokens')}</Text></Tap>
      {showRaw ? <Text selectable style={styles.rawStream}>{streamText}</Text> : null}
    </> : null}
  </View>
);

const MarkdownBlock: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.replace(/\r/g, '').split('\n').slice(0, 40);
  const renderInline = (line: string) => {
    const pattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*|_[^_]+_)/g;
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    for (const match of line.matchAll(pattern)) {
      const index = match.index ?? 0;
      if (index > cursor) parts.push(line.slice(cursor, index));
      const value = match[0];
      const isBold = value.startsWith('**') || value.startsWith('__');
      const isCode = value.startsWith('`');
      const body = isBold ? value.slice(2, -2) : isCode ? value.slice(1, -1) : value.slice(1, -1);
      parts.push(<Text key={`${index}:${value}`} style={isCode ? styles.markdownCode : isBold ? styles.markdownStrong : styles.markdownEmphasis}>{body}</Text>);
      cursor = index + value.length;
    }
    if (cursor < line.length) parts.push(line.slice(cursor));
    return parts;
  };
  return <View style={styles.markdownBlock}>
    {lines.map((raw, index) => {
      const line = raw.trimEnd();
      if (!line.trim()) return null;
      const heading = /^(#{1,3})\s+(.+)$/.exec(line);
      const bullet = /^[-*]\s+(.+)$/.exec(line);
      const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
      const quote = /^>\s*(.*)$/.exec(line);
      if (heading) return <Text key={index} style={styles.markdownHeading}>{renderInline(heading[2])}</Text>;
      if (bullet || numbered) return <Text key={index} style={styles.markdownListLine}><Text style={styles.markdownBullet}>{bullet ? '•  ' : `${line.match(/^\d+/)?.[0]}.  `}</Text>{renderInline((bullet || numbered)![1])}</Text>;
      if (quote) return <Text key={index} style={styles.markdownQuote}>{renderInline(quote[1])}</Text>;
      return <Text key={index} style={styles.markdownText}>{renderInline(line)}</Text>;
    })}
  </View>;
};

const Equalizer: React.FC<{ active: boolean; reduced: boolean; large?: boolean }> = ({ active, reduced, large = false }) => {
  const bars = useRef([0.35, 0.72, 0.48, 0.88].map((value) => new Animated.Value(value))).current;
  useEffect(() => {
    if (!active || reduced) {
      bars.forEach((bar, index) => bar.setValue([0.35, 0.72, 0.48, 0.88][index]));
      return;
    }
    const loops = bars.map((bar, index) => Animated.loop(Animated.sequence([
      Animated.delay(index * 75),
      Animated.timing(bar, { toValue: index % 2 ? 0.26 : 1, duration: 280 + index * 28, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(bar, { toValue: index % 2 ? 0.96 : 0.32, duration: 360 + index * 24, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ])));
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [active, bars, reduced]);
  return (
    <View style={[styles.equalizer, large && styles.equalizerLarge]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {bars.map((bar, index) => <Animated.View key={index} style={[styles.equalizerBar, large && styles.equalizerBarLarge, { transform: [{ scaleY: bar }] }]} />)}
    </View>
  );
};

const ToggleRow: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void }> = ({ label, value, onChange }) => (
  <View style={styles.toggleRow}><Text style={styles.toggleLabel}>{label}</Text><Switch value={value} onValueChange={onChange} trackColor={{ false: UI.fg(0.16), true: UI.gold }} thumbColor={value ? UI.text : UI.text2} accessibilityLabel={label} /></View>
);

const ActionButton: React.FC<{ disabled?: boolean; label: string; onPress: () => void; primary?: boolean }> = ({ disabled, label, onPress, primary }) => (
  <Tap onPress={onPress} disabled={disabled} style={[styles.actionButton, primary && styles.primaryButton, disabled && { opacity: 0.45 }]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}><Text style={[styles.actionText, primary && { color: UI.bg }]}>{label}</Text></Tap>
);

const styles = themedSheet(() => ({
  content: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 42, gap: 12 },
  stageContent: { gap: 11 },
  intentReviewCard: { padding: 14, gap: 10, borderRadius: 18, borderWidth: 1, borderColor: UI.gold + '45', backgroundColor: UI.gold + '08' },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '18' },
  reviewHeaderCopy: { flex: 1, gap: 3 },
  liveCard: { padding: 13, gap: 11, borderRadius: 17, borderWidth: 1, borderColor: UI.fg(0.12), backgroundColor: UI.fg(0.035) },
  liveHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  livePulse: { width: 9, height: 9, borderRadius: 5, backgroundColor: UI.text3 },
  livePulseActive: { backgroundColor: '#62C697', shadowColor: '#62C697', shadowOpacity: 0.8, shadowRadius: 5, elevation: 2 },
  liveHeaderCopy: { flex: 1, gap: 2 },
  liveTitle: { color: UI.text, fontSize: 13, fontWeight: '800' },
  liveSubtitle: { color: UI.text3, fontSize: 10.5, lineHeight: 14 },
  liveEmpty: { color: UI.text3, fontSize: 11, lineHeight: 16 },
  activityList: { gap: 8 },
  activityItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  activityIcon: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, marginTop: 1 },
  activityCopy: { flex: 1, gap: 2 },
  activityTitleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  activityTitle: { color: UI.text2, fontSize: 11, fontWeight: '700', flex: 1 },
  activityTime: { color: UI.text3, fontSize: 9, fontVariant: ['tabular-nums'] },
  activityDetail: { color: UI.text3, fontSize: 10, lineHeight: 14 },
  streamBubble: { gap: 8, padding: 10, borderRadius: 13, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.bg + '99' },
  streamLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  streamLabel: { color: UI.gold, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
  streamCount: { color: UI.text3, fontSize: 9, fontVariant: ['tabular-nums'] },
  streamPlaceholder: { color: UI.text3, fontSize: 11, fontStyle: 'italic', lineHeight: 16 },
  liveCursor: { color: UI.gold, fontSize: 15 },
  toolCallCard: { gap: 8, padding: 10, borderRadius: 13, borderWidth: 1, borderColor: UI.gold + '40', backgroundColor: UI.gold + '07' },
  toolName: { color: UI.text, fontSize: 12, fontWeight: '800' },
  toolCode: { color: '#C9D5E7', fontSize: 10, lineHeight: 15, fontFamily: 'monospace' },
  runningBadge: { color: '#62C697', fontSize: 8, fontWeight: '900', letterSpacing: 0.7 },
  safeBadge: { color: UI.gold, fontSize: 8, fontWeight: '900', letterSpacing: 0.7 },
  toolWaiting: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 8 },
  rawStream: { color: UI.text3, fontSize: 9, lineHeight: 13, fontFamily: 'monospace', maxHeight: 180 },
  markdownBlock: { gap: 5 },
  markdownText: { color: UI.text2, fontSize: 12, lineHeight: 18 },
  markdownHeading: { color: UI.text, fontSize: 13, fontWeight: '800', marginTop: 3 },
  markdownListLine: { color: UI.text2, fontSize: 11.5, lineHeight: 17, paddingLeft: 3 },
  markdownBullet: { color: UI.gold, fontWeight: '900' },
  markdownQuote: { color: UI.text2, fontSize: 11.5, lineHeight: 17, borderLeftWidth: 2, borderLeftColor: UI.gold, paddingLeft: 8 },
  markdownStrong: { color: UI.text, fontWeight: '800' },
  markdownEmphasis: { color: UI.text2, fontStyle: 'italic' },
  markdownCode: { color: UI.gold, fontFamily: 'monospace', backgroundColor: UI.fg(0.08) },
  progressRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 8, paddingBottom: 4 },
  progressStep: { minWidth: 64, alignItems: 'center', gap: 5 },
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
  heroBadge: { minWidth: 48, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 5, paddingVertical: 8, borderRadius: 13, backgroundColor: '#07070B44', borderWidth: 1, borderColor: '#FFFFFF14' },
  heroBadgeText: { color: UI.text2, fontSize: 7, fontWeight: '900', letterSpacing: 0.6 },
  equalizer: { height: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  equalizerLarge: { height: 46, gap: 5 },
  equalizerBar: { width: 3, height: 17, borderRadius: 2, backgroundColor: UI.gold },
  equalizerBarLarge: { width: 5, height: 40, borderRadius: 3 },
  heroCopy: { flex: 1, gap: 4 },
  heroEyebrow: { color: UI.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  heroTitle: { color: UI.text, fontSize: 23, fontWeight: '900', letterSpacing: -0.4 },
  heroBody: { color: UI.text2, fontSize: 11.5, lineHeight: 16 },
  setupStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 13, backgroundColor: UI.fg(0.04), borderWidth: 1, borderColor: UI.fg(0.08) },
  setupStatusText: { color: UI.text2, flex: 1, fontSize: 11.5, lineHeight: 16 },
  setupStatusReady: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 13, backgroundColor: '#62C6970D', borderWidth: 1, borderColor: '#62C69733' },
  setupStatusReadyText: { color: '#8BD7B4', flex: 1, fontSize: 11.5, fontWeight: '600' },
  setupLatency: { color: UI.text3, fontSize: 10, fontVariant: ['tabular-nums'] },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 13, borderRadius: 14, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.025), marginTop: 1 },
  noticeText: { color: UI.text2, flex: 1, fontSize: 12.5, lineHeight: 18 },
  quickGuide: { paddingHorizontal: 13, paddingVertical: 11, borderRadius: 13, backgroundColor: UI.fg(0.035), borderWidth: 1, borderColor: UI.fg(0.08), gap: 4 },
  composeCard: { padding: 14, borderRadius: 17, borderWidth: 1, borderColor: UI.fg(0.09), backgroundColor: UI.fg(0.025), gap: 8 },
  cardHeading: { color: UI.gold, fontSize: 11, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' },
  quickGuideTitle: { color: UI.gold, fontSize: 10, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' },
  quickGuideText: { color: UI.text2, fontSize: 11, lineHeight: 16 },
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
  footerNote: { color: UI.text3, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 1 },
  intentSummary: { color: UI.text, fontSize: 18, lineHeight: 25, fontWeight: '700', marginVertical: 3, padding: 16, borderRadius: 17, borderWidth: 1, borderColor: UI.gold + '30', backgroundColor: UI.gold + '08' },
  warningBox: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#E9B86155', backgroundColor: '#E9B8610D', gap: 6 },
  warningTitle: { color: UI.gold, fontSize: 13, fontWeight: '800' },
  termField: { minHeight: 42, borderRadius: 12, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.04), color: UI.text, paddingHorizontal: 12, fontSize: 13 },
  suggestionRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: UI.fg(0.06) },
  buttonRow: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 5 },
  actionButton: { minHeight: 42, paddingHorizontal: 13, borderRadius: 13, borderWidth: 1, borderColor: UI.fg(0.14), justifyContent: 'center', alignItems: 'center', backgroundColor: UI.fg(0.035) },
  primaryButton: { backgroundColor: UI.gold, borderColor: UI.gold },
  actionText: { color: UI.text, fontSize: 12, fontWeight: '800' },
  loadingRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 10, borderRadius: 14, backgroundColor: UI.gold + '08' },
  loadingCard: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 17, borderWidth: 1, borderColor: UI.gold + '44', backgroundColor: UI.gold + '09' },
  loadingCopy: { flex: 1, gap: 3 },
  loadingTitle: { color: UI.text, fontSize: 12, fontWeight: '800' },
  searchingCard: { minHeight: 220, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 13, borderRadius: 24, borderWidth: 1, borderColor: UI.gold + '35', backgroundColor: '#14121B' },
  searchingOrb: { width: 92, height: 92, alignItems: 'center', justifyContent: 'center', borderRadius: 46, backgroundColor: UI.gold + '12', borderWidth: 1, borderColor: UI.gold + '36', shadowColor: UI.gold, shadowOpacity: 0.16, shadowRadius: 22, shadowOffset: { width: 0, height: 0 }, elevation: 3 },
  searchingTitle: { color: UI.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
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
  confirmBox: { marginTop: 10, padding: 12, borderWidth: 1, borderColor: UI.gold + '55', borderRadius: 14, gap: 8, backgroundColor: UI.gold + '0A' },
}));
