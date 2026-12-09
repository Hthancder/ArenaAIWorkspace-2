import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { AI_DJ_DEFAULT_SYSTEM_PROMPT } from '../../services/ai-dj/intent';
import {
  AI_DJ_DEFAULT_TIMEOUT_SECONDS,
  AI_DJ_MAX_TIMEOUT_SECONDS,
  AI_DJ_MIN_TIMEOUT_SECONDS,
  AI_DJ_TIMEOUT_CHOICES,
  loadAiDjPreferences,
  saveAiDjPreferences,
} from '../../services/ai-dj/preferences';
import {
  AI_DJ_POLICY_VERSION,
  aiSettingsRepository,
  clearAllAiData,
  grantAiDjPromptConsent,
  loadAiPlatformSettings,
  revokeAiDjPromptConsent,
  saveAiDjProviderConfig,
  setAiDjEnabled,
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
  CONTEXT_WINDOW_CHOICES,
  DEFAULT_CONTEXT_BUDGET,
  contextSizeOf,
  type AiContextSize,
} from '../../services/ai-dj/contextPlan';
import type { AiDjMemoryNote } from '../../services/ai-dj/memoryNotes';
import { loadAiDjMemoryNotes, saveAiDjMemoryNotes } from '../../services/ai-dj/memoryStore';
import { clearAiDjSessions, loadAiDjSessions, saveAiDjSessions } from '../../services/ai-dj/sessionStore';
import { AI_DJ_SESSION_MAX_AGE_DAYS, pruneSessions, sessionAgeDays } from '../../services/ai-dj/sessions';
import {
  fetchCustomProviderModels,
  normalizeCustomProviderConfig,
  validateCustomEndpoint,
  type CustomProviderApiFormat,
  type CustomProviderConfig,
  type CustomProviderModel,
} from '../../services/ai/providers/customOpenAiCompatible';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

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

