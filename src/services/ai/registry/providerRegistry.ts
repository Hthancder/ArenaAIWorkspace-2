import { AiProviderAdapter, AiProviderId } from '../contracts/types';

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;

export interface AiProviderModelProfile {
  readonly id: string;
  readonly label: string;
}

export interface AiProviderProfileDefinition {
  readonly id: AiProviderId;
  readonly label: string;
  readonly adapter: AiProviderAdapter;
  readonly models: readonly AiProviderModelProfile[];
}

export interface AiProviderProfileInfo {
  readonly id: AiProviderId;
  readonly label: string;
  readonly models: readonly AiProviderModelProfile[];
}

/** Closed, app-compiled adapter registry; no downloaded providers or user-supplied endpoints. */
export class AiProviderRegistry {
  private readonly profiles = new Map<AiProviderId, AiProviderProfileDefinition>();
  private sealed = false;

  register(profile: AiProviderProfileDefinition): void {
    if (this.sealed) throw new Error('AI provider registry is sealed');
    if (
      !profile || typeof profile !== 'object' ||
      typeof profile.id !== 'string' || !ID.test(profile.id) ||
      profile.adapter?.id !== profile.id ||
      typeof profile.adapter.capabilities !== 'function' ||
      typeof profile.adapter.generate !== 'function' ||
      typeof profile.adapter.testConnection !== 'function' ||
      typeof profile.label !== 'string' || profile.label.trim().length < 1 || profile.label.length > 120 ||
      !Array.isArray(profile.models) || profile.models.length < 1 || profile.models.length > 64
    ) throw new TypeError('Invalid AI provider profile');
    if (this.profiles.has(profile.id)) throw new TypeError(`Duplicate AI provider ID: ${profile.id}`);
    const seen = new Set<string>();
    const models = profile.models.map((model) => {
      if (
        !model || typeof model.id !== 'string' || !MODEL_ID.test(model.id) ||
        typeof model.label !== 'string' || model.label.trim().length < 1 || model.label.length > 120 ||
        seen.has(model.id)
      ) throw new TypeError(`Invalid model profile for ${profile.id}`);
      seen.add(model.id);
      return Object.freeze({ id: model.id, label: model.label.trim() });
    });
    this.profiles.set(profile.id, Object.freeze({
      id: profile.id,
      label: profile.label.trim(),
      adapter: profile.adapter,
      models: Object.freeze(models),
    }));
  }

  seal(): void {
    this.sealed = true;
  }

  get(providerId: AiProviderId): AiProviderAdapter | undefined {
    return this.profiles.get(providerId)?.adapter;
  }

  getProfile(providerId: AiProviderId): AiProviderProfileInfo | undefined {
    const profile = this.profiles.get(providerId);
    if (!profile) return undefined;
    return Object.freeze({ id: profile.id, label: profile.label, models: profile.models });
  }

  listProfiles(): readonly AiProviderProfileInfo[] {
    return Object.freeze([...this.profiles.values()].map(({ id, label, models }) =>
      Object.freeze({ id, label, models })
    ));
  }

  supportsModel(providerId: AiProviderId, modelId: string): boolean {
    return this.profiles.get(providerId)?.models.some((model) => model.id === modelId) ?? false;
  }
}
