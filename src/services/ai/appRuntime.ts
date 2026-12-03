import { AiSettingsRepository } from './settings/settingsRepository';
import { createAiDurableStore } from './contracts/durableAdapter';
import { appDurable } from '../storage/store';
import { AiFeatureRegistry } from './registry/featureRegistry';
import { AiOrchestrator, AiRuntimePolicy } from './runtime/orchestrator';
import { makeAiServiceError } from './runtime/errors';
import { aiDjFeature, type AiDjInputV1, type AiDjIntentV1 } from '../ai-dj/intent';
import { CUSTOM_PROVIDER_ID, createCustomOpenAiCompatibleAdapter } from './providers/customOpenAiCompatible';
import { customProviderConfigRepository } from './providers/customProviderConfig';
import { aiApiKeyStore } from './providers/secureApiKeyStore';

const POLICY_VERSION = 'ai-dj-custom-endpoint-v1';

export const aiSettingsRepository = new AiSettingsRepository(createAiDurableStore(appDurable), {
  featureIds: new Set(['ai-dj']),
  providerIds: new Set([CUSTOM_PROVIDER_ID]),
  modelsForProvider: (providerId) => providerId === CUSTOM_PROVIDER_ID
    ? new Set(customProviderConfigRepository.getCached()?.models.map((model) => model.id) || [])
    : new Set<string>(),
});

export async function loadAiPlatformSettings() {
  await customProviderConfigRepository.load();
  return aiSettingsRepository.load();
}

const providerAdapter = createCustomOpenAiCompatibleAdapter(
  customProviderConfigRepository,
  { getApiKey: () => aiApiKeyStore.get(), getCustomHeaders: () => aiApiKeyStore.getCustomHeaders() }
);

const features = new AiFeatureRegistry();
features.register(aiDjFeature);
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
    if (input.destinationId !== 'ai-inference' || input.providerId !== CUSTOM_PROVIDER_ID ||
      input.featureId !== 'ai-dj' || !input.categories.length || input.categories.some((category) => category !== 'prompt')) {
      throw makeAiServiceError('policy_rejected');
    }
    await customProviderConfigRepository.load();
    const settings = await aiSettingsRepository.load();
    const config = customProviderConfigRepository.getCached();
    const consent = settings.consents.find((entry) =>
      entry.providerId === CUSTOM_PROVIDER_ID && entry.featureId === input.featureId &&
      entry.policyVersion === POLICY_VERSION && entry.categories.includes('prompt')
    );
    if (!config || !settings.masterEnabled || !settings.enabledFeatureIds.includes('ai-dj') ||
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

const tools = { get: () => undefined };
export const aiOrchestrator = new AiOrchestrator({ features, providers, tools, policy });

export function interpretAiDjRequest(input: AiDjInputV1, signal?: AbortSignal): Promise<{ requestId: string; value: AiDjIntentV1 }> {
  return aiOrchestrator.run({ featureId: 'ai-dj', input, signal, replaceExisting: true });
}

export async function saveAiDjProviderConfig(value: unknown) {
  const previous = await customProviderConfigRepository.load();
  const next = await customProviderConfigRepository.save(value);
  if (previous && previous.baseUrl !== next.baseUrl) {
    await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, 'ai-dj');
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
      ? [...new Set([...current.enabledFeatureIds, 'ai-dj'])]
      : current.enabledFeatureIds.filter((id) => id !== 'ai-dj'),
  });
}

export async function setAiMasterEnabled(enabled: boolean) {
  const current = await loadAiPlatformSettings();
  return aiSettingsRepository.save({ ...current, masterEnabled: enabled });
}

export async function grantAiDjPromptConsent() {
  const current = await loadAiPlatformSettings();
  await aiSettingsRepository.save({ ...current, remoteDataCategories: [...new Set([...current.remoteDataCategories, 'prompt'])] });
  return aiSettingsRepository.recordConsent({
    policyVersion: POLICY_VERSION,
    providerId: CUSTOM_PROVIDER_ID,
    featureId: 'ai-dj',
    categories: ['prompt'],
    grantedAt: Date.now(),
  });
}

export async function revokeAiDjPromptConsent() {
  const current = await loadAiPlatformSettings();
  await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, 'ai-dj');
  return aiSettingsRepository.save({ ...current, remoteDataCategories: current.remoteDataCategories.filter((category) => category !== 'prompt') });
}

export const AI_DJ_POLICY_VERSION = POLICY_VERSION;
