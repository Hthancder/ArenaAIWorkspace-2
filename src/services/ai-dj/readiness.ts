// Is AI DJ actually usable right now — and if not, why not?
//
// This module exists because the answer was computed in one screen (`AiDjComposerModal`) and then
// re-guessed in another (`AiDjChatModal`, which did not compute it at all). The chat therefore
// opened, accepted typing, and only failed after a round trip with a generic "DJ không trả lời
// được" — while the composer worked, because the composer was the only place that knew the answer.
//
// One function, one list of requirements, every entry point imports it. If a new requirement is
// added here, every door gets it at once.

import type { AiDjPreferences } from './preferences';
import {
  CUSTOM_PROVIDER_ID,
  type CustomProviderConfig,
} from '../ai/providers/customOpenAiCompatible';
import type { AiSettingsV1 } from '../ai/settings/settingsRepository';

/** Non-negotiable: the app never sends a prompt without a consent receipt on this version. */
export type AiSettingsDoor='listening'|'memory'|'privacy'|'connection'|'behavior'|'data';
export function aiDjSetupDoor(block?:AiDjBlockCode):AiSettingsDoor {return block==='model_missing'||block==='endpoint_missing'?'connection':'privacy';}

export type AiDjBlockCode =
  | 'read_unavailable'
  | 'master_off'
  | 'feature_off'
  | 'endpoint_missing'
  | 'model_missing'
  | 'consent_required';

export interface AiDjReadinessInput {
  readonly settings: Pick<AiSettingsV1, 'masterEnabled' | 'enabledFeatureIds' | 'providerProfileId' | 'modelId' | 'consents' | 'remoteDataCategories'>;
  readonly config: Pick<CustomProviderConfig, 'baseUrl' | 'modelId'> | undefined;
  readonly policyVersion: string;
  /** Feature IDs that must be enabled for the door being opened. */
  readonly requiredFeatureIds: readonly string[];
  /** Data categories that must be both consented and allowed remotely. */
  readonly requiredCategories: readonly string[];
  /** Feature IDs whose consent receipt must cover `requiredCategories`. */
  readonly consentFeatureIds: readonly string[];
  /** The sibling catalogue receives queries only, never optional data for inference. */
  readonly catalogueFeatureId?: string;
  readonly preferences?: Pick<AiDjPreferences, 'timeoutSeconds'>;
}

export interface AiDjReadiness {
  readonly ready: boolean;
  /** The first thing blocking the person, in the order the settings screen asks for it. */
  readonly blockedBy: AiDjBlockCode | undefined;
  /** A short, concrete next step. Never "check your settings". */
  readonly action: 'open_settings' | 'open_provider' | 'grant_consent' | undefined;
}

const isOn = (settings: AiDjReadinessInput['settings'], id: string) => settings.enabledFeatureIds.includes(id);

/** Check the actual recipient, feature receipts, policy revision and global categories, independently
 * of whether AI is presently enabled. Settings and both entry points must never guess differently. */
export function aiDjConsentCovers(
  settings: AiDjReadinessInput['settings'], policyVersion: string,
  input: Pick<AiDjReadinessInput, 'consentFeatureIds' | 'catalogueFeatureId' | 'requiredCategories'>,
): boolean {
  if (settings.providerProfileId !== CUSTOM_PROVIDER_ID) return false;
  // A receipt must exist for each feature and cover every category we intend to send.
  const covered = input.consentFeatureIds.every((featureId) => {
    const receipt = settings.consents.find(
      (entry) => entry.providerId === CUSTOM_PROVIDER_ID && entry.featureId === featureId && entry.policyVersion === policyVersion
    );
    const required = input.catalogueFeatureId && featureId === input.catalogueFeatureId
      ? ['prompt', 'catalogue_query']
      : input.requiredCategories.filter((category) => category !== 'catalogue_query' || featureId !== 'ai-dj');
    return !!receipt && required.every((category) => receipt.categories.includes(category as never));
  });
  const remoteAllowed = input.requiredCategories.every((category) =>
    settings.remoteDataCategories.includes(category as never)
  );
  return covered && remoteAllowed;
}

/**
 * A local review is separate from permission to send saved notes. In migrated or
 * partially granted settings never block an otherwise granted ordinary chat on an
 * optional category: simply keep its notes (and note-derived history) on this device.
 */
export function aiDjCanShareNotes(settings: AiSettingsV1, policyVersion: string, featureId: string): boolean {
  return settings.memory.useLocally && settings.memory.shareWithProvider &&
    aiDjConsentCovers(settings, policyVersion, {consentFeatureIds:[featureId],requiredCategories:['prompt','memory']});
}

export function aiDjFamilyConsent(settings: AiSettingsV1, policyVersion: string): boolean {
  // Optional note sharing has separate recipient + category consent. No note is
  // transmitted on either route without that grant. It is not a base prompt gate.
  return aiDjConsentCovers(settings, policyVersion, aiDjComposerRequirements('ai-dj-search')) &&
    aiDjConsentCovers(settings, policyVersion, aiDjConversationRequirements('ai-dj-agent', 'ai-dj-search',{needsCatalogue:true}));
}

