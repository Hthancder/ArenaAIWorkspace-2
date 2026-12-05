import { AiSettingsRepository } from './settings/settingsRepository';
import { createAiDurableStore } from './contracts/durableAdapter';
import { appDurable } from '../storage/store';
import { AiFeatureRegistry } from './registry/featureRegistry';
import { AiOrchestrator, AiRuntimePolicy, type AiRunEvent } from './runtime/orchestrator';
import type { AiStreamEvent } from './contracts/types';
import { makeAiServiceError } from './runtime/errors';
import { aiDjFeature, type AiDjInputV1, type AiDjIntentV1 } from '../ai-dj/intent';
import {
  aiDjSearchFeature,
  aiDjToolRegistry,
  AI_DJ_SEARCH_FEATURE_ID,
  hasActiveAiDjCatalogSearchSession,
  type AiDjCatalogSearchSessionInput,
} from '../ai-dj/searchTool';
import { loadAiDjPreferences } from '../ai-dj/preferences';
import { CUSTOM_PROVIDER_ID, createCustomOpenAiCompatibleAdapter } from './providers/customOpenAiCompatible';
import { customProviderConfigRepository } from './providers/customProviderConfig';
import { aiApiKeyStore } from './providers/secureApiKeyStore';

const POLICY_VERSION = 'ai-dj-custom-endpoint-v2';

export const aiSettingsRepository = new AiSettingsRepository(createAiDurableStore(appDurable), {
  featureIds: new Set(['ai-dj', AI_DJ_SEARCH_FEATURE_ID]),
  providerIds: new Set([CUSTOM_PROVIDER_ID]),
  modelsForProvider: (providerId) => providerId === CUSTOM_PROVIDER_ID
    ? new Set(customProviderConfigRepository.getCached()?.models.map((model) => model.id) || [])
    : new Set<string>(),
});

export async function loadAiPlatformSettings() {
  await customProviderConfigRepository.load();
  const settings = await aiSettingsRepository.load();
  if (settings.enabledFeatureIds.includes('ai-dj') && !settings.enabledFeatureIds.includes(AI_DJ_SEARCH_FEATURE_ID)) {
    return aiSettingsRepository.save({
      ...settings,
      enabledFeatureIds: [...settings.enabledFeatureIds, AI_DJ_SEARCH_FEATURE_ID],
    });
  }
  return settings;
}

const providerAdapter = createCustomOpenAiCompatibleAdapter(
  customProviderConfigRepository,
  { getApiKey: () => aiApiKeyStore.get(), getCustomHeaders: () => aiApiKeyStore.getCustomHeaders() }
);

const features = new AiFeatureRegistry();
features.register(aiDjFeature);
features.register(aiDjSearchFeature);
features.seal();

const policy: AiRuntimePolicy = {
  async resolveConfiguration(featureId) {
    await customProviderConfigRepository.load();
    const settings = await aiSettingsRepository.load();
    const featureEnabled = settings.enabledFeatureIds.includes(featureId);
    const config = customProviderConfigRepository.getCached();
    const configuredProvider = settings.providerProfileId === CUSTOM_PROVIDER_ID && !!config?.modelId;
    return {
      masterEnabled: settings.masterEnabled,
      featureEnabled,
      ...(configuredProvider ? { providerId: CUSTOM_PROVIDER_ID, modelId: settings.modelId || config?.modelId } : {}),
    };
  },
  async authorizeFeature(feature, providerId) {
    await customProviderConfigRepository.load();
    const settings = await aiSettingsRepository.load();
    const config = customProviderConfigRepository.getCached();
    if (!settings.masterEnabled || !settings.enabledFeatureIds.includes(feature.id)) throw makeAiServiceError('disabled');
    if (!config || settings.providerProfileId !== providerId || !settings.modelId) throw makeAiServiceError('unsupported');
    const consent = settings.consents.find((entry) =>
      entry.providerId === providerId && entry.featureId === feature.id &&
      entry.policyVersion === POLICY_VERSION && entry.categories.includes('prompt')
    );
    if (!consent || !settings.remoteDataCategories.includes('prompt')) throw makeAiServiceError('consent_required');
  },
  async authorizeTransfer(input) {
    if (input.signal.aborted) throw makeAiServiceError('cancelled');
    if (input.destinationId === 'ai-dj-catalogue') {
      if (input.featureId !== AI_DJ_SEARCH_FEATURE_ID || input.providerId !== undefined ||
          input.categories.length !== 1 || input.categories[0] !== 'catalogue_query' || !hasActiveAiDjCatalogSearchSession()) {
        throw makeAiServiceError('policy_rejected');
      }
      const config = await customProviderConfigRepository.load();
      const current = await aiSettingsRepository.load();
      const consent = current.consents.some((entry) => entry.providerId === CUSTOM_PROVIDER_ID &&
        entry.featureId === AI_DJ_SEARCH_FEATURE_ID && entry.policyVersion === POLICY_VERSION && entry.categories.includes('prompt'));
      if (!config || current.providerProfileId !== CUSTOM_PROVIDER_ID || current.modelId !== config.modelId ||
          !current.masterEnabled || !current.enabledFeatureIds.includes(AI_DJ_SEARCH_FEATURE_ID) ||
          !current.remoteDataCategories.includes('prompt') || !consent) throw makeAiServiceError('consent_required');
      return;
    }
    if (input.destinationId !== 'ai-inference' || input.providerId !== CUSTOM_PROVIDER_ID ||
      !['ai-dj', AI_DJ_SEARCH_FEATURE_ID].includes(input.featureId) || !input.categories.length || input.categories.some((category) => category !== 'prompt')) {
      throw makeAiServiceError('policy_rejected');
    }
    await customProviderConfigRepository.load();
    const settings = await aiSettingsRepository.load();
    const config = customProviderConfigRepository.getCached();
    const consent = settings.consents.find((entry) =>
      entry.providerId === CUSTOM_PROVIDER_ID && entry.featureId === input.featureId &&
      entry.policyVersion === POLICY_VERSION && entry.categories.includes('prompt')
    );
    if (!config || settings.providerProfileId !== CUSTOM_PROVIDER_ID || settings.modelId !== config.modelId ||
      !settings.masterEnabled || !settings.enabledFeatureIds.includes(input.featureId) ||
      !settings.remoteDataCategories.includes('prompt') || !consent) throw makeAiServiceError('consent_required');
  },
};

