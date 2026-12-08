import { AiSettingsRepository } from './settings/settingsRepository';
import { createAiDurableStore } from './contracts/durableAdapter';
import { appDurable } from '../storage/store';
import { AiFeatureRegistry } from './registry/featureRegistry';
import { AiOrchestrator, AiRuntimePolicy, type AiRunEvent } from './runtime/orchestrator';
import type { AiDataCategory, AiStreamEvent, AiToolDefinition } from './contracts/types';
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
import {
  AI_DJ_AGENT_FEATURE_ID,
  aiDjAgentFeature,
  type AiDjAgentInputV1,
  type AiDjAgentOutputV1,
} from '../ai-dj/agent';
import { createAiDjAgentToolRegistry, type AiDjAgentToolHost } from '../ai-dj/agentTools';
import { AI_DJ_AGENT_DEADLINE_MS } from '../ai-dj/agent';
import { CUSTOM_PROVIDER_ID, createCustomOpenAiCompatibleAdapter } from './providers/customOpenAiCompatible';
import { customProviderConfigRepository } from './providers/customProviderConfig';
import { aiApiKeyStore } from './providers/secureApiKeyStore';

const POLICY_VERSION = 'ai-dj-custom-endpoint-v3';

export const aiSettingsRepository = new AiSettingsRepository(createAiDurableStore(appDurable), {
  featureIds: new Set(['ai-dj', AI_DJ_SEARCH_FEATURE_ID, AI_DJ_AGENT_FEATURE_ID]),
  providerIds: new Set([CUSTOM_PROVIDER_ID]),
  modelsForProvider: (providerId) => providerId === CUSTOM_PROVIDER_ID
    ? new Set(customProviderConfigRepository.getCached()?.models.map((model) => model.id) || [])
    : new Set<string>(),
});

export async function loadAiPlatformSettings() {
  await customProviderConfigRepository.load();
  const settings = await aiSettingsRepository.load();
  // Enabling AI DJ turns on the two supporting features it needs; enabling them is never a side
  // effect of anything else, and the user still has to consent before a prompt is sent.
  const needed = [AI_DJ_SEARCH_FEATURE_ID, AI_DJ_AGENT_FEATURE_ID];
  const missing = settings.enabledFeatureIds.includes('ai-dj')
    ? needed.filter((id) => !settings.enabledFeatureIds.includes(id))
    : [];
  if (missing.length) {
    return aiSettingsRepository.save({
      ...settings,
      enabledFeatureIds: [...settings.enabledFeatureIds, ...missing],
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
features.register(aiDjAgentFeature);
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
        entry.featureId === AI_DJ_SEARCH_FEATURE_ID && entry.policyVersion === POLICY_VERSION &&
        entry.categories.includes('prompt') && entry.categories.includes('catalogue_query'));
      if (!config || current.providerProfileId !== CUSTOM_PROVIDER_ID || current.modelId !== config.modelId ||
          !current.masterEnabled || !current.enabledFeatureIds.includes(AI_DJ_SEARCH_FEATURE_ID) ||
          !current.remoteDataCategories.includes('prompt') || !current.remoteDataCategories.includes('catalogue_query') || !consent) throw makeAiServiceError('consent_required');
      return;
    }
    const allowedInferenceCategories: readonly AiDataCategory[] = input.featureId === 'ai-dj'
      ? ['prompt', 'local_preference', 'listening_history']
      : input.featureId === AI_DJ_SEARCH_FEATURE_ID ? ['prompt'] : [];
    if (input.destinationId !== 'ai-inference' || input.providerId !== CUSTOM_PROVIDER_ID ||
      !allowedInferenceCategories.length || !input.categories.length || input.categories.some((category) => !allowedInferenceCategories.includes(category))) {
      throw makeAiServiceError('policy_rejected');
    }
    await customProviderConfigRepository.load();
    const settings = await aiSettingsRepository.load();
    const config = customProviderConfigRepository.getCached();
    const consent = settings.consents.find((entry) =>
      entry.providerId === CUSTOM_PROVIDER_ID && entry.featureId === input.featureId &&
      entry.policyVersion === POLICY_VERSION && input.categories.every((category) => entry.categories.includes(category))
    );
    if (!config || settings.providerProfileId !== CUSTOM_PROVIDER_ID || settings.modelId !== config.modelId ||
      !settings.masterEnabled || !settings.enabledFeatureIds.includes(input.featureId) ||
      input.categories.some((category) => !settings.remoteDataCategories.includes(category)) || !consent) throw makeAiServiceError('consent_required');
  },
};

