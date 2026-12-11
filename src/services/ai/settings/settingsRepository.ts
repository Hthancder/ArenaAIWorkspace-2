import { AiConsentReceipt, AiDataCategory } from '../contracts/types';
import { isPlainRecord, validateJsonValue } from '../contracts/validation';
import { makeAiServiceError } from '../runtime/errors';
import { AiDurableStore } from '../contracts/storage';
import { normalizeContextBudget, type AiContextBudget } from '../../ai-dj/contextPlan';

export interface AiSettingsV1 {
  readonly version: 1;
  readonly masterEnabled: boolean;
  readonly enabledFeatureIds: readonly string[];
  readonly providerProfileId?: string;
  readonly modelId?: string;
  readonly localPersonalization: 'off' | 'allowed';
  readonly remoteDataCategories: readonly AiDataCategory[];
  readonly memory: {
    readonly useLocally: boolean;
    readonly shareWithProvider: boolean;
    readonly inferredPreferences: 'off' | 'review';
    /** Local monotonic version, so turning suggestions off then on never reactivates an old card. */
    readonly reviewRevision?: number;
  };
  readonly network: 'wifi_only' | 'any';
  readonly response: {
    readonly language: string;
    readonly detail: 'concise' | 'balanced' | 'detailed';
    readonly profile: 'faster' | 'balanced' | 'thorough';
  };
  readonly diagnostics: { readonly local: boolean; readonly verboseUntil?: number };
  /**
   * How much conversation fits in the chosen model's context window.
   *
   * Lives in settings rather than per feature because it describes the *endpoint*, not the DJ: swap
   * the model and the window changes. See `ai-dj/contextPlan.ts` for the rules.
   */
  readonly context: {
    readonly contextWindowTokens: number;
    readonly reserveForOutputTokens: number;
    readonly charsPerToken: number;
    readonly maxHistoryTurns: number;
  };
  readonly consents: readonly AiConsentReceipt[];
}

export interface AiSettingsCatalog {
  readonly featureIds: ReadonlySet<string>;
  readonly providerIds: ReadonlySet<string>;
  modelsForProvider(providerId: string): ReadonlySet<string>;
}

export const AI_SETTINGS_STORAGE_KEY = '@holysic/ai/settings_v1';
const STORAGE_KEY = AI_SETTINGS_STORAGE_KEY;
const CATEGORIES = new Set<AiDataCategory>([
  'prompt', 'local_preference', 'memory', 'catalogue_query', 'playback_context', 'catalogue_result', 'library', 'listening_history', 'diagnostics',
]);
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const DEFAULTS: AiSettingsV1 = Object.freeze({
  version: 1,
  masterEnabled: false,
  enabledFeatureIds: Object.freeze([]),
  localPersonalization: 'off',
  remoteDataCategories: Object.freeze([]),
  memory: Object.freeze({ useLocally: false, shareWithProvider: false, inferredPreferences: 'off' }),
  network: 'wifi_only',
  response: Object.freeze({ language: 'app', detail: 'balanced', profile: 'balanced' }),
  // Conservative by default: 8k window, 1k reserved for the answer, 3 chars/token (Vietnamese and
  // code tokenise worse than English prose). Underestimating is recoverable; over is a rejected call.
  context: Object.freeze({ contextWindowTokens: 8_192, reserveForOutputTokens: 1_024, charsPerToken: 3, maxHistoryTurns: 12 }),
  diagnostics: Object.freeze({ local: false }),
  consents: Object.freeze([]),
});

function safeString(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) return undefined;
  return value;
}

function normalizeConsent(raw: unknown, catalog: AiSettingsCatalog): AiConsentReceipt | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const policyVersion = safeString(raw.policyVersion, 80);
  const providerId = safeString(raw.providerId, 120);
  const featureId = safeString(raw.featureId, 120);
  const categories = raw.categories;
  if (
    !policyVersion || !providerId || !catalog.providerIds.has(providerId) ||
    !featureId || !catalog.featureIds.has(featureId) ||
    !Array.isArray(categories) || categories.length > CATEGORIES.size ||
    !Number.isSafeInteger(raw.grantedAt) || (raw.grantedAt as number) <= 0 || (raw.grantedAt as number) > Date.now() + 60_000
  ) return undefined;
  const cleanCategories = [...new Set(categories.filter((item): item is AiDataCategory => CATEGORIES.has(item as AiDataCategory)))];
  if (!cleanCategories.length || cleanCategories.length !== categories.length) return undefined;
  return Object.freeze({
    policyVersion,
    providerId,
    featureId,
    categories: Object.freeze(cleanCategories),
    grantedAt: raw.grantedAt as number,
  });
}

