import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Switch, Text, TextInput, View } from 'react-native';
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
import {
  fetchCustomProviderModels,
  normalizeCustomProviderConfig,
  validateCustomEndpoint,
  type CustomProviderConfig,
  type CustomProviderModel,
} from '../../services/ai/providers/customOpenAiCompatible';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

type ModelMode = 'manual' | 'auto';

const messageFor = (code: string | undefined, vi: boolean) => {
  if (code === 'unauthorized') return vi ? 'Endpoint từ chối API key hoặc quyền truy cập.' : 'The endpoint rejected the API key or access.';
  if (code === 'offline') return vi ? 'Không kết nối được endpoint. Kiểm tra mạng và URL.' : 'Could not reach the endpoint. Check the network and URL.';
  if (code === 'timeout') return vi ? 'Endpoint phản hồi quá thời hạn.' : 'The endpoint timed out.';
  if (code === 'invalid_response') return vi ? 'Phản hồi không đúng API OpenAI-compatible hoặc danh sách model không hợp lệ.' : 'Response is not valid OpenAI-compatible data or the model list is invalid.';
  if (code === 'rate_limited') return vi ? 'Endpoint đang giới hạn yêu cầu.' : 'The endpoint is rate limiting requests.';
  if (code === 'provider_error') return vi ? 'Endpoint báo lỗi máy chủ khi tải model. Cấu hình endpoint đã được lưu; thử Tải model lại hoặc nhập Model ID thủ công.' : 'The endpoint returned a server error while listing models. The endpoint config was saved; retry Fetch models or enter a model ID manually.';
  if (code === 'api_key_storage_error') return vi ? 'Endpoint đã lưu nhưng không lưu được API key vào kho bảo mật của thiết bị. Hãy thử lại hoặc bỏ trống key nếu endpoint không yêu cầu.' : 'Endpoint saved, but the API key could not be stored in device secure storage. Retry, or leave the key blank if the endpoint does not require one.';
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
  const [models, setModels] = useState<readonly CustomProviderModel[]>([]);
  const [allowInsecureHttp, setAllowInsecureHttp] = useState(false);
  const [settings, setSettings] = useState({ masterEnabled: false, featureEnabled: false, consented: false });
  const [status, setStatus] = useState('');
  const [errorCode, setErrorCode] = useState<string>();

  useEffect(() => {
    let current = true;
    (async () => {
      const [config, storedSettings, secret] = await Promise.all([
        customProviderConfigRepository.load(),
        loadAiPlatformSettings(),
        aiApiKeyStore.get(),
      ]);
      if (!current) return;
      if (config) {
        setEndpoint(config.baseUrl);
        setSavedEndpoint(config.baseUrl);
        setProviderLabel(config.label);
        setModelId(config.modelId || '');
        setModelMode(config.modelMode);
        setAllowInsecureHttp(config.allowInsecureHttp);
        setModels(config.models);
      }
      setApiKeyConfigured(!!secret);
      setSettings({
        masterEnabled: storedSettings.masterEnabled,
        featureEnabled: storedSettings.enabledFeatureIds.includes('ai-dj'),
        consented: storedSettings.consents.some((receipt) => receipt.providerId === 'custom-openai-compatible' && receipt.featureId === 'ai-dj' && receipt.policyVersion === AI_DJ_POLICY_VERSION && receipt.categories.includes('prompt')),
      });
      setLoading(false);
    })().catch(() => { if (current) { setErrorCode('storage_error'); setLoading(false); } });
    return () => { current = false; };
  }, []);

  const draftConfig = (overrides: Partial<CustomProviderConfig> = {}) => ({
    label: providerLabel.trim() || 'Custom provider',
    baseUrl: endpoint.trim(),
    ...(modelId.trim() ? { modelId: modelId.trim() } : {}),
    modelMode,
    allowInsecureHttp,
    models: [...models],
    ...overrides,
  });
  const validEndpoint = !!validateCustomEndpoint(endpoint, allowInsecureHttp);
  const readyToSave = !!providerLabel.trim() && validEndpoint && (modelMode === 'auto' || !!modelId.trim());
  const recipientChanged = validateCustomEndpoint(endpoint, allowInsecureHttp) !== (savedEndpoint || undefined);

  const fetchModels = async (configInput = draftConfig(), key = apiKeyDraft.trim()) => {
    const config = normalizeCustomProviderConfig(configInput);
    if (!config) { setErrorCode('unsupported'); return; }
    setBusy(true); setErrorCode(undefined); setStatus('');
    try {
      const apiKey = key || (clearKey ? undefined : await aiApiKeyStore.get());
      const list = await fetchCustomProviderModels(config, apiKey);
      setModels(list);
      if (modelMode === 'auto' && (!modelId || !list.some((item) => item.id === modelId))) setModelId(list[0].id);
      setStatus(vi ? `Đã tải ${list.length} model từ endpoint.` : `Fetched ${list.length} models from the endpoint.`);
    } catch (error: any) {
      setErrorCode(error?.code || 'provider_error');
    } finally { setBusy(false); }
  };

  const save = async () => {
    const config = normalizeCustomProviderConfig(draftConfig());
    if (!config || (modelMode === 'manual' && !modelId.trim())) { setErrorCode('unsupported'); return; }
    setBusy(true); setErrorCode(undefined); setStatus('');
    let stage: 'save_config' | 'save_key' | 'fetch_models' | 'save_models' = 'save_config';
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
      if (saved.modelMode === 'auto') {
        stage = 'fetch_models';
        const fetched = await fetchCustomProviderModels(saved, apiKeyDraft.trim() || (clearKey ? undefined : await aiApiKeyStore.get()));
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
      }
      const fallbackCode = stage === 'save_key' ? 'api_key_storage_error' : stage === 'fetch_models' ? 'provider_error' : 'storage_error';
      setErrorCode(error?.code || fallbackCode);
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

  const toggleConsent = async (value: boolean) => {
    if (recipientChanged) { setErrorCode('unsupported'); return; }
    setBusy(true); setErrorCode(undefined);
    try {
      if (value) await grantAiDjPromptConsent(); else await revokeAiDjPromptConsent();
      setSettings((current) => ({ ...current, consented: value }));
    } catch (error: any) { setErrorCode(error?.code || 'storage_error'); }
    finally { setBusy(false); }
  };

  if (loading) return <ActivityIndicator style={{ margin: 28 }} color={UI.gold} />;
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.disclosure}>
        <Ionicons name="shield-checkmark-outline" size={20} color={UI.gold} />
        <Text style={styles.body}>
          {vi ? 'AI DJ chỉ gửi yêu cầu tối đa 500 ký tự đến endpoint bạn cấu hình sau khi bạn bật AI và đồng ý. Lịch sử nghe, danh sách bài tìm được và stream URL không gửi đến model.' : 'AI DJ sends only your request (up to 500 characters) to your configured endpoint after you enable AI and consent. Listening history, catalog results, and stream URLs are not sent to the model.'}
        </Text>
      </View>

      <Text style={styles.heading}>{vi ? 'Provider tương thích OpenAI' : 'OpenAI-compatible provider'}</Text>
      <Text style={styles.helper}>{vi ? 'HolySic dùng /chat/completions cho intent JSON và /models để tải danh sách. Endpoint phải tương thích giao thức OpenAI Chat Completions.' : 'HolySic uses /chat/completions for JSON intent and /models for model discovery. The endpoint must implement the OpenAI Chat Completions-compatible protocol.'}</Text>
      <Field label={vi ? 'Tên hiển thị' : 'Display name'} value={providerLabel} onChangeText={setProviderLabel} placeholder="My AI" />
      <Field label={vi ? 'API base URL' : 'API base URL'} value={endpoint} onChangeText={setEndpoint} placeholder="https://api.example.com/v1" autoCapitalize="none" keyboardType="url" />
      {endpoint.trim() && !validEndpoint ? <Text style={styles.error}>{vi ? 'URL không hợp lệ. Dùng HTTPS; không nhập query, fragment hay username/password.' : 'Invalid URL. Use HTTPS; do not include query, fragment, username, or password.'}</Text> : null}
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
      {!aiApiKeyStore.persistentSecurely ? <Text style={styles.warning}>{vi ? 'Trên web, API key chỉ giữ trong bộ nhớ đến khi tải lại trang; không lưu vào localStorage.' : 'On web, the API key stays in memory until reload; it is never stored in localStorage.'}</Text> : null}
      {apiKeyConfigured ? (
        <View style={styles.keyActions}>
          <Text style={styles.helper}>{vi ? 'Đã có API key trong kho bảo mật.' : 'An API key is present in secure storage.'}</Text>
          <Tap onPress={() => setClearKey((value) => !value)} accessibilityRole="button" accessibilityState={{ selected: clearKey }}>
            <Text style={[styles.link, clearKey && styles.error]}>{clearKey ? vi ? 'Huỷ xoá khoá' : 'Keep key' : vi ? 'Xoá khoá đã lưu' : 'Remove saved key'}</Text>
          </Tap>
        </View>
      ) : null}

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
      {errorCode ? <Text style={styles.error}>{messageFor(errorCode, vi)}</Text> : null}

      <Text style={styles.heading}>{vi ? 'Quyền riêng tư & bật AI' : 'Privacy & AI enablement'}</Text>
      <ToggleRow label={vi ? 'Cho phép tính năng AI' : 'Enable AI features'} value={settings.masterEnabled} onChange={(value) => void toggleMaster(value)} />
      <ToggleRow label={vi ? 'Bật AI DJ' : 'Enable AI DJ'} value={settings.featureEnabled} onChange={(value) => void toggleFeature(value)} disabled={!settings.masterEnabled && !settings.featureEnabled} />
      <View style={styles.consentBox}>
        <Text style={styles.rowTitle}>{vi ? 'Đồng ý gửi prompt đến endpoint' : 'Consent to send prompts to this endpoint'}</Text>
        <Text selectable style={styles.helper}>{endpoint || (vi ? 'Chưa cấu hình endpoint' : 'No endpoint configured')}</Text>
        <Text style={styles.helper}>{vi ? `Chính sách ${AI_DJ_POLICY_VERSION}. Đổi endpoint sẽ thu hồi đồng ý.` : `Policy ${AI_DJ_POLICY_VERSION}. Changing the endpoint revokes consent.`}</Text>
        {recipientChanged ? <Text style={styles.warning}>{vi ? 'Endpoint đang sửa chưa lưu; lưu trước rồi xác nhận lại người nhận prompt.' : 'The endpoint edit is unsaved; save it, then re-consent to the prompt recipient.'}</Text> : null}
        <ToggleRow label={vi ? 'Tôi đồng ý gửi prompt AI DJ đến endpoint này' : 'I consent to send AI DJ prompts to this endpoint'} value={settings.consented && !recipientChanged} onChange={(value) => void toggleConsent(value)} disabled={!validEndpoint || recipientChanged} />
      </View>
      <Text style={styles.footer}>
        {vi ? 'Yêu cầu chỉ gửi khi bạn bấm Tiếp tục trong AI DJ. Tải model chỉ gọi endpoint /models sau thao tác rõ ràng hoặc khi bạn lưu ở chế độ Tải tự động.' : 'A prompt is sent only when you press Continue in AI DJ. Model discovery calls /models only after an explicit action or when you save in Auto-fetch mode.'}
      </Text>
    </ScrollView>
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

const styles = themedSheet(() => ({
  content: { paddingHorizontal: 16, paddingBottom: 44, gap: 10 },
  disclosure: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: 15, borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '0B', marginBottom: 8 },
  body: { flex: 1, color: UI.text2, fontSize: 12.5, lineHeight: 18 },
  heading: { color: UI.text, fontSize: 15, fontWeight: '800', marginTop: 16 },
  helper: { color: UI.text3, fontSize: 11.5, lineHeight: 17 },
  fieldWrap: { gap: 5, marginTop: 3 },
  fieldLabel: { color: UI.text2, fontSize: 11.5, fontWeight: '700' },
  field: { minHeight: 43, borderWidth: 1, borderColor: UI.fg(0.14), borderRadius: 12, paddingHorizontal: 12, color: UI.text, backgroundColor: UI.fg(0.04), fontSize: 13 },
  toggleRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: UI.fg(0.07), paddingVertical: 5 },
  rowTitle: { flex: 1, color: UI.text2, fontSize: 12.5, fontWeight: '600' },
  warning: { color: '#E9B861', fontSize: 11.5, lineHeight: 17 },
  keyActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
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
  consentBox: { gap: 6, padding: 12, borderRadius: 13, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.03) },
  footer: { color: UI.text3, fontSize: 11, lineHeight: 16, marginTop: 4 },
}));
