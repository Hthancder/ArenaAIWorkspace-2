import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { AI_DJ_DEFAULT_SYSTEM_PROMPT } from '../../services/ai-dj/intent';
import {
  AI_DJ_MAX_TIMEOUT_SECONDS,
  AI_DJ_MIN_TIMEOUT_SECONDS,
  loadAiDjPreferences,
  saveAiDjPreferences,
} from '../../services/ai-dj/preferences';
import {
  AI_DJ_POLICY_VERSION,
  grantAiDjPromptConsent,
  loadAiPlatformSettings,
  revokeAiDjPromptConsent,
  saveAiDjProviderConfig,
  setAiDjEnabled,
  setAiMasterEnabled,
} from '../../services/ai/appRuntime';
import { aiApiKeyStore } from '../../services/ai/providers/secureApiKeyStore';
import { isSafeCustomHeaderName, type CustomProviderSecretHeader } from '../../services/ai/providers/apiKeyStoreCore';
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
  const [timeoutDraft, setTimeoutDraft] = useState('30');
  const [appliedTimeoutSeconds, setAppliedTimeoutSeconds] = useState(30);
  const [temperature, setTemperature] = useState(0.2);
  const [behaviorStatus, setBehaviorStatus] = useState('');
  const [behaviorError, setBehaviorError] = useState('');
  const [status, setStatus] = useState('');
  const [errorCode, setErrorCode] = useState<string>();
  const [errorStatus, setErrorStatus] = useState<number>();
  const parsedTimeout = timeoutDraft.trim() ? Number(timeoutDraft) : 30;
  const timeoutSeconds = Number.isInteger(parsedTimeout) ? parsedTimeout : 30;
  const validTimeout = !timeoutDraft.trim() || (Number.isInteger(parsedTimeout) && parsedTimeout >= AI_DJ_MIN_TIMEOUT_SECONDS && parsedTimeout <= AI_DJ_MAX_TIMEOUT_SECONDS);

  useEffect(() => {
    let current = true;
    (async () => {
      const [config, storedSettings, behavior] = await Promise.all([
        customProviderConfigRepository.load(),
        loadAiPlatformSettings(),
        loadAiDjPreferences(),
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
    setBusy(true); setErrorCode(undefined); setErrorStatus(undefined); setStatus('');
    try {
      const apiKey = key || (clearKey ? undefined : await aiApiKeyStore.get());
      const list = await fetchCustomProviderModels(config, apiKey, {}, headerResolution.value);
      setModels(list);
      if (modelMode === 'auto' && (!modelId || !list.some((item) => item.id === modelId))) setModelId(list[0].id);
      setStatus(vi ? `Đã tải ${list.length} model từ endpoint.` : `Fetched ${list.length} models from the endpoint.`);
    } catch (error: any) {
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
    if (recipientChanged || !validEndpoint) { setErrorCode('unsupported'); return; }
    setBusy(true); setErrorCode(undefined);
    try {
      await grantAiDjPromptConsent({ shareLocalTime: shareLocalTimeDraft, shareListeningTaste: shareTasteDraft });
      setSettings((current) => ({ ...current, consented: true, shareLocalTime: shareLocalTimeDraft, shareListeningTaste: shareTasteDraft }));
      setConsentDialog(false);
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

  const saveBehavior = async () => {
    const cleanedPrompt = systemPrompt.trim();
    if (!cleanedPrompt || cleanedPrompt.length > 4_000) {
      setBehaviorError(vi ? 'System prompt không được để trống và tối đa 4.000 ký tự.' : 'The system prompt must not be empty and cannot exceed 4,000 characters.');
      setBehaviorStatus('');
      return;
    }
    if (!validTimeout) {
      setBehaviorError(vi ? `Thời hạn phải từ ${AI_DJ_MIN_TIMEOUT_SECONDS} đến ${AI_DJ_MAX_TIMEOUT_SECONDS} giây, hoặc để trống để dùng 30 giây.` : `Timeout must be ${AI_DJ_MIN_TIMEOUT_SECONDS}–${AI_DJ_MAX_TIMEOUT_SECONDS} seconds, or blank for the 30-second default.`);
      setBehaviorStatus('');
      return;
    }
    setBusy(true); setBehaviorError(''); setBehaviorStatus('');
    try {
      const saved = await saveAiDjPreferences({ systemPrompt: cleanedPrompt, timeoutSeconds, temperature });
      setSystemPrompt(saved.systemPrompt);
      setTimeoutDraft(String(saved.timeoutSeconds));
      setAppliedTimeoutSeconds(saved.timeoutSeconds);
      setBehaviorStatus(vi ? 'Đã lưu hướng dẫn AI DJ và thời hạn chờ.' : 'AI DJ prompt and timeout saved.');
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
        <ActionButton disabled={busy || !validEndpoint} label={vi ? 'Tải model' : 'Fetch models'} onPress={() => void fetchModels()} />
        <ActionButton disabled={busy || !readyToSave} label={vi ? 'Lưu cấu hình' : 'Save config'} onPress={() => void save()} primary />
      </View>
      {busy ? <ActivityIndicator style={{ margin: 8 }} color={UI.gold} /> : null}
      {status ? <Text style={styles.success}>{status}</Text> : null}
      {errorCode ? <Text style={styles.error}>{messageFor(errorCode, vi, errorStatus)}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{vi ? 'Hành vi AI DJ' : 'AI DJ behavior'}</Text>
        <Text style={styles.helper}>{vi ? 'Tuỳ chỉnh hướng dẫn cho bước phân tích intent, thời hạn chờ và độ ngẫu hứng. Bước gọi tool dùng hợp đồng riêng để giữ nguyên cụm từ/nguồn bạn đã duyệt; schema JSON của app vẫn được bảo vệ.' : 'Customize intent-analysis instructions, timeout, and response variation. Tool routing uses a separate fixed contract so reviewed terms/sources stay unchanged; the app’s JSON schema remains protected.'}</Text>
        <Text style={styles.fieldLabel}>{vi ? 'System prompt · phân tích intent' : 'System prompt · intent analysis'}</Text>
        <TextInput
          value={systemPrompt}
          onChangeText={(value) => { setSystemPrompt(value); setBehaviorError(''); setBehaviorStatus(''); }}
          multiline
          textAlignVertical="top"
          maxLength={4_000}
          placeholder={AI_DJ_DEFAULT_SYSTEM_PROMPT}
          placeholderTextColor={UI.text3}
          style={[styles.field, styles.promptField]}
          accessibilityLabel={vi ? 'System prompt của AI DJ' : 'AI DJ system prompt'}
        />
        <Text style={styles.helper}>{vi ? `${systemPrompt.length}/4000 ký tự · chỉ gửi cùng yêu cầu AI DJ sau khi bạn đã đồng ý.` : `${systemPrompt.length}/4000 characters · sent only with an AI DJ request after consent.`}</Text>
        <Text style={styles.fieldLabel}>{vi ? 'Thời hạn chờ AI DJ' : 'AI DJ request timeout'}</Text>
        <View style={styles.timeoutInputRow}>
          <TextInput
            value={timeoutDraft}
            onChangeText={(value) => { setTimeoutDraft(value.replace(/[^0-9]/g, '').slice(0, 4)); setBehaviorError(''); setBehaviorStatus(''); }}
            keyboardType="number-pad"
            placeholder="30"
            placeholderTextColor={UI.text3}
            style={[styles.field, styles.timeoutInput, !validTimeout && styles.invalidField]}
            accessibilityLabel={vi ? 'Thời hạn chờ AI DJ tính bằng giây; để trống dùng 30 giây' : 'AI DJ timeout in seconds; blank uses 30 seconds'}
          />
          <Text style={styles.timeoutUnit}>{vi ? 'giây' : 'seconds'}</Text>
          <ActionButton label={vi ? 'Mặc định 30' : 'Default 30'} onPress={() => { setTimeoutDraft(''); setBehaviorError(''); setBehaviorStatus(''); }} />
        </View>
        <Text style={styles.helper}>{vi ? `Nhập ${AI_DJ_MIN_TIMEOUT_SECONDS}–${AI_DJ_MAX_TIMEOUT_SECONDS} giây. Để trống = 30 giây. Có thể huỷ bất cứ lúc nào.` : `Enter ${AI_DJ_MIN_TIMEOUT_SECONDS}–${AI_DJ_MAX_TIMEOUT_SECONDS} seconds. Blank = 30 seconds. Requests remain cancellable.`}</Text>
        {!validTimeout ? <Text style={styles.error}>{vi ? `Nhập số giây từ ${AI_DJ_MIN_TIMEOUT_SECONDS} đến ${AI_DJ_MAX_TIMEOUT_SECONDS}.` : `Enter a timeout from ${AI_DJ_MIN_TIMEOUT_SECONDS} to ${AI_DJ_MAX_TIMEOUT_SECONDS} seconds.`}</Text> : null}
        <Text style={styles.fieldLabel}>{vi ? 'Độ ngẫu hứng (temperature)' : 'Response variation (temperature)'}</Text>
        <View style={styles.modeRow}>
          {[0, 0.2, 0.4, 0.6, 0.8, 1].map((value) => <ModePill key={value} selected={temperature === value} label={value.toFixed(1)} onPress={() => { setTemperature(value); setBehaviorError(''); setBehaviorStatus(''); }} />)}
        </View>
        <Text style={styles.helper}>{vi ? 'Thấp = kết quả ổn định hơn; cao = cách diễn đạt đa dạng hơn. Hỗ trợ tuỳ model/provider.' : 'Lower is more consistent; higher allows more variation. Support depends on the selected model/provider.'}</Text>
        <View style={styles.buttonRow}>
          <ActionButton disabled={busy} label={vi ? 'Khôi phục mặc định' : 'Restore default'} onPress={() => { setSystemPrompt(AI_DJ_DEFAULT_SYSTEM_PROMPT); setBehaviorError(''); setBehaviorStatus(''); }} />
          <ActionButton disabled={busy || !systemPrompt.trim() || systemPrompt.length > 4_000 || !validTimeout} label={vi ? 'Lưu hành vi AI' : 'Save AI behavior'} onPress={() => void saveBehavior()} primary />
        </View>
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
        <View style={styles.buttonRow}>
          <ActionButton disabled={busy || !validEndpoint || recipientChanged} label={settings.consented ? (vi ? 'Xem quyền chia sẻ' : 'Review sharing') : (vi ? 'Xem và xác nhận' : 'Review and allow')} onPress={openConsentDialog} primary={!settings.consented} />
          {settings.consented ? <ActionButton disabled={busy} label={vi ? 'Thu hồi' : 'Revoke'} onPress={() => void revokeConsent()} /> : null}
        </View>
      </View>
      <Text style={styles.footer}>
        {vi ? 'Bấm “Tạo mix” một lần để AI phân tích yêu cầu rồi tự tìm trong nguồn bạn đã chọn. AI không tự phát, thêm vào hàng chờ hoặc lưu playlist; các thao tác đó vẫn cần bạn chọn.' : 'Press “Build my mix” once and AI will interpret the request and search your selected catalogues automatically. It will not play, queue, or save anything without your choice.'}
      </Text>
      </View>
    </ScrollView>

    <Modal visible={consentDialog} transparent animationType="fade" onRequestClose={() => setConsentDialog(false)}>
      <View style={styles.dialogBackdrop}>
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.dialogIcon}><Ionicons name="shield-checkmark-outline" size={23} color={UI.gold} /></View>
          <Text style={styles.dialogTitle}>{vi ? 'Chọn dữ liệu AI DJ được dùng' : 'Choose what AI DJ can use'}</Text>
          <Text style={styles.dialogBody}>{vi
            ? 'Khi bạn bấm “Tạo mix”, mô tả của bạn và hướng dẫn AI sẽ gửi tới endpoint dưới đây. AI sẽ tự chạy tìm kiếm catalogue sau đó; không cần gọi tool thủ công.'
            : 'When you tap “Build my mix”, your request and AI instructions go to this endpoint. AI then runs the catalogue search automatically; there is no separate tool step.'}</Text>
          <View style={styles.recipientCard}>
            <Text style={styles.dialogEyebrow}>{vi ? 'ENDPOINT NHẬN DỮ LIỆU' : 'AI ENDPOINT'}</Text>
            <Text selectable style={styles.recipientText}>{endpoint || (vi ? 'Chưa cấu hình endpoint' : 'No endpoint configured')}</Text>
          </View>
          <Text style={styles.dialogSectionTitle}>{vi ? 'Luôn gửi khi dùng AI DJ' : 'Always sent when using AI DJ'}</Text>
          <View style={styles.scopeRow}><Ionicons name="checkmark-circle" size={18} color="#62C697" /><Text style={styles.scopeText}>{vi ? 'Mô tả mix, ngôn ngữ và hướng dẫn AI đã lưu.' : 'Your mix request, response language, and saved AI instructions.'}</Text></View>
          <View style={styles.scopeRow}><Ionicons name="checkmark-circle" size={18} color="#62C697" /><Text style={styles.scopeText}>{vi ? 'Cụm tìm kiếm được gửi tới các catalogue bạn chọn trong AI DJ để tra cứu; kết quả trả về xử lý trên thiết bị, không gửi lại cho model.' : 'Search terms go to the catalogues you select in AI DJ for lookup; results are processed on-device and are not sent back to the model.'}</Text></View>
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
  buttonRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 6 },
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
  footer: { color: UI.text3, fontSize: 11, lineHeight: 16, marginTop: 4, paddingHorizontal: 3 },
}));