/** Settings are isolated from general preferences and sanitized against compiled registries. */
export class AiSettingsRepository {
  private queue: Promise<void> = Promise.resolve();
  private reviewRevision = 0;
  getMemorySuggestionVersion() { return this.reviewRevision; }
  private readonly listeners = new Set<() => void>();
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  constructor(private readonly storage: AiDurableStore, private readonly catalog: AiSettingsCatalog) {}

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async persist(value: unknown): Promise<AiSettingsV1> {
    let safe = this.sanitize(value);
    const bounded = validateJsonValue(safe, { maxDepth: 12, maxNodes: 2_000, maxTotalBytes: 64_000 });
    if (!bounded.ok) throw new TypeError('AI settings exceed the safe storage limit');
    try {
      const current = await this.storage.read(STORAGE_KEY, {
        fallback: DEFAULTS,
        validate: (value) => isPlainRecord(value) && value.version === 1,
        backup: true,
      });
      if (current.source === 'unreadable') throw makeAiServiceError('storage_error');
      const previous = this.sanitize(current.value);
      const prior = previous.memory;
      const before = prior.reviewRevision ?? 0;
      const changed = prior.inferredPreferences !== safe.memory.inferredPreferences ||
        (prior.inferredPreferences === 'review' && previous.masterEnabled !== safe.masterEnabled);
      const revision = changed ? (before >= Number.MAX_SAFE_INTEGER - 1 ? 1 : before + 1) : before;
      if (revision || safe.memory.reviewRevision) safe = Object.freeze({ ...safe, memory: Object.freeze({ ...safe.memory, reviewRevision: revision }) });
      if (this.storage.writeChecked) {
        if (!(await this.storage.writeChecked(STORAGE_KEY, safe))) throw makeAiServiceError('storage_error');
      } else {
        await this.storage.write(STORAGE_KEY, safe);
      }
    } catch {
      throw makeAiServiceError('storage_error');
    }
    this.reviewRevision = safe.memory.reviewRevision ?? 0;
    // Never announce unpersisted consent. Observers re-read the canonical settings.
    for (const listener of this.listeners) { try { listener(); } catch { /* views cannot block a save */ } }
    return safe;
  }

  /**
   * The stored shape, before `normalizeConsent` can drop anything.
   *
   * Kept because a receipt's categories are only legitimate on their own terms; the settings that
   * actually decide whether a request may leave the device are `remoteDataCategories`, which any
   * other save can narrow. Normalizing a receipt on the way *out* of `save` would then destroy it,
   * so consent updates are applied to the raw records rather than to the sanitized view.
   */
  private async readRawConsents(): Promise<unknown[]> {
    try {
      const stored = await this.storage.read<unknown>(STORAGE_KEY, {
        fallback: DEFAULTS,
        validate: (value) => isPlainRecord(value) && value.version === 1,
        backup: true,
      });
      const raw = isPlainRecord(stored.value) ? stored.value.consents : undefined;
      return Array.isArray(raw) ? raw.slice() : [];
    } catch {
      return [];
    }
  }