export function checkAiDjReadiness(input: AiDjReadinessInput): AiDjReadiness {
  const { settings, config, policyVersion } = input;

  if (!settings.masterEnabled) {
    return { ready: false, blockedBy: 'master_off', action: 'open_settings' };
  }
  const disabled = input.requiredFeatureIds.filter((id) => !isOn(settings, id));
  if (disabled.length) {
    return { ready: false, blockedBy: 'feature_off', action: 'open_settings' };
  }
  // The provider has to be the configured one *and* point somewhere, otherwise there is nothing to
  // call. A model ID is required too: an endpoint without a model fails on the first request.
  const endpointUsable = settings.providerProfileId === CUSTOM_PROVIDER_ID && !!config?.baseUrl;
  if (!endpointUsable) {
    return { ready: false, blockedBy: 'endpoint_missing', action: 'open_provider' };
  }
  // Settings is the authority on the model: `saveAiDjProviderConfig` writes it there, and the
  // runtime policy refuses a request when `settings.modelId` is empty. Falling back to the config
  // would tell the person they are ready and then fail at the first call.
  if (!settings.modelId || (config?.modelId && config.modelId !== settings.modelId)) {
    return { ready: false, blockedBy: 'model_missing', action: 'open_provider' };
  }
  if (!aiDjConsentCovers(settings, policyVersion, input)) {
    return { ready: false, blockedBy: 'consent_required', action: 'grant_consent' };
  }
  return { ready: true, blockedBy: undefined, action: undefined };
}

/**
 * What the composer needs: everything the conversation needs, minus the conversation itself.
 * The composer sends the prompt for intent and the query text to the catalogues.
 */
export function aiDjComposerRequirements(searchFeatureId: string) {
  return {
    requiredFeatureIds: ['ai-dj', searchFeatureId],
    requiredCategories: ['prompt', 'catalogue_query'],
    consentFeatureIds: ['ai-dj', searchFeatureId],
    catalogueFeatureId: searchFeatureId,
  } as const;
}

/** A conversation is a transfer of a prompt to the configured model. Public search is
 * a second destination, not a prerequisite to ask a question or save a device-only note. */
export function aiDjConversationRequirements(
  agentFeatureId:string, _searchFeatureId:string,
  options:{readonly sharesMemory?:boolean;readonly sharesTaste?:boolean;readonly sharesLocalTime?:boolean;readonly sharesListenerProfile?:boolean;readonly sharesRequestedMemory?:boolean;readonly needsCatalogue?:boolean}={}
) {
  return {
    requiredFeatureIds:[agentFeatureId],
    requiredCategories:['prompt',...(options.needsCatalogue?(['catalogue_query','catalogue_result'] as const):[]),
      ...(options.sharesMemory?(['memory'] as const):[]),...(options.sharesTaste?(['listening_history'] as const):[]),
      ...(options.sharesRequestedMemory?(['requested_memory'] as const):[]),
      ...(options.sharesListenerProfile?(['listener_profile'] as const):[]),
      ...(options.sharesLocalTime?(['local_preference'] as const):[])],
    consentFeatureIds:[agentFeatureId],
  } as const;
}

/** Effective capability for the actual agent's two transfers: a public term to the
 * catalogue, then public results to the model. A sibling workflow's receipt is neither
 * sufficient nor required. Failing this check disables search, never plain conversation. */
export function aiDjCanSearchFromChat(settings:AiDjReadinessInput['settings'],policyVersion:string) {
  return settings.masterEnabled && settings.enabledFeatureIds.includes('ai-dj-agent') &&
    aiDjConsentCovers(settings,policyVersion,aiDjConversationRequirements('ai-dj-agent','ai-dj-search',{needsCatalogue:true}));
}

/** Copy for the block, in the person's language. One line: what is wrong. */
export function aiDjBlockMessage(code: AiDjBlockCode, vi: boolean): string {
  switch (code) {
    case 'read_unavailable': return vi?'Chưa đọc được cài đặt trên máy. Bản nháp vẫn ở đây, chưa có gì được gửi.':'Could not read device settings. Your draft is here; nothing was sent.';
    case 'master_off':
      return vi ? 'AI đang tắt. Bật trong AI & Quyền riêng tư.' : 'AI is off. Turn it on in AI & Privacy.';
    case 'feature_off':
      return vi ? 'AI DJ chưa được bật trong cài đặt.' : 'AI DJ is not enabled in settings.';
    case 'endpoint_missing':
      return vi ? 'Chưa có endpoint AI. Nhập base URL và model.' : 'No AI endpoint yet. Add a base URL and model.';
    case 'model_missing':
      return vi ? 'Chưa chọn model cho endpoint này.' : 'No model selected for this endpoint.';
    case 'consent_required':
      return vi
        ? 'Chưa cho phép gửi yêu cầu tới endpoint. Cần bạn đồng ý một lần.'
        : 'Sending requests to your endpoint is not allowed yet. One-time consent needed.';
  }
}

/**
 * Is this exact request allowed right now, with these categories?
 *
 * The composer has to ask this twice — before sending, and again after the model answers, because a
 * person can revoke consent in Settings while a request is in flight. Both calls used to be
 * hand-written boolean chains over the settings object, which drifted from `checkAiDjReadiness` and
 * from each other. One function, used three times.
 */
export function isAiDjRequestAuthorized(
  input: AiDjReadinessInput,
  extraCategories: readonly string[] = []
): boolean {
  const required = [...new Set([...input.requiredCategories, ...extraCategories])];
  return checkAiDjReadiness({ ...input, requiredCategories: required }).ready;
}
