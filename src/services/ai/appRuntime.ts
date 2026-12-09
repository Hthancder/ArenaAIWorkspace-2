import { AiSettingsRepository } from './settings/settingsRepository';
import { createAiDurableStore } from './contracts/durableAdapter';
import { appDurable } from '../storage/store';
import { AiFeatureRegistry } from './registry/featureRegistry';
import { AiOrchestrator, AiRuntimePolicy, type AiRunEvent } from './runtime/orchestrator';
import type { AiDataCategory, AiStreamEvent, AiToolDefinition } from './contracts/types';
import { makeAiServiceError } from './runtime/errors';
import type { Track } from '../../types/music';
import { aiDjFeature, type AiDjInputV1, type AiDjIntentV1 } from '../ai-dj/intent';
import {
  aiDjSearchFeature,
  aiDjToolRegistry,
  AI_DJ_SEARCH_FEATURE_ID,
  hasActiveAiDjCatalogSearchSession,
  type AiDjCatalogSearchSessionInput,
} from '../ai-dj/searchTool';
import {
  loadAiDjPreferences, resetAiDjPreferences,
} from '../ai-dj/preferences';
import { clearAiDjMemoryNotes } from '../ai-dj/memoryStore';
import { clearAiDjSessions } from '../ai-dj/sessionStore';
import { AI_DATA_PART_IDS, AI_DATA_PART_LABELS, type AiDataPartId } from './dataParts';
import {
  AI_DJ_AGENT_DEADLINE_MS,
  AI_DJ_AGENT_FEATURE_ID,
  aiDjAgentFeature,
  withAiDjAgentProposal,
  type AiDjAgentInputV1,
  type AiDjAgentOutputV1,
  type AiDjAgentProposal,
} from '../ai-dj/agent';
import { createAiDjAgentToolRegistry, type AiDjAgentToolHost } from '../ai-dj/agentTools';
import { CUSTOM_PROVIDER_ID, createCustomOpenAiCompatibleAdapter } from './providers/customOpenAiCompatible';
import { customProviderConfigRepository } from './providers/customProviderConfig';
import { aiApiKeyStore } from './providers/secureApiKeyStore';

const POLICY_VERSION = 'ai-dj-custom-endpoint-v3';

/**
 * Every AI DJ feature that needs a consent receipt on the same policy version.
 *
 * This list exists because adding `ai-dj-agent` without it silently produced a feature that could
 * never be authorized. A new AI DJ feature must be added here and nowhere else.
 */
const AI_DJ_CONSENT_FEATURES = ['ai-dj', AI_DJ_SEARCH_FEATURE_ID, AI_DJ_AGENT_FEATURE_ID] as const;
type AiDjConsentFeatureId = (typeof AI_DJ_CONSENT_FEATURES)[number];

/** Categories the person is asked to allow, per feature. */
function consentCategoriesFor(featureId: AiDjConsentFeatureId, granted: readonly AiDataCategory[]): AiDataCategory[] {
  if (featureId === 'ai-dj') return [...granted];
  return ['prompt', 'catalogue_query'];
}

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
    // A feature without a consent receipt cannot be authorized, so it can never send a prompt.
    if (!AI_DJ_CONSENT_FEATURES.includes(feature.id as AiDjConsentFeatureId)) {
      throw makeAiServiceError('unsupported');
    }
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
      : (AI_DJ_CONSENT_FEATURES as readonly string[]).includes(input.featureId) ? ['prompt'] : [];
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
    if (providerId !== CUSTOM_PROVIDER_ID) return false;
    const config = customProviderConfigRepository.getCached();
    const listed = config?.models.some((model) => model.id === modelId) ?? false;
    // The configured model is also the one the endpoint declared. Model discovery is optional and
    // frequently fails on OpenAI-compatible gateways; refusing a model that the person typed in
    // (and that the config stores) made every request fail with `unsupported` — an error that reads
    // like a settings problem but is really "we never fetched the list".
    return listed || config?.modelId === modelId;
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

/**
 * What the app must supply for one conversation turn. One type, one adapter — the agent reaches it
 * only through the registry in `agentTools.ts`, never through ad-hoc runtime methods.
 */