const providers = {
  get(providerId: string) { return providerId === CUSTOM_PROVIDER_ID ? providerAdapter : undefined; },
  supportsModel(providerId: string, modelId: string) {
    return providerId === CUSTOM_PROVIDER_ID &&
      (customProviderConfigRepository.getCached()?.models.some((model) => model.id === modelId) ?? false);
  },
};

const tools = { get: (toolId: string) => aiDjToolRegistry.get(toolId) };
export const aiOrchestrator = new AiOrchestrator({ features, providers, tools, policy });

export interface AiDjRunCallbacks {
  readonly onEvent?: (event: AiRunEvent) => void;
  readonly onStreamEvent?: (event: AiStreamEvent) => void;
}

export async function interpretAiDjRequest(
  input: AiDjInputV1,
  signal?: AbortSignal,
  callbacks: AiDjRunCallbacks = {}
): Promise<{ requestId: string; value: AiDjIntentV1 }> {
  const preferences = await loadAiDjPreferences();
  return aiOrchestrator.run({
    featureId: 'ai-dj',
    input: { ...input, systemPrompt: preferences.systemPrompt, temperature: preferences.temperature },
    signal,
    replaceExisting: true,
    deadlineMs: preferences.timeoutSeconds * 1_000,
    ...callbacks,
  });
}

export async function runAiDjCatalogSearchWithAi(
  input: AiDjCatalogSearchSessionInput,
  signal?: AbortSignal,
  callbacks: AiDjRunCallbacks = {}
): Promise<void> {
  const preferences = await loadAiDjPreferences();
  await aiOrchestrator.run({
    featureId: AI_DJ_SEARCH_FEATURE_ID,
    input,
    signal,
    replaceExisting: true,
    deadlineMs: preferences.timeoutSeconds * 1_000,
    ...callbacks,
  });
}

export async function saveAiDjProviderConfig(value: unknown) {
  const previous = await customProviderConfigRepository.load();
  const next = await customProviderConfigRepository.save(value);
  if (previous && previous.baseUrl !== next.baseUrl) {
    await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, 'ai-dj');
    await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, AI_DJ_SEARCH_FEATURE_ID);
  }
  await aiSettingsRepository.save({
    ...(await aiSettingsRepository.load()),
    providerProfileId: CUSTOM_PROVIDER_ID,
    ...(next.modelId ? { modelId: next.modelId } : {}),
  });
  return next;
}

export async function setAiDjEnabled(enabled: boolean) {
  const current = await loadAiPlatformSettings();
  return aiSettingsRepository.save({
    ...current,
    masterEnabled: enabled ? true : current.masterEnabled,
    enabledFeatureIds: enabled
      ? [...new Set([...current.enabledFeatureIds, 'ai-dj', AI_DJ_SEARCH_FEATURE_ID])]
      : current.enabledFeatureIds.filter((id) => id !== 'ai-dj' && id !== AI_DJ_SEARCH_FEATURE_ID),
  });
}

export async function setAiMasterEnabled(enabled: boolean) {
  const current = await loadAiPlatformSettings();
  return aiSettingsRepository.save({ ...current, masterEnabled: enabled });
}

export async function grantAiDjPromptConsent() {
  const current = await loadAiPlatformSettings();
  await aiSettingsRepository.save({ ...current, remoteDataCategories: [...new Set([...current.remoteDataCategories, 'prompt'])] });
  const grantedAt = Date.now();
  try {
    await aiSettingsRepository.recordConsent({
      policyVersion: POLICY_VERSION,
      providerId: CUSTOM_PROVIDER_ID,
      featureId: 'ai-dj',
      categories: ['prompt'],
      grantedAt,
    });
    return await aiSettingsRepository.recordConsent({
      policyVersion: POLICY_VERSION,
      providerId: CUSTOM_PROVIDER_ID,
      featureId: AI_DJ_SEARCH_FEATURE_ID,
      categories: ['prompt'],
      grantedAt,
    });
  } catch (error) {
    await Promise.allSettled([
      aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, 'ai-dj'),
      aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, AI_DJ_SEARCH_FEATURE_ID),
    ]);
    throw error;
  }
}

export async function revokeAiDjPromptConsent() {
  const current = await loadAiPlatformSettings();
  await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, 'ai-dj');
  await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, AI_DJ_SEARCH_FEATURE_ID);
  return aiSettingsRepository.save({ ...current, remoteDataCategories: current.remoteDataCategories.filter((category) => category !== 'prompt') });
}

export const AI_DJ_POLICY_VERSION = POLICY_VERSION;