export const AiPrivacySettings: React.FC = () => {
  const { prefs } = useHolySic();
  const vi = prefs.language === 'vi';
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [endpoint, setEndpoint] = useState('');
  const [savedEndpoint, setSavedEndpoint] = useState('');
  const [providerLabel, setProviderLabel] = useState('Custom provider');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [modelId, setModelId] = useState('');
  const [modelMode, setModelMode] = useState<ModelMode>('manual');
  const [apiFormat, setApiFormat] = useState<CustomProviderApiFormat>('chat_completions');
  const [headerDrafts, setHeaderDrafts] = useState<HeaderDraft[]>([]);
  const [storedHeaderSecrets, setStoredHeaderSecrets] = useState<readonly CustomProviderSecretHeader[]>([]);
  const [models, setModels] = useState<readonly CustomProviderModel[]>([]);
  const [allowInsecureHttp, setAllowInsecureHttp] = useState(false);
  const [settings, setSettings] = useState({ masterEnabled: false, featureEnabled: false, consented: false, shareLocalTime: false, shareListeningTaste: false });
  const [consentDialog, setConsentDialog] = useState(false);
  const [shareLocalTimeDraft, setShareLocalTimeDraft] = useState(false);
  const [shareTasteDraft, setShareTasteDraft] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState(AI_DJ_DEFAULT_SYSTEM_PROMPT);
  const [timeoutDraft, setTimeoutDraft] = useState(String(AI_DJ_DEFAULT_TIMEOUT_SECONDS));
  const [appliedTimeoutSeconds, setAppliedTimeoutSeconds] = useState(AI_DJ_DEFAULT_TIMEOUT_SECONDS);
  const [temperature, setTemperature] = useState(0.2);
  // Behaviour still has a Save button, so it has to say whether there is anything to save — the old
  // card let you press Save on unchanged values and read "saved", which teaches nothing.
  const [behaviorDirty, setBehaviorDirty] = useState(false);
  const [behaviorAdvancedOpen, setBehaviorAdvancedOpen] = useState(false);
  const TIMEOUT_CHOICES = AI_DJ_TIMEOUT_CHOICES;
  /**
   * The real numbers, kept as state so the advanced panel is exact — but the card only shows two
   * presets. `contextSize` is derived from the stored numbers, so the pill always matches what the
   * chat will actually send.
   */
  const [contextWindowTokens, setContextWindowTokens] = useState(DEFAULT_CONTEXT_BUDGET.contextWindowTokens);
  const [contextSize, setContextSize] = useState<AiContextSize>('standard');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [contextReserve, setContextReserve] = useState(1_024);
  const [contextRatio, setContextRatio] = useState(3);
  const [contextTurns, setContextTurns] = useState(12);
  const [contextStatus, setContextStatus] = useState('');
  const [checkResult, setCheckResult] = useState<
    | { ok: true; latencyMs: number; modelCount: number; note: string }
    | { ok: false; latencyMs: number; code: string; status?: number }
    | null
  >(null);
  // The values as stored, so an unsaved edit can be named instead of silently lost on close.
  const [savedContext, setSavedContext] = useState({ window: 8_192, reserve: 1_024, ratio: 3, turns: 12 });
  const [memorySharing, setMemorySharing] = useState(false);
  // The notes themselves, so "visible and deletable at any time" is true from this screen too and
  // not only from inside a conversation.
  const [memoryNotes, setMemoryNotes] = useState<readonly AiDjMemoryNote[]>([]);
  const [behaviorStatus, setBehaviorStatus] = useState('');
  const [behaviorError, setBehaviorError] = useState('');
  const [status, setStatus] = useState('');
  const [errorCode, setErrorCode] = useState<string>();
  const [errorStatus, setErrorStatus] = useState<number>();
  const parsedTimeout = timeoutDraft.trim() ? Number(timeoutDraft) : AI_DJ_DEFAULT_TIMEOUT_SECONDS;
  const timeoutSeconds = Number.isInteger(parsedTimeout) ? parsedTimeout : AI_DJ_DEFAULT_TIMEOUT_SECONDS;
  const validTimeout = !timeoutDraft.trim() || (Number.isInteger(parsedTimeout) && parsedTimeout >= AI_DJ_MIN_TIMEOUT_SECONDS && parsedTimeout <= AI_DJ_MAX_TIMEOUT_SECONDS);
  // What would be lost if this screen closed right now. Named per setting, because "unsaved changes"
  // makes a person re-read the whole page to find out which one.
  const contextUnsaved = contextWindowTokens !== savedContext.window
    || Math.min(contextReserve, Math.floor(contextWindowTokens / 2)) !== savedContext.reserve
    || contextRatio !== savedContext.ratio
    || contextTurns !== savedContext.turns;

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
        setEndpoint(config.baseUrl);
        setSavedEndpoint(config.baseUrl);
        setProviderLabel(config.label);
        setModelId(config.modelId || '');
        setModelMode(config.modelMode);
        setApiFormat(config.apiFormat || 'chat_completions');
        setAllowInsecureHttp(config.allowInsecureHttp);
        setModels(config.models);
        setHeaderDrafts(config.customHeaderNames.map((name) => makeHeaderDraftFromStored(name)));
      }
      setStoredHeaderSecrets(headerSecrets);
      setSystemPrompt(behavior.systemPrompt);
      setTimeoutDraft(String(behavior.timeoutSeconds));
      setAppliedTimeoutSeconds(behavior.timeoutSeconds);
      setTemperature(behavior.temperature);
      setContextWindowTokens(storedSettings.context.contextWindowTokens);
      setContextSize(contextSizeOf(storedSettings.context));
      setSavedContext({
        window: storedSettings.context.contextWindowTokens,
        reserve: storedSettings.context.reserveForOutputTokens,
        ratio: storedSettings.context.charsPerToken,
        turns: storedSettings.context.maxHistoryTurns,
      });
      setContextReserve(storedSettings.context.reserveForOutputTokens);
      setContextRatio(storedSettings.context.charsPerToken);
      setContextTurns(storedSettings.context.maxHistoryTurns);
      setMemorySharing(storedSettings.memory.useLocally && storedSettings.memory.shareWithProvider);
      setMemoryNotes(savedNotes);
      setApiKeyConfigured(!!secret);
      const consentReceipt = storedSettings.consents.find((receipt) => receipt.providerId === 'custom-openai-compatible' && receipt.featureId === 'ai-dj' && receipt.policyVersion === AI_DJ_POLICY_VERSION);
      setSettings({
        masterEnabled: storedSettings.masterEnabled,
        featureEnabled: storedSettings.enabledFeatureIds.includes('ai-dj'),
        consented: !!consentReceipt?.categories.includes('prompt'),
        shareLocalTime: !!consentReceipt?.categories.includes('local_preference'),
        shareListeningTaste: !!consentReceipt?.categories.includes('listening_history'),
      });
      if (secureError) setErrorCode('secure_storage_unavailable');
      setLoading(false);
    })().catch(() => { if (current) { setErrorCode('storage_error'); setLoading(false); } });
    return () => { current = false; };
  }, []);

  const headerResolution = resolveHeaderDrafts(headerDrafts, storedHeaderSecrets);
  const draftConfig = (overrides: Partial<CustomProviderConfig> = {}) => ({
    label: providerLabel.trim() || 'Custom provider',
    baseUrl: endpoint.trim(),
    apiFormat,
    customHeaderNames: headerDrafts.map((header) => header.name.trim()).filter(Boolean),
    ...(modelId.trim() ? { modelId: modelId.trim() } : {}),
    modelMode,
    allowInsecureHttp,
    models: [...models],
    ...overrides,
  });
  const validEndpoint = !!validateCustomEndpoint(endpoint, allowInsecureHttp);
  const readyToSave = !!providerLabel.trim() && validEndpoint && (modelMode === 'auto' || !!modelId.trim()) && !headerResolution.error;
  const recipientChanged = validateCustomEndpoint(endpoint, allowInsecureHttp) !== (savedEndpoint || undefined);
  const aiDjReady = settings.masterEnabled && settings.featureEnabled && settings.consented && validEndpoint && !!modelId.trim() && !recipientChanged;

  const fetchModels = async (configInput = draftConfig(), key = apiKeyDraft.trim()) => {
    const config = normalizeCustomProviderConfig(configInput);
    if (!config) { setErrorCode('unsupported'); return; }
    if (headerResolution.error || !headerResolution.value) { setErrorCode(headerResolution.error || 'invalid_custom_headers'); return; }
    setBusy(true); setErrorCode(undefined); setErrorStatus(undefined); setStatus(''); setCheckResult(null);
    // One request answers both questions ("does it work?" and "what models are there?"), so there is
    // one button. Two buttons that hit the same URL made people choose between them for no reason.
    const startedAt = Date.now();
    try {
      const apiKey = key || (clearKey ? undefined : await aiApiKeyStore.get());
      const list = await fetchCustomProviderModels(config, apiKey, {}, headerResolution.value);
      setModels(list);
      if (modelMode === 'auto' && (!modelId || !list.some((item) => item.id === modelId))) setModelId(list[0].id);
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
      setCheckResult({
        ok: false,
        latencyMs: Date.now() - startedAt,
        code: error?.code || 'provider_error',
        status: error?.providerStatus,
      });
      setErrorCode(error?.code || 'provider_error');
      setErrorStatus(error?.providerStatus);
    } finally { setBusy(false); }
  };

  const save = async () => {
    if (headerResolution.error || !headerResolution.value) { setErrorCode(headerResolution.error || 'invalid_custom_headers'); return; }
    const config = normalizeCustomProviderConfig(draftConfig({ customHeaderNames: headerResolution.value.map((header) => header.name) }));
    if (!config || (modelMode === 'manual' && !modelId.trim())) { setErrorCode('unsupported'); return; }
    setBusy(true); setErrorCode(undefined); setErrorStatus(undefined); setStatus('');
    let stage: 'save_config' | 'save_key' | 'save_headers' | 'fetch_models' | 'save_models' = 'save_config';
    let configSaved = false;
    try {
      const previous = await customProviderConfigRepository.load();
      const endpointChanged = previous?.baseUrl !== config.baseUrl;
      if (endpointChanged) {
        // Revoke before changing the recipient; if persistence fails, the safer state is no consent.
        await revokeAiDjPromptConsent();
        setSettings((current) => ({ ...current, consented: false }));
      }
      const saved = await saveAiDjProviderConfig(config);
      configSaved = true;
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
      if (saved.modelMode === 'auto') {
        stage = 'fetch_models';
        const fetched = await fetchCustomProviderModels(saved, apiKeyDraft.trim() || (clearKey ? undefined : await aiApiKeyStore.get()), {}, headerResolution.value);
        const chosen = saved.modelId && fetched.some((model) => model.id === saved.modelId) ? saved.modelId : fetched[0].id;
        stage = 'save_models';
        const updated = await saveAiDjProviderConfig({ ...saved, models: fetched, modelId: chosen });
        setModels(updated.models);
        setModelId(chosen);
      }
      setStatus(vi ? 'Đã lưu endpoint và lựa chọn model. API key không nằm trong cài đặt thường.' : 'Endpoint and model settings saved. The API key is not in regular app settings.');
    } catch (error: any) {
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
    } finally { setBusy(false); }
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

  const openConsentDialog = () => {
    setShareLocalTimeDraft(settings.shareLocalTime);
    setShareTasteDraft(settings.shareListeningTaste);
    setConsentDialog(true);
  };

  const saveConsentChoices = async () => {
    // Granting consent is about the recipient, so the refusal has to name the recipient problem.
    // 'unsupported' ("could not complete the action") said nothing a person could act on.
    if (recipientChanged || !validEndpoint) { setErrorCode(!endpoint.trim() ? 'endpoint_missing' : 'invalid_endpoint'); return; }
    setBusy(true); setErrorCode(undefined);
    try {
      const saved = await grantAiDjPromptConsent({ shareLocalTime: shareLocalTimeDraft, shareListeningTaste: shareTasteDraft });
      setSettings((current) => ({ ...current, consented: true, shareLocalTime: shareLocalTimeDraft, shareListeningTaste: shareTasteDraft }));
      setConsentDialog(false);
      // Say it from the settings that were written, not from what we asked for. The chat reads the
      // same object, so what this line reports is exactly what the next message will meet.
      const written = saved.consents.filter((receipt) => receipt.featureId === 'ai-dj' && receipt.policyVersion === AI_DJ_POLICY_VERSION).length;
      setStatus(written === 0
        ? (vi ? 'Đã đồng ý nhưng chưa ghi được vào bộ lưu trữ. Thử lại.' : 'Consent was accepted but could not be stored. Try again.')
        : (vi ? 'Đã lưu sự đồng ý. AI DJ đã sẵn sàng trong khung chat.' : 'Consent saved. AI DJ is ready in the chat.'));
    } catch (error: any) { setErrorCode(error?.code || 'storage_error'); }
    finally { setBusy(false); }
  };

  const revokeConsent = async () => {
    setBusy(true); setErrorCode(undefined);
    try {
      await revokeAiDjPromptConsent();
      setSettings((current) => ({ ...current, consented: false, shareLocalTime: false, shareListeningTaste: false }));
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
   * Notes were the only memory this screen could show, so "your conversations stay on this device
   * for 30 days" was a claim with no way to check it and no way to end it early. Both numbers come
   * from the same functions the chat uses.
   */
  const [stored, setStored] = useState<{ sessions: number; lastTouched: number } | null>(null);
  const [clearState, setClearState] = useState<'idle' | 'confirm' | 'done' | 'failed'>('idle');
  // A second, narrower delete: conversations nobody will reopen. `empty` is a real answer.
  const [oldClear, setOldClear] = useState<'idle' | 'done' | 'empty' | 'failed'>('idle');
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

  // "Delete all conversations" deletes all of them. That is too much for someone who only wants the
  // old ones gone, and the retention rule already exists — so offer it explicitly rather than
  // leaving the count and the 30 days as two facts the person has to connect themselves.
  const deleteOldConversations = async () => {
    setClearState('idle');
    try {
      const sessions = await loadAiDjSessions();
      const { kept, dropped } = pruneSessions(sessions, Date.now(), 0);
      if (dropped > 0) await saveAiDjSessions(kept);
      setOldClear(dropped > 0 ? 'done' : 'empty');
      await refreshStored();
    } catch {
      setOldClear('failed');
    }
  };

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
    // Re-read the screen from storage rather than assuming: whatever was not removed must still be
    // shown, so the person sees the real state instead of an optimistic one.
    const [storedSettings, savedNotes] = await Promise.all([loadAiPlatformSettings(), loadAiDjMemoryNotes()]);
    setSettings({
      masterEnabled: storedSettings.masterEnabled,
      featureEnabled: storedSettings.enabledFeatureIds.includes('ai-dj'),
      consented: false,
      shareLocalTime: false,
      shareListeningTaste: false,
    });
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

  const removeMemoryNote = async (id: string) => {
    const next = memoryNotes.filter((note) => note.id !== id);
    setMemoryNotes(next);
    await saveAiDjMemoryNotes(next);
  };

  const toggleMemorySharing = async (value: boolean) => {
    setMemorySharing(value);
    try {
      const current = await loadAiPlatformSettings();
      await aiSettingsRepository.save({
        ...current,
        // Local use and provider sharing are separate switches by design; this one turns on both,
        // because a note the DJ cannot send is a note it cannot act on.
        localPersonalization: value ? 'allowed' : current.localPersonalization,
        remoteDataCategories: value
          ? [...new Set([...current.remoteDataCategories, 'memory' as const])]
          : current.remoteDataCategories.filter((category) => category !== 'memory'),
        memory: {
          ...current.memory,
          useLocally: value ? true : current.memory.useLocally,
          shareWithProvider: value,
        },
      });
    } catch {
      setMemorySharing(!value);
    }
  };

  /**
   * Pick a preset and save it immediately.
   *
   * No Save button on this card on purpose: two choices with an obvious meaning should apply when
   * tapped, and a failure puts the pill back and says so. A setting that looks changed but is not
   * is worse than one that refused.
   */
  const chooseContextSize = async (size: AiContextSize) => {
    const preset = AI_CONTEXT_SIZE_PRESETS[size];
    const previous = contextSize;
    setContextSize(size);
    setContextWindowTokens(preset.contextWindowTokens);
    setContextReserve(preset.reserveForOutputTokens);
    setContextTurns(preset.maxHistoryTurns);
    try {
      const current = await loadAiPlatformSettings();
      const next = await aiSettingsRepository.save({ ...current, context: preset });
      setContextSize(contextSizeOf(next.context));
      setContextWindowTokens(next.context.contextWindowTokens);
      setSavedContext({
        window: next.context.contextWindowTokens,
        reserve: next.context.reserveForOutputTokens,
        ratio: next.context.charsPerToken,
        turns: next.context.maxHistoryTurns,
      });
      setContextStatus(vi ? 'Đã lưu.' : 'Saved.');
    } catch {
      setContextSize(previous);
      setContextWindowTokens(savedContext.window);
      setContextStatus(vi ? 'Không lưu được — vẫn dùng lựa chọn cũ.' : 'Could not save — still using the previous choice.');
    }
  };

  const saveContext = async () => {
    setContextStatus('');
    try {
      const current = await loadAiPlatformSettings();
      const next = await aiSettingsRepository.save({
        ...current,
        context: {
          contextWindowTokens,
          reserveForOutputTokens: Math.min(contextReserve, Math.floor(contextWindowTokens / 2)),
          charsPerToken: contextRatio,
          maxHistoryTurns: contextTurns,
        },
      });
      setContextWindowTokens(next.context.contextWindowTokens);
      setContextSize(contextSizeOf(next.context));
      setContextReserve(next.context.reserveForOutputTokens);
      setSavedContext({
        window: next.context.contextWindowTokens,
        reserve: next.context.reserveForOutputTokens,
        ratio: next.context.charsPerToken,
        turns: next.context.maxHistoryTurns,
      });
      setContextStatus(vi ? 'Đã lưu ngân sách ngữ cảnh.' : 'Context budget saved.');
    } catch {
      setContextStatus(vi ? 'Không lưu được.' : 'Could not save.');
    }
  };

  const applyTimeoutChoice = (seconds: number) => {
    setTimeoutDraft(String(seconds));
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
      const saved = await saveAiDjPreferences({ systemPrompt: cleanedPrompt, timeoutSeconds, temperature });
      setSystemPrompt(saved.systemPrompt);
      setTimeoutDraft(String(saved.timeoutSeconds));
      setAppliedTimeoutSeconds(saved.timeoutSeconds);
      setBehaviorDirty(false);
      setBehaviorStatus(vi ? 'Đã lưu.' : 'Saved.');
    } catch (error: any) {
      setBehaviorError(messageFor(error?.code || 'storage_error', vi));
    } finally { setBusy(false); }
  };

  if (loading) return <ActivityIndicator style={{ margin: 28 }} color={UI.gold} />;
  return (
    <>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.heroIcon}><Ionicons name="sparkles" size={22} color={UI.gold} /></View>
          <View style={styles.heroCopy}>
            <Text style={styles.heroEyebrow}>{vi ? 'TRUNG TÂM AI' : 'AI CONTROL CENTER'}</Text>
            <Text style={styles.heroTitle}>{vi ? 'AI & Quyền riêng tư' : 'AI & Privacy'}</Text>
          </View>
          <View style={[styles.statusPill, aiDjReady ? styles.statusPillReady : null]}>
            <View style={[styles.statusDot, aiDjReady ? styles.statusDotReady : null]} />
            <Text style={[styles.statusText, aiDjReady ? styles.statusTextReady : null]}>{aiDjReady ? (vi ? 'Sẵn sàng' : 'Ready') : (vi ? 'Chưa thiết lập' : 'Setup needed')}</Text>
          </View>
        </View>
        <Text style={styles.heroDescription}>{vi ? 'Kết nối endpoint của bạn, kiểm soát dữ liệu được gửi và xác nhận người nhận trước khi dùng AI DJ.' : 'Connect your endpoint, control what leaves this device, and confirm the recipient before using AI DJ.'}</Text>
        <View style={styles.heroMeta}><Ionicons name="timer-outline" size={14} color={UI.text3} /><Text style={styles.heroMetaText}>{vi ? `AI DJ chờ tối đa ${appliedTimeoutSeconds} giây · có thể huỷ` : `AI DJ waits up to ${appliedTimeoutSeconds} seconds · cancellable`}</Text></View>
      </View>
      <View style={styles.disclosure}>
        <Ionicons name="shield-checkmark-outline" size={20} color={UI.gold} />
        <Text style={styles.body}>
          {vi ? 'Sau khi bật AI và đồng ý, AI DJ gửi yêu cầu của bạn tới endpoint bạn chọn — ở chế độ mô tả mix: yêu cầu (tối đa 500 ký tự); ở chế độ trò chuyện: tin nhắn (tối đa 2000 ký tự) cùng tối đa 12 lượt gần nhất, và cụm từ tìm kiếm. Kết quả catalogue, track ID và stream URL ở lại trên thiết bị; model chỉ thấy tên bài khi nó tự tìm ra.' : 'After AI is enabled and you consent, AI DJ sends your request to your chosen endpoint — describing a mix sends the request (up to 500 characters); the conversation sends your message (up to 2000 characters) with up to 12 recent turns, plus search terms. Catalogue results, track IDs and stream URLs stay on this device; the model only sees a song title if it searched for it itself.'}
        </Text>
      </View>

      <View style={styles.card}>
      <Text style={styles.cardTitle}>{vi ? 'Kết nối AI' : 'AI connection'}</Text>
      <Text style={styles.heading}>{vi ? 'Provider tương thích OpenAI' : 'OpenAI-compatible provider'}</Text>
      <Text style={styles.helper}>{vi ? 'Chọn Responses API hoặc Chat Completions; tải danh sách model dùng /models theo kiểu OpenAI-compatible.' : 'Choose the Responses API or Chat Completions; model discovery uses the OpenAI-compatible /models endpoint.'}</Text>
      <Field label={vi ? 'Tên hiển thị' : 'Display name'} value={providerLabel} onChangeText={setProviderLabel} placeholder="My AI" />
      <Field label={vi ? 'API base URL' : 'API base URL'} value={endpoint} onChangeText={setEndpoint} placeholder="https://api.example.com/v1" autoCapitalize="none" keyboardType="url" />
      {endpoint.trim() && !validEndpoint ? <Text style={styles.error}>{vi ? 'URL không hợp lệ. Dùng HTTPS; không nhập query, fragment hay username/password.' : 'Invalid URL. Use HTTPS; do not include query, fragment, username, or password.'}</Text> : null}
      <Text style={styles.heading}>{vi ? 'Định dạng API tạo nội dung' : 'Generation API format'}</Text>
      <View style={styles.modeRow}>
        <ModePill selected={apiFormat === 'chat_completions'} label="Chat Completions" onPress={() => setApiFormat('chat_completions')} />
        <ModePill selected={apiFormat === 'responses'} label="Responses" onPress={() => setApiFormat('responses')} />
      </View>
      <Text style={styles.helper}>{vi ? `Yêu cầu gọi ${apiFormat === 'responses' ? '/responses' : '/chat/completions'} trên API base URL đã nhập; tải model gọi /models.` : `Generation uses ${apiFormat === 'responses' ? '/responses' : '/chat/completions'} on the configured API base URL; model discovery uses /models.`}</Text>
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowTitle}>{vi ? 'Cho phép HTTP không mã hoá' : 'Allow unencrypted HTTP'}</Text>
          <Text style={styles.helper}>{vi ? 'Chỉ bật cho endpoint tin cậy trong mạng riêng. API key có thể bị đọc trên đường truyền.' : 'Only for a trusted private-network endpoint. The API key may be readable in transit.'}</Text>
        </View>
        <Switch value={allowInsecureHttp} onValueChange={setAllowInsecureHttp} trackColor={{ false: UI.fg(0.16), true: UI.gold }} />
      </View>
      <Field
        label={vi ? 'API key (lưu riêng, không xuất cùng cài đặt)' : 'API key (stored separately; excluded from settings export)'}
        value={apiKeyDraft}
        onChangeText={setApiKeyDraft}
        placeholder={apiKeyConfigured ? (vi ? 'Đã lưu khoá · nhập để thay thế' : 'Key saved · enter to replace') : (vi ? 'Tuỳ chọn với endpoint không yêu cầu khoá' : 'Optional for endpoints without authentication')}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
      />
      {!aiApiKeyStore.persistentSecurely ? <Text style={styles.warning}>{vi ? 'Trên web, API key và giá trị header chỉ giữ trong bộ nhớ đến khi tải lại trang; không lưu vào localStorage.' : 'On web, API keys and header values stay in memory until reload; they are never stored in localStorage.'}</Text> : null}
      {apiKeyConfigured ? (
        <View style={styles.keyActions}>
          <Text style={styles.helper}>{vi ? 'Đã có API key trong kho bảo mật.' : 'An API key is present in secure storage.'}</Text>
          <Tap onPress={() => setClearKey((value) => !value)} accessibilityRole="button" accessibilityState={{ selected: clearKey }}>
            <Text style={[styles.link, clearKey && styles.error]}>{clearKey ? vi ? 'Huỷ xoá khoá' : 'Keep key' : vi ? 'Xoá khoá đã lưu' : 'Remove saved key'}</Text>
          </Tap>
        </View>
      ) : null}

      <Text style={styles.heading}>{vi ? 'Header yêu cầu tuỳ chỉnh' : 'Custom request headers'}</Text>
      <Text style={styles.helper}>{vi ? 'Header name/value sẽ gửi tới endpoint cả khi tải model lẫn tạo intent. Giá trị được lưu riêng trong kho bảo mật, không xuất cùng cài đặt. Nếu thêm Authorization, header này sẽ thay Bearer token từ trường API key.' : 'Header names and values are sent to this endpoint for model discovery and generation. Values stay in secure storage and are excluded from settings export. A custom Authorization header takes precedence over the API-key Bearer header.'}</Text>
      {headerDrafts.map((header) => {
        const saved = storedHeaderSecrets.some((entry) => entry.name.toLowerCase() === header.name.trim().toLowerCase());
        return <View key={header.id} style={styles.headerLine}>
          <View style={styles.headerField}>
            <Text style={styles.fieldLabel}>{vi ? 'Tên header' : 'Header name'}</Text>
            <TextInput value={header.name} onChangeText={(name) => setHeaderDrafts((rows) => rows.map((row) => row.id === header.id ? { ...row, name } : row))} placeholder="x-api-key" autoCapitalize="none" autoCorrect={false} style={styles.field} accessibilityLabel={vi ? 'Tên header tuỳ chỉnh' : 'Custom header name'} />
          </View>
          <View style={styles.headerField}>
            <Text style={styles.fieldLabel}>{vi ? 'Giá trị bí mật' : 'Secret value'}</Text>
            <TextInput value={header.value} onChangeText={(value) => setHeaderDrafts((rows) => rows.map((row) => row.id === header.id ? { ...row, value } : row))} placeholder={saved ? (vi ? 'Đã lưu · nhập để thay' : 'Saved · enter to replace') : 'value'} secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.field} accessibilityLabel={vi ? 'Giá trị bí mật của header' : 'Custom header secret value'} />
          </View>
          <Tap onPress={() => setHeaderDrafts((rows) => rows.filter((row) => row.id !== header.id))} style={styles.headerRemove} accessibilityRole="button" accessibilityLabel={vi ? 'Xoá header' : 'Remove header'}><Ionicons name="close" size={18} color={UI.text2} /></Tap>
        </View>;
      })}
      {headerResolution.error ? <Text style={styles.error}>{messageFor(headerResolution.error, vi)}</Text> : null}
      <View style={styles.buttonRow}><ActionButton disabled={headerDrafts.length >= 10} label={vi ? 'Thêm header' : 'Add header'} onPress={() => setHeaderDrafts((rows) => [...rows, makeHeaderDraft()])} /></View>

      <Text style={styles.heading}>{vi ? 'Chọn model' : 'Select a model'}</Text>
      <View style={styles.modeRow}>
        <ModePill selected={modelMode === 'manual'} label={vi ? 'Nhập thủ công' : 'Manual'} onPress={() => setModelMode('manual')} />
        <ModePill selected={modelMode === 'auto'} label={vi ? 'Tải tự động' : 'Auto-fetch'} onPress={() => setModelMode('auto')} />
      </View>
      <Field label={modelMode === 'auto' ? (vi ? 'Model đã chọn' : 'Selected model') : (vi ? 'Model ID' : 'Model ID')} value={modelId} onChangeText={setModelId} placeholder={vi ? 'vd. gpt-4o-mini hoặc qwen3:8b' : 'e.g. gpt-4o-mini or qwen3:8b'} autoCapitalize="none" />
      {modelMode === 'auto' && models.length > 0 ? (
        <View style={styles.modelList}>
          {models.slice(0, 30).map((model) => (
            <Tap key={model.id} onPress={() => setModelId(model.id)} style={[styles.modelChip, modelId === model.id && styles.selectedChip]} accessibilityRole="radio" accessibilityState={{ selected: modelId === model.id }}>
              <Text numberOfLines={1} style={[styles.modelText, modelId === model.id && { color: UI.gold }]}>{model.label} · {model.id}</Text>
            </Tap>
          ))}
        </View>
      ) : null}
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
      {status ? <Text style={styles.success}>{status}</Text> : null}
      {errorCode ? <Text style={styles.error}>{messageFor(errorCode, vi, errorStatus)}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{vi ? 'Trí nhớ hội thoại' : 'Conversation memory'}</Text>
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
            label={vi ? 'Vừa phải' : 'Standard'}
            onPress={() => void chooseContextSize('standard')}
          />
          <ModePill
            selected={contextSize === 'big'}
            label={vi ? 'Nhớ lâu hơn' : 'Longer memory'}
            onPress={() => void chooseContextSize('big')}
          />
        </View>
        <Text style={styles.helper}>
          {contextSize === 'big'
            ? vi
              ? 'Gửi tới 40 lượt gần nhất. Chọn mục này nếu endpoint của bạn là model cửa sổ lớn; nếu không, endpoint có thể từ chối yêu cầu dài.'
              : 'Sends up to 40 recent turns. Choose this if your endpoint has a large window; otherwise it may reject long requests.'
            : vi
              ? 'Gửi tới 12 lượt gần nhất — an toàn với hầu hết endpoint, kể cả model nhỏ tự chạy.'
              : 'Sends up to 12 recent turns — safe with almost every endpoint, including small self-hosted models.'}
        </Text>
        <Text style={styles.helper}>
          {vi
            ? 'Khi cuộc trò chuyện dài hơn, phần đầu được lược bớt và DJ nói rõ đã bỏ bao nhiêu lượt. Không cần chỉnh token.'
            : 'When a conversation gets longer, the beginning is left out and the DJ says how many turns it dropped. No token settings to get right.'}
        </Text>
        {contextStatus ? <Text style={styles.helper}>{contextStatus}</Text> : null}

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
            <Text style={styles.helper}>
              {vi
                ? 'Chỉ dành cho người biết rõ model của mình. Đặt sai ở đây có thể làm endpoint từ chối yêu cầu.'
                : 'For people who know their model. A wrong value here can make the endpoint reject requests.'}
            </Text>
            <Text style={styles.fieldLabel}>{vi ? 'Cửa sổ ngữ cảnh (token)' : 'Context window (tokens)'}</Text>
            <View style={styles.chipRow}>
              {CONTEXT_WINDOW_CHOICES.map((choice) => (
                <Tap
                  key={choice}
                  onPress={() => setContextWindowTokens(choice)}
                  style={[styles.chip, contextWindowTokens === choice && styles.chipActive]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.chipText, contextWindowTokens === choice && styles.chipTextActive]}>
                    {choice >= 1_000 ? `${Math.round(choice / 1_000)}k` : String(choice)}
                  </Text>
                </Tap>
              ))}
            </View>
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{vi ? 'Chừa cho câu trả lời' : 'Reserved for the answer'}</Text>
                <TextInput
                  value={String(contextReserve)}
                  onChangeText={(text) => setContextReserve(Number(text.replace(/[^0-9]/g, '')) || 0)}
                  keyboardType="number-pad"
                  style={styles.field}
                  accessibilityLabel={vi ? 'Token chừa cho câu trả lời' : 'Tokens reserved for the answer'}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{vi ? 'Số lượt tối đa' : 'Turns sent at most'}</Text>
                <TextInput
                  value={String(contextTurns)}
                  onChangeText={(text) => setContextTurns(Number(text.replace(/[^0-9]/g, '')) || 0)}
                  keyboardType="number-pad"
                  style={styles.field}
                  accessibilityLabel={vi ? 'Số lượt hội thoại tối đa' : 'Maximum conversation turns'}
                />
              </View>
            </View>
            <Text style={styles.helper}>
              {vi
                ? `Ước lượng: ${contextWindowTokens - Math.min(contextReserve, Math.floor(contextWindowTokens / 2))} token cho hội thoại, ${Math.min(contextReserve, Math.floor(contextWindowTokens / 2))} cho câu trả lời. Lượt cũ nhất bị bỏ trước.`
                : `Estimate: ${contextWindowTokens - Math.min(contextReserve, Math.floor(contextWindowTokens / 2))} tokens for the conversation, ${Math.min(contextReserve, Math.floor(contextWindowTokens / 2))} for the answer. Oldest turns are dropped first.`}
            </Text>
            <Text style={styles.helper}>
              {vi ? `Ước lượng ký tự/token: ${contextRatio} (tiếng Việt tốn token hơn tiếng Anh).` : `Characters per token used for the estimate: ${contextRatio} (Vietnamese costs more tokens than English).`}
            </Text>
            <View style={styles.buttonRow}>
              <ActionButton label={vi ? 'Lưu' : 'Save'} onPress={() => void saveContext()} primary />
            </View>
          </View>
        ) : null}

        <View style={styles.divider} />
        <Text style={styles.fieldLabel}>{vi ? 'Đang lưu trên máy này' : 'Stored on this device'}</Text>
        <Text style={styles.helper}>
          {stored === null
            ? (vi ? 'Không đọc được bộ lưu trữ. Không có gì bị xoá.' : 'Storage could not be read. Nothing was deleted.')
            : stored.sessions === 0
              ? (vi ? 'Không có cuộc trò chuyện nào được lưu.' : 'No conversations are stored.')
              : (vi
                  ? `${stored.sessions} cuộc trò chuyện, tự xoá sau ${AI_DJ_SESSION_MAX_AGE_DAYS} ngày không mở lại${oldestDaysAgo === null ? '' : ` — lâu nhất ${oldestDaysAgo} ngày trước`}.`
                  : `${stored.sessions} conversation${stored.sessions === 1 ? '' : 's'}, removed automatically after ${AI_DJ_SESSION_MAX_AGE_DAYS} days untouched${oldestDaysAgo === null ? '' : ` — oldest ${oldestDaysAgo} days ago`}.`)}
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
        {stored !== null && stored.sessions > 0 ? (
          <View style={styles.buttonRow}>
            <ActionButton
              label={vi ? `Xoá những cuộc cũ hơn ${AI_DJ_SESSION_MAX_AGE_DAYS} ngày` : `Delete ones older than ${AI_DJ_SESSION_MAX_AGE_DAYS} days`}
              onPress={() => void deleteOldConversations()}
            />
          </View>
        ) : null}
        {oldClear !== 'idle' ? (
          <Text style={styles.helper}>
            {oldClear === 'done'
              ? (vi ? 'Đã xoá các cuộc trò chuyện cũ.' : 'Older conversations were deleted.')
              : oldClear === 'empty'
                ? (vi ? `Không có cuộc nào cũ hơn ${AI_DJ_SESSION_MAX_AGE_DAYS} ngày — không xoá gì.` : `Nothing is older than ${AI_DJ_SESSION_MAX_AGE_DAYS} days — nothing was deleted.`)
                : (vi ? 'Không xoá được. Thử lại sau.' : 'Could not delete them. Try again.')}
          </Text>
        ) : null}
        {clearState === 'done' ? (
          <Text style={styles.helper}>{vi ? 'Đã xoá các cuộc trò chuyện khỏi máy này.' : 'Conversations were deleted from this device.'}</Text>
        ) : null}
        {clearState === 'failed' ? (
          <Text style={styles.warning}>{vi ? 'Không xoá được — bộ lưu trữ từ chối thao tác. Thử lại sau.' : 'Could not delete — storage refused the operation. Try again later.'}</Text>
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
            ? 'Ghi chú do chính bạn thêm trong khung chat hoặc ngay dưới đây. Khi tắt, chúng chỉ nằm trên máy. Không có gì được suy đoán từ lịch sử nghe để tạo ghi chú.'
            : 'Notes you add yourself in the chat or right here. When this is off they stay on device. Nothing is inferred from listening history to create a note.'}
        </Text>
        {memoryNotes.length === 0 ? (
          <Text style={styles.helper}>{vi ? 'Chưa có ghi chú nào.' : 'No notes yet.'}</Text>
        ) : (
          memoryNotes.map((note) => (
            <View key={note.id} style={styles.noteRow}>
              <Text style={styles.noteBody} numberOfLines={3}>{note.text}</Text>
              <Tap
                onPress={() => void removeMemoryNote(note.id)}
                accessibilityRole="button"
                accessibilityLabel={`${vi ? 'Xoá ghi chú' : 'Delete note'}: ${note.text}`}
                style={styles.noteRemove}
              >
                <Ionicons name="close" size={15} color={UI.text3} />
              </Tap>
            </View>
          ))
        )}
        {memoryNotes.length ? (
          <Text style={styles.helper}>
            {vi
              ? `${memoryNotes.length} ghi chú · chỉ gửi đi khi công tắc trên đang bật.`
              : `${memoryNotes.length} notes · only sent while the switch above is on.`}
          </Text>
        ) : null}

        <Text style={styles.cardTitle}>{vi ? 'DJ trả lời thế nào' : 'How the DJ answers'}</Text>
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
              selected={timeoutSeconds === choice.seconds}
              label={vi ? choice.vi : choice.en}
              onPress={() => { applyTimeoutChoice(choice.seconds); }}
            />
          ))}
        </View>
        <Text style={styles.helper}>
          {vi
            ? `Chậm hơn mức này thì yêu cầu bị huỷ và bạn có thể thử lại. Mặc định ${AI_DJ_DEFAULT_TIMEOUT_SECONDS} giây.`
            : `Slower than this and the request is cancelled so you can try again. Default ${AI_DJ_DEFAULT_TIMEOUT_SECONDS} seconds.`}
        </Text>

        <Text style={styles.fieldLabel}>{vi ? 'Cách diễn đạt' : 'Wording'}</Text>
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
          accessibilityState={{ expanded: behaviorAdvancedOpen }}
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
                onChangeText={(value) => { setTimeoutDraft(value.replace(/[^0-9]/g, '').slice(0, 4)); setBehaviorDirty(true); setBehaviorError(''); setBehaviorStatus(''); }}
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
      </View>

      <View style={styles.card}>
      <Text style={styles.cardTitle}>{vi ? 'Quyền riêng tư & bật AI' : 'Privacy & AI enablement'}</Text>
      <ToggleRow label={vi ? 'Cho phép tính năng AI' : 'Enable AI features'} value={settings.masterEnabled} onChange={(value) => void toggleMaster(value)} />
      <ToggleRow label={vi ? 'Bật AI DJ' : 'Enable AI DJ'} value={settings.featureEnabled} onChange={(value) => void toggleFeature(value)} disabled={!settings.masterEnabled && !settings.featureEnabled} />
      <Text style={styles.helper}>
        {vi
          ? 'Một tính năng, hai cửa: mô tả một mix để duyệt từng bài, hoặc trò chuyện để DJ tự tìm. Cả hai dùng chung endpoint, đồng ý và giới hạn ở trên.'
          : 'One feature, two doors: describe a mix and review every track, or just talk to the DJ and let it search. Both use the same endpoint, consent and limits above.'}
      </Text>
      <View style={styles.consentBox}>
        <Text style={styles.rowTitle}>{vi ? 'Đồng ý gửi yêu cầu AI DJ và tham số gọi tool' : 'Consent to send AI DJ requests and tool-call parameters'}</Text>
        <Text selectable style={styles.helper}>{endpoint || (vi ? 'Chưa cấu hình endpoint' : 'No endpoint configured')}</Text>
        <Text style={styles.helper}>{vi ? `Chính sách ${AI_DJ_POLICY_VERSION}. Thay endpoint sẽ yêu cầu xác nhận lại.` : `Policy ${AI_DJ_POLICY_VERSION}. Changing the endpoint requires fresh confirmation.`}</Text>
        {recipientChanged ? <Text style={styles.warning}>{vi ? 'Endpoint đang sửa chưa lưu; lưu trước rồi xác nhận người nhận và dữ liệu chia sẻ.' : 'The endpoint edit is unsaved; save it before confirming the recipient and shared data.'}</Text> : null}
        <View style={styles.consentSummary}>
          <View style={[styles.statusDot, settings.consented && !recipientChanged ? styles.statusDotReady : null]} />
          <Text style={styles.helper}>{settings.consented && !recipientChanged
            ? (vi ? `Đã cho phép yêu cầu${settings.shareLocalTime ? ' · giờ địa phương' : ''}${settings.shareListeningTaste ? ' · gu nghe' : ''}.` : `Request allowed${settings.shareLocalTime ? ' · local time' : ''}${settings.shareListeningTaste ? ' · listening taste' : ''}.`)
            : (vi ? 'Chưa xác nhận dữ liệu gửi tới endpoint.' : 'Sharing has not been confirmed for this endpoint.')}</Text>
        </View>
        {!validEndpoint && !recipientChanged ? (
          <Text style={styles.warning}>{vi
            ? 'Chưa có API base URL hợp lệ, nên chưa thể xác nhận người nhận. Điền URL ở thẻ phía trên trước.'
            : 'There is no valid API base URL yet, so a recipient cannot be confirmed. Fill in the URL in the card above first.'}</Text>
        ) : null}
        <View style={styles.buttonRow}>
          <ActionButton disabled={busy || recipientChanged} label={settings.consented ? (vi ? 'Xem quyền chia sẻ' : 'Review sharing') : (vi ? 'Xem và xác nhận' : 'Review and allow')} onPress={openConsentDialog} primary={!settings.consented} />
          {settings.consented ? <ActionButton disabled={busy} label={vi ? 'Thu hồi' : 'Revoke'} onPress={() => void revokeConsent()} /> : null}
        </View>
      </View>
      <Text style={styles.footer}>
        {vi ? 'Bấm “Tạo mix” một lần để AI phân tích yêu cầu rồi tự tìm trong nguồn bạn đã chọn. AI không tự phát, thêm vào hàng chờ hoặc lưu playlist; các thao tác đó vẫn cần bạn chọn.' : 'Press “Build my mix” once and AI will interpret the request and search your selected catalogues automatically. It will not play, queue, or save anything without your choice.'}
      </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{vi ? 'Xoá dữ liệu AI' : 'Delete AI data'}</Text>
        <Text style={styles.helper}>
          {vi
            ? 'Xoá cấu hình endpoint, API key, đồng ý, ghi chú DJ, các cuộc trò chuyện và hướng dẫn AI DJ khỏi thiết bị này. Lịch sử nghe, bài đã thích, playlist, bản tải xuống và thư viện của bạn không bị đụng tới.'
            : 'Removes the endpoint config, API key, consent, the DJ\'s notes, its conversations and its instructions from this device. Your listening history, liked songs, playlists, downloads and library are not touched.'}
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
      </View>
    </ScrollView>

    <Modal visible={consentDialog} transparent animationType="fade" onRequestClose={() => setConsentDialog(false)}>
      <View style={styles.dialogBackdrop}>
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.dialogIcon}><Ionicons name="shield-checkmark-outline" size={23} color={UI.gold} /></View>
          <Text style={styles.dialogTitle}>{vi ? 'Chọn dữ liệu AI DJ được dùng' : 'Choose what AI DJ can use'}</Text>
          <Text style={styles.dialogBody}>{vi
            ? 'Khi bạn bấm “Tạo mix” hoặc nhắn cho DJ, mô tả của bạn và hướng dẫn AI sẽ gửi tới endpoint dưới đây. Nếu yêu cầu đã rõ, AI tự chạy bước tra cứu catalogue ngay sau đó; nếu chưa rõ, AI chỉ hỏi lại và chưa tìm gì.'
            : 'When you tap “Build my mix” or message the DJ, your request and AI instructions go to this endpoint. If the request is clear, AI runs the catalogue lookup straight after; if it is not, it only asks a follow-up and searches nothing.'}</Text>
          <View style={styles.recipientCard}>
            <Text style={styles.dialogEyebrow}>{vi ? 'ENDPOINT NHẬN DỮ LIỆU' : 'AI ENDPOINT'}</Text>
            <Text selectable style={styles.recipientText}>{endpoint || (vi ? 'Chưa cấu hình endpoint' : 'No endpoint configured')}</Text>
          </View>
          <Text style={styles.dialogSectionTitle}>{vi ? 'Luôn gửi khi dùng AI DJ' : 'Always sent when using AI DJ'}</Text>
          <View style={styles.scopeRow}><Ionicons name="checkmark-circle" size={18} color="#62C697" /><Text style={styles.scopeText}>{vi ? 'Mô tả mix, ngôn ngữ và hướng dẫn AI đã lưu.' : 'Your mix request, response language, and saved AI instructions.'}</Text></View>
          <View style={styles.scopeRow}><Ionicons name="checkmark-circle" size={18} color="#62C697" /><Text style={styles.scopeText}>{vi ? 'Cụm tìm kiếm được gửi tới các catalogue bạn chọn trong AI DJ để tra cứu; kết quả trả về xử lý trên thiết bị.' : 'Search terms go to the catalogues you select in AI DJ for lookup; results are processed on-device.'}</Text></View>
          <Text style={styles.dialogSectionTitle}>{vi ? 'Tuỳ chọn cá nhân hoá' : 'Optional personalization'}</Text>
          <ConsentChoiceRow
            label={vi ? 'Giờ địa phương hiện tại' : 'Current local date and time'}
            detail={vi ? 'Giúp chọn nhạc phù hợp thời điểm trong ngày; không gửi vị trí.' : 'Helps match the time of day; your location is not sent.'}
            checked={shareLocalTimeDraft}
            onPress={() => setShareLocalTimeDraft((value) => !value)}
          />
          <ConsentChoiceRow
            label={vi ? 'Gu nghe và bài yêu thích' : 'Listening taste and favourites'}
            detail={vi ? 'Tóm tắt tối đa 90 ngày: nghệ sĩ/thể loại nghe nhiều, bài hay nghe, bài gần đây và bài đã thích. Không gửi ID, thời điểm từng lượt nghe, ảnh bìa hay stream URL.' : 'A compact 90-day summary: top artists/genres, favourite and recent tracks, and liked songs. No IDs, per-play timestamps, artwork, or stream URLs.'}
            checked={shareTasteDraft}
            onPress={() => setShareTasteDraft((value) => !value)}
          />
          <Text style={styles.dialogFootnote}>{vi ? 'Kết quả catalogue và lịch sử nghe thô không gửi tới model. Có thể đổi lựa chọn hoặc thu hồi quyền bất kỳ lúc nào.' : 'Raw listening history and catalogue results are not sent to the model. You can change these choices or revoke consent at any time.'}</Text>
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
    <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={UI.text3} style={styles.field} {...inputProps} />
  </View>
);