export interface AiDjAgentHost {
  search(queries: readonly string[]): Promise<readonly Track[]>;
  nowPlaying(): Promise<{ title: string; artist: string } | undefined>;
  /** Track objects behind IDs the agent may reference (the app is the source of truth). */
  resolve(trackIds: readonly string[]): readonly Track[];
  /** Hand a resolved set to the app as a proposal. Must never start playback. */
  offer(tracks: readonly Track[], note?: string): Promise<AiDjAgentProposal | undefined>;
}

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
  // Refresh the catalog the settings sanitizer checks a manual model ID against. The cache is
  // otherwise filled lazily, so a model typed by hand was validated against the *previous* list and
  // dropped — leaving "Setup needed / no model selected" on a screen the person just filled in.
  await customProviderConfigRepository.load().catch(() => undefined);
  if (previous && previous.baseUrl !== next.baseUrl) {
    // A different endpoint is a different recipient: every prompt consent must be asked again.
    await Promise.all(
      AI_DJ_CONSENT_FEATURES.map((featureId) => aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, featureId))
    );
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
    // One receipt per feature: the runtime authorizes each feature separately, so a feature that
    // has no receipt can never run — even when the person already consented to its sibling.
    for (const featureId of AI_DJ_CONSENT_FEATURES) {
      await aiSettingsRepository.recordConsent({
        policyVersion: POLICY_VERSION,
        providerId: CUSTOM_PROVIDER_ID,
        featureId,
        categories: consentCategoriesFor(featureId, categories),
        grantedAt,
      });
    }
    const latest = await aiSettingsRepository.load();
    const retainedByOtherConsent = new Set(latest.consents
      .filter((entry) => entry.providerId !== CUSTOM_PROVIDER_ID || !AI_DJ_CONSENT_FEATURES.includes(entry.featureId as AiDjConsentFeatureId))
      .flatMap((entry) => entry.categories));
    const remoteDataCategories = latest.remoteDataCategories
      .filter((category) => !(['local_preference', 'listening_history'] as AiDataCategory[]).includes(category) || categories.includes(category) || retainedByOtherConsent.has(category));
    return await aiSettingsRepository.save({ ...latest, remoteDataCategories: [...new Set([...remoteDataCategories, ...remoteCategories])] });
  } catch (error) {
    await Promise.allSettled(
      AI_DJ_CONSENT_FEATURES.map((featureId) => aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, featureId))
    );
    throw error;
  }
}

export async function revokeAiDjPromptConsent() {
  await Promise.all(
    AI_DJ_CONSENT_FEATURES.map((featureId) => aiSettingsRepository.revokeConsent(CUSTOM_PROVIDER_ID, featureId))
  );
  const current = await aiSettingsRepository.load();
  const aiDjCategories = new Set<AiDataCategory>(['prompt', 'local_preference', 'listening_history', 'catalogue_query']);
  const retainedByOtherConsent = new Set(current.consents.flatMap((entry) => entry.categories));
  return aiSettingsRepository.save({
    ...current,
    remoteDataCategories: current.remoteDataCategories.filter((category) => !aiDjCategories.has(category) || retainedByOtherConsent.has(category)),
  });
}

/** Every AI-owned store on this device, bound to the way it is emptied. */
export function aiDataParts(): readonly { readonly id: AiDataPartId; readonly clear: () => Promise<unknown> }[] {
  const clearers: Record<AiDataPartId, () => Promise<unknown>> = {
    settings: () => aiSettingsRepository.reset(),
    conversations: () => clearAiDjSessions(),
    memory: () => clearAiDjMemoryNotes(),
    preferences: () => resetAiDjPreferences(),
    provider_profile: () => customProviderConfigRepository.clear(),
    credentials: async () => {
      await aiApiKeyStore.clear();
      await aiApiKeyStore.setCustomHeaders([]);
    },
  };
  // Derived from the id list, not written out again: a part added to `dataParts.ts` without a
  // clearer above is a type error, and a clearer without an id never runs.
  return AI_DATA_PART_IDS.map((id) => ({ id, clear: clearers[id] }));
}

/**
 * Remove every AI data store this device holds, and say which parts refused.
 *
 * The settings screen promises "delete all AI data" as a scoped action (AI-SETTINGS-SPEC §4G):
 * memory, conversations, the DJ's preferences, the provider profile and its credentials — and
 * nothing that belongs to the music app. Idempotent: removing a key that is not there is a success.
 */
export async function clearAllAiData(): Promise<{ readonly failed: readonly AiDataPartId[] }> {
  const failed: AiDataPartId[] = [];
  // Run them all even after a failure: stopping at the first refusal would leave the other stores
  // populated for no benefit. Music data is untouched by construction — every part here is an
  // AI-owned key or the Keychain.
  for (const part of aiDataParts()) {
    try { await part.clear(); } catch { failed.push(part.id); }
  }
  return Object.freeze({ failed: Object.freeze(failed) });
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
  // The proposal is built by the app, and the app is the only thing that can attach the resolved
  // tracks to the reply. It is captured here for this turn — never taken from the model.
  let proposal: AiDjAgentProposal | undefined;
  const { registry } = createAiDjAgentToolRegistry({
    search: host.search,
    nowPlaying: host.nowPlaying,
    resolve: host.resolve,
    offer: async (tracks, note) => {
      const built = await host.offer(tracks, note);
      if (built) proposal = built;
      return built;
    },
  });
  activeAgentTools = registry;
  try {
    const outcome = await aiOrchestrator.run({
      featureId: AI_DJ_AGENT_FEATURE_ID,
      input,
      signal,
      replaceExisting: true,
      deadlineMs: Math.min(AI_DJ_AGENT_DEADLINE_MS, Math.max(30_000, preferences.timeoutSeconds * 4_000)),
      ...callbacks,
    });
    return { ...outcome, value: withAiDjAgentProposal(outcome.value as AiDjAgentOutputV1, proposal) };
  } finally {
    activeAgentTools = undefined;
  }
}