const providers = {
  get(providerId: string) { return providerId === CUSTOM_PROVIDER_ID ? providerAdapter : undefined; },
  supportsModel(providerId: string, modelId: string) {
    return providerId === CUSTOM_PROVIDER_ID &&
      (customProviderConfigRepository.getCached()?.models.some((model) => model.id === modelId) ?? false);
  },
};

/**
 * Tools resolve through the catalogue-search registry first, then the agent registry of the run
 * in flight. The agent's registry is per-run on purpose: "tracks the model has actually seen" must
 * not leak between conversations.
 */
let activeAgentTools: { get(toolId: string): AiToolDefinition | undefined } | undefined;
const tools = {
  get: (toolId: string) => aiDjToolRegistry.get(toolId) ?? activeAgentTools?.get(toolId),
};
export const aiOrchestrator = new AiOrchestrator({ features, providers, tools, policy });

export type AiDjAgentHost = AiDjAgentToolHost;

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

export async function grantAiDjPromptConsent(options: { readonly shareLocalTime?: boolean; readonly shareListeningTaste?: boolean } = {}) {
  const current = await loadAiPlatformSettings();
  const categories: AiDataCategory[] = [
    'prompt',
    ...(options.shareLocalTime ? ['local_preference' as const] : []),
    ...(options.shareListeningTaste ? ['listening_history' as const] : []),
  ];
  const remoteCategories: AiDataCategory[] = [...categories, 'catalogue_query'];
  const grantedAt = Date.now();
  try {
    await aiSettingsRepository.recordConsent({
      policyVersion: POLICY_VERSION,
      providerId: CUSTOM_PROVIDER_ID,
      featureId: 'ai-dj',
      categories,
      grantedAt,
    });
    await aiSettingsRepository.recordConsent({
      policyVersion: POLICY_VERSION,
      providerId: CUSTOM_PROVIDER_ID,
      featureId: AI_DJ_SEARCH_FEATURE_ID,
      categories: ['prompt', 'catalogue_query'],
      grantedAt,
    });
    const latest = await aiSettingsRepository.load();
    const retainedByOtherConsent = new Set(latest.consents
      .filter((entry) => entry.providerId !== CUSTOM_PROVIDER_ID || !['ai-dj', AI_DJ_SEARCH_FEATURE_ID].includes(entry.featureId))
      .flatMap((entry) => entry.categories));
    const remoteDataCategories = latest.remoteDataCategories
      .filter((category) => !(['local_preference', 'listening_history'] as AiDataCategory[]).includes(category) || categories.includes(category) || retainedByOtherConsent.has(category));
    return await aiSettingsRepository.save({ ...latest, remoteDataCategories: [...new Set([...remoteDataCategories, ...remoteCategories])] });
  } catch (error) {
    await Promise.allSettled([
      aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, 'ai-dj'),
      aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, AI_DJ_SEARCH_FEATURE_ID),
    ]);
    throw error;
  }
}

export async function revokeAiDjPromptConsent() {
  await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, 'ai-dj');
  await aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, AI_DJ_SEARCH_FEATURE_ID);
  const current = await aiSettingsRepository.load();
  const aiDjCategories = new Set<AiDataCategory>(['prompt', 'local_preference', 'listening_history', 'catalogue_query']);
  const retainedByOtherConsent = new Set(current.consents.flatMap((entry) => entry.categories));
  return aiSettingsRepository.save({
    ...current,
    remoteDataCategories: current.remoteDataCategories.filter((category) => !aiDjCategories.has(category) || retainedByOtherConsent.has(category)),
  });
}

export const AI_DJ_POLICY_VERSION = POLICY_VERSION;

/**
 * One turn of a conversation with the DJ.
 *
 * Unlike `interpretAiDjRequest` (one call, intent only), this exposes tools to the model: it
 * searches catalogues, reads what is playing, and can *propose* a queue. The host supplies those
 * three capabilities and receives every streamed event so the UI can show the agent working.
 */
export async function runAiDjAgentTurn(
  input: AiDjAgentInputV1,
  host: AiDjAgentHost,
  signal?: AbortSignal,
  callbacks: AiDjRunCallbacks = {}
): Promise<{ requestId: string; value: AiDjAgentOutputV1 }> {
  const preferences = await loadAiDjPreferences();
  const { registry } = createAiDjAgentToolRegistry({
    search: host.search,
    nowPlaying: host.nowPlaying,
    propose: host.propose,
  });
  activeAgentTools = registry;
  try {
    return await aiOrchestrator.run({
      featureId: AI_DJ_AGENT_FEATURE_ID,
      input,
      signal,
      replaceExisting: true,
      deadlineMs: Math.min(AI_DJ_AGENT_DEADLINE_MS, Math.max(30_000, preferences.timeoutSeconds * 4_000)),
      ...callbacks,
    });
  } finally {
    activeAgentTools = undefined;
  }
}