const ToggleRow: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }> = ({ label, value, onChange, disabled }) => (
  <View style={[styles.toggleRow, disabled && { opacity: 0.45 }]}>
    <Text style={styles.rowTitle}>{label}</Text>
    <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ false: UI.fg(0.16), true: UI.gold }} />
  </View>
);

const ModePill: React.FC<{ selected: boolean; label: string; onPress: () => void }> = ({ selected, label, onPress }) => (
  <Tap onPress={onPress} style={[styles.modePill, selected && styles.selectedChip]} accessibilityRole="radio" accessibilityState={{ selected }}>
    <Text style={[styles.modeText, selected && { color: UI.gold }]}>{label}</Text>
  </Tap>
);

const ActionButton: React.FC<{ disabled?: boolean; label: string; onPress: () => void; primary?: boolean }> = ({ disabled, label, onPress, primary }) => (
  <Tap onPress={onPress} disabled={disabled} style={[styles.actionButton, primary && styles.primaryButton, disabled && { opacity: 0.45 }]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}>
    <Text style={[styles.actionText, primary && { color: UI.bg }]}>{label}</Text>
  </Tap>
);

const ConsentChoiceRow: React.FC<{ label: string; detail: string; checked: boolean; onPress: () => void }> = ({ label, detail, checked, onPress }) => (
  <Tap onPress={onPress} style={styles.choiceRow} accessibilityRole="checkbox" accessibilityState={{ checked }}>
    <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={21} color={checked ? UI.gold : UI.text3} />
    <View style={styles.choiceCopy}><Text style={styles.choiceTitle}>{label}</Text><Text style={styles.choiceDetail}>{detail}</Text></View>
  </Tap>
);

