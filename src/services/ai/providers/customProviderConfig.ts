import { appDurable } from '../../storage/store';
import { makeAiServiceError } from '../runtime/errors';
import {
  normalizeCustomProviderConfig,
  type CustomProviderConfig,
  type CustomProviderConfigStore,
} from './customOpenAiCompatible';

const STORAGE_KEY = '@holysic/ai/custom_provider_v1';
const DEFAULT_CONFIG: CustomProviderConfig | undefined = undefined;

export class CustomProviderConfigRepository implements CustomProviderConfigStore {
  private queue: Promise<void> = Promise.resolve();
  private cachedConfig: CustomProviderConfig | undefined;
  private hasLoaded = false;

  getCached(): CustomProviderConfig | undefined {
    return this.hasLoaded ? this.cachedConfig : undefined;
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async load(): Promise<CustomProviderConfig | undefined> {
    await this.queue;
    try {
      const result = await appDurable.read(STORAGE_KEY, {
        fallback: DEFAULT_CONFIG,
        validate: (value) => !!normalizeCustomProviderConfig(value),
        backup: true,
      });
      this.cachedConfig = normalizeCustomProviderConfig(result.value);
      this.hasLoaded = true;
      return this.cachedConfig;
    } catch {
      this.cachedConfig = undefined;
      this.hasLoaded = true;
      return undefined;
    }
  }

  save(value: unknown): Promise<CustomProviderConfig> {
    return this.enqueue(async () => {
      const config = normalizeCustomProviderConfig(value);
      if (!config) throw new TypeError('Custom provider settings are invalid');
      const stored = { version: 1, ...config };
      if (!(await appDurable.writeChecked(STORAGE_KEY, stored))) throw makeAiServiceError('storage_error');
      this.cachedConfig = config;
      this.hasLoaded = true;
      return config;
    });
  }

  clear(): Promise<void> {
    return this.enqueue(async () => {
      for (const key of [`${STORAGE_KEY}::bak`, `${STORAGE_KEY}::corrupt`, STORAGE_KEY]) {
        if (!(await appDurable.removeChecked(key))) throw makeAiServiceError('storage_error');
      }
      this.cachedConfig = undefined;
      this.hasLoaded = true;
    });
  }
}

export const customProviderConfigRepository = new CustomProviderConfigRepository();