  // Pure projection; an explicitly supplied model set belongs to a caller's same-read
  // provider snapshot, not the asynchronously populated global provider cache.
  sanitize(raw: unknown, snapshotModels?: ReadonlySet<string>): AiSettingsV1 {
    if (!isPlainRecord(raw) || raw.version !== 1) return DEFAULTS;
    const enabledFeatureIds = Array.isArray(raw.enabledFeatureIds)
      ? [...new Set(raw.enabledFeatureIds.slice(0, 256).filter((id): id is string => typeof id === 'string' && ID.test(id) && this.catalog.featureIds.has(id)))].slice(0, 64)
      : [];
    const requestedProvider = safeString(raw.providerProfileId, 120);
    const providerProfileId = requestedProvider && this.catalog.providerIds.has(requestedProvider) ? requestedProvider : undefined;
    const requestedModel = safeString(raw.modelId, 120);
    const modelId = providerProfileId && requestedModel && (snapshotModels ?? this.catalog.modelsForProvider(providerProfileId)).has(requestedModel)
      ? requestedModel
      : undefined;
    const remoteDataCategories = Array.isArray(raw.remoteDataCategories)
      ? [...new Set(raw.remoteDataCategories.slice(0, CATEGORIES.size * 2).filter((item): item is AiDataCategory => CATEGORIES.has(item as AiDataCategory)))].slice(0, CATEGORIES.size)
      : [];
    const localPersonalization = raw.localPersonalization === 'allowed' ? 'allowed' : 'off';
    const memory = isPlainRecord(raw.memory) ? raw.memory : {};
    const response = isPlainRecord(raw.response) ? raw.response : {};
    const diagnostics = isPlainRecord(raw.diagnostics) ? raw.diagnostics : {};
    const now = Date.now();
    const verboseUntil = Number.isSafeInteger(diagnostics.verboseUntil) &&
      (diagnostics.verboseUntil as number) > now &&
      (diagnostics.verboseUntil as number) <= now + 24 * 60 * 60 * 1000
      ? diagnostics.verboseUntil as number
      : undefined;
    // A receipt is kept as long as it is valid *on its own terms*. It used to be dropped whenever
    // any of its categories was missing from `remoteDataCategories`, which turned a transient
    // ordering problem into permanent data loss: the grant path writes receipts first and the
    // category list second, so a receipt could be written and then silently discarded on the very
    // next read — Settings said "allowed", the chat said "consent needed", and nothing threw.
    // The overlap is enforced where it belongs, at the gate (`checkAiDjReadiness` requires both the
    // receipt and the remote category), so a receipt can never be used to send data the person did
    // not allow to leave the device. Here the only job is to not lose what was recorded.
    const consents = Array.isArray(raw.consents)
      ? raw.consents
        .slice(-100)
        .map((entry) => normalizeConsent(entry, this.catalog))
        .filter((item): item is AiConsentReceipt => !!item)
      : [];
    return Object.freeze({
      version: 1,
      masterEnabled: raw.masterEnabled === true,
      enabledFeatureIds: Object.freeze(enabledFeatureIds),
      ...(providerProfileId ? { providerProfileId } : {}),
      ...(modelId ? { modelId } : {}),
      localPersonalization,
      remoteDataCategories: Object.freeze(remoteDataCategories),
      memory: Object.freeze({
        useLocally: localPersonalization === 'allowed' && memory.useLocally === true,
        // Sharing is independent and only remains enabled if local memory itself is enabled.
        shareWithProvider:
          localPersonalization === 'allowed' &&
          memory.useLocally === true &&
          memory.shareWithProvider === true &&
          providerProfileId !== undefined &&
          remoteDataCategories.includes('memory'),
        inferredPreferences: memory.inferredPreferences === 'review' ? 'review' : 'off',
        ...(Number.isSafeInteger(memory.reviewRevision) && (memory.reviewRevision as number) > 0
          ? {reviewRevision: memory.reviewRevision as number} : {}),
      }),
      network: raw.network === 'any' ? 'any' : 'wifi_only',
      response: Object.freeze({
        language: safeString(response.language, 32) ?? 'app',
        detail: response.detail === 'concise' || response.detail === 'detailed' ? response.detail : 'balanced',
        profile: response.profile === 'faster' || response.profile === 'thorough' ? response.profile : 'balanced',
      }),
      diagnostics: Object.freeze({ local: diagnostics.local === true, ...(verboseUntil ? { verboseUntil } : {}) }),
      context: normalizeContextBudget(raw.context),
      consents: Object.freeze(consents),
    });
  }

  private async readSettings(strict=false): Promise<AiSettingsV1> {
    try {
      const stored = await this.storage.read(STORAGE_KEY, {
        fallback: DEFAULTS,
        validate: (value) => isPlainRecord(value) && value.version === 1,
        backup: true,
      });
      if(strict&&(stored.source==='unreadable'||stored.source==='fallback'))throw makeAiServiceError('storage_error');
      const value = this.sanitize(stored.value);
      this.reviewRevision = value.memory.reviewRevision ?? 0;
      return value;
    } catch {
      if(strict)throw makeAiServiceError('storage_error');
      return DEFAULTS;
    }
  }

  async load(strict=false): Promise<AiSettingsV1> {
    return this.enqueue(() => this.readSettings(strict));
  }

  async save(next: unknown): Promise<AiSettingsV1> {
    return this.enqueue(() => this.persist(next));
  }