const styles = themedSheet(() => ({
  content: { paddingHorizontal: 16, paddingTop: 5, paddingBottom: 48, gap: 12 },
  card: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.025), gap: 9 },
  cardTitle: { color: UI.text, fontSize: 15, fontWeight: '800', marginBottom: 2 },
  promptField: { minHeight: 150, maxHeight: 250, paddingTop: 12, lineHeight: 19 },
  hero: { padding: 17, borderRadius: 20, borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '0D', gap: 10, marginBottom: 3 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: UI.gold + '20', alignItems: 'center', justifyContent: 'center' },
  heroCopy: { flex: 1, gap: 2 },
  heroEyebrow: { color: UI.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.25 },
  heroTitle: { color: UI.text, fontSize: 21, fontWeight: '900' },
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
  helper: { color: UI.text3, fontSize: 11.5, lineHeight: 17 },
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
  noteRemove: { paddingHorizontal: 6, paddingVertical: 2 },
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
  modeRow: { flexDirection: 'row', gap: 8 },
  modePill: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: UI.fg(0.14), alignItems: 'center', justifyContent: 'center' },
  selectedChip: { borderColor: UI.gold + 'AA', backgroundColor: UI.gold + '14' },
  modeText: { color: UI.text2, fontSize: 12, fontWeight: '700' },
  modelList: { gap: 5 },
  modelChip: { minHeight: 36, borderWidth: 1, borderColor: UI.fg(0.1), borderRadius: 10, paddingHorizontal: 10, justifyContent: 'center' },
  modelText: { color: UI.text2, fontSize: 11.5 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 9, marginTop: 6 },
  actionButton: { minHeight: 40, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: UI.fg(0.14), justifyContent: 'center', alignItems: 'center' },
  primaryButton: { backgroundColor: UI.gold, borderColor: UI.gold },
  actionText: { color: UI.text, fontSize: 12, fontWeight: '800' },
  consentBox: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: UI.gold + '44', backgroundColor: UI.gold + '08' },
  consentSummary: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 3 },
  dialogBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: '#000000B8' },
  dialogCard: { width: '100%', maxWidth: 520, maxHeight: '92%', padding: 16, borderRadius: 24, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.surface('#111117') },
  dialogScroll: { gap: 12, padding: 4 },
  dialogIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '16' },
  dialogTitle: { color: UI.text, fontSize: 21, fontWeight: '800' },
  dialogBody: { color: UI.text2, fontSize: 12.5, lineHeight: 19 },
  recipientCard: { padding: 12, gap: 5, borderRadius: 14, backgroundColor: UI.fg(0.04), borderWidth: 1, borderColor: UI.fg(0.09) },
  dialogEyebrow: { color: UI.text3, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  recipientText: { color: UI.text, fontSize: 12, lineHeight: 17 },
  dialogSectionTitle: { color: UI.text, fontSize: 12, fontWeight: '800', marginTop: 2 },
  scopeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  scopeText: { flex: 1, color: UI.text2, fontSize: 11.5, lineHeight: 17 },
  choiceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 14, backgroundColor: UI.fg(0.035), borderWidth: 1, borderColor: UI.fg(0.09) },
  choiceCopy: { flex: 1, gap: 4 },
  choiceTitle: { color: UI.text, fontSize: 12, fontWeight: '700' },
  choiceDetail: { color: UI.text3, fontSize: 10.5, lineHeight: 15 },
  dialogFootnote: { color: UI.text3, fontSize: 10.5, lineHeight: 15 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 2 },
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