  /** Never resave a Settings screen snapshot: permissions might have been revoked since it opened. */
  async setContextBudget(context: AiContextBudget): Promise<AiSettingsV1> {
    return this.enqueue(async () => {
      const record = await this.storage.read<unknown>(STORAGE_KEY, {
        fallback: DEFAULTS, validate: value => isPlainRecord(value) && value.version === 1, primaryOnly: true,
      });
      if ((record.source && record.source !== 'stored' && record.source !== 'empty') || !isPlainRecord(record.value)) {
        throw makeAiServiceError('storage_error');
      }
      // Preserve all other primary fields exactly; this local edit never issues receipts,
      // selects a provider, or migrates a previously missing permission.
      const next = { ...record.value, context: normalizeContextBudget(context) };
      const checked = validateJsonValue(next, {maxDepth:12, maxNodes:2000, maxTotalBytes:64000});
      if (!checked.ok) throw makeAiServiceError('storage_error');
      if (this.storage.writeChecked) {
        if (!(await this.storage.writeChecked(STORAGE_KEY, next))) throw makeAiServiceError('storage_error');
      } else await this.storage.write(STORAGE_KEY, next);
      for (const listener of this.listeners) { try { listener(); } catch { /* a view cannot block a save */ } }
      return this.sanitize(next);
    });
  }

  /** This opt-in only allows a local review card. It never grants memory transfer or writes a note. */
  async setMemorySuggestionReview(enabled: boolean): Promise<AiSettingsV1> {
    return this.enqueue(async () => {
      const current = await this.readSettings(true);
      return this.persist({ ...current, memory: { ...current.memory, inferredPreferences: enabled ? 'review' : 'off' } });
    });
  }
  /** Confirm against the persisted revision, including changes from another web view. */
  async whileMemorySuggestionsAllowed<T>(version: number, save: () => Promise<T>): Promise<T | undefined> {
    return this.enqueue(async () => {
      // A stale backup is not authority to approve a suggestion. Read the primary only.
      const result = await this.storage.read(STORAGE_KEY, {
        fallback: DEFAULTS, validate: v => isPlainRecord(v) && v.version === 1, primaryOnly: true,
      });
      if (result.source && result.source !== 'stored' && result.source !== 'empty') throw makeAiServiceError('storage_error');
      const current = this.sanitize(result.value);
      if (!current.masterEnabled || current.memory.inferredPreferences !== 'review' || (current.memory.reviewRevision ?? 0) !== version) return undefined;
      return save();
    });
  }

  /** Local export contains sanitized settings/consent only; credentials and prompt data are not part of the schema. */
  async exportJson(): Promise<string> {
    return JSON.stringify({ format: 'holysic-ai-settings-v1', exportedAt: Date.now(), settings: await this.load() }, null, 2);
  }

  async reset(): Promise<AiSettingsV1> {
    return this.enqueue(async () => {
      const saved = await this.persist(DEFAULTS);
      try {
        for (const key of [`${STORAGE_KEY}::bak`, `${STORAGE_KEY}::corrupt`]) {
          if (this.storage.removeChecked) {
            if (!(await this.storage.removeChecked(key))) throw makeAiServiceError('storage_error');
          } else {
            await this.storage.remove(key);
          }
        }
      } catch {
        throw makeAiServiceError('storage_error');
      }
      return saved;
    });
  }

  /** Revoke transfer permissions for the exact provider/feature pair; unrelated settings remain. */
  async revokeConsent(providerId: string, featureId: string): Promise<AiSettingsV1> {
    return this.enqueue(async () => {
      const current = await this.readSettings(true);
      return this.persist({
        ...current,
        // Same reason as `recordConsent`: operate on what is stored, so a revoke for one feature
        // cannot take another feature's receipt with it.
        consents: (await this.readRawConsents())
          .filter((entry) => !isPlainRecord(entry) || entry.providerId !== providerId || entry.featureId !== featureId),
      });
    });
  }

  async recordConsent(receipt: AiConsentReceipt): Promise<AiSettingsV1> {
    return this.enqueue(async () => {
      const current = await this.readSettings(true);
      const stored = await this.readRawConsents();
      return this.persist({
        ...current,
        // Rewritten from the stored receipts, not from `current.consents`: a save that narrowed
        // `remoteDataCategories` in between would otherwise have erased every other feature's
        // receipt on this write.
        consents: [
          ...stored.filter((entry) => !isPlainRecord(entry) || entry.providerId !== receipt.providerId || entry.featureId !== receipt.featureId),
          receipt,
        ],
      });
    });
  }
}
