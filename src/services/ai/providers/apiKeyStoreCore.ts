export interface AiApiKeyStore {
  readonly persistentSecurely: boolean;
  get(): Promise<string | undefined>;
  set(value: string): Promise<void>;
  clear(): Promise<void>;
}

export interface SecureKeyValueStore {
  getItemAsync(key: string, options?: { keychainAccessible?: number }): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: { keychainAccessible?: number }): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const API_KEY_NAME = '@holysic/ai/custom_provider_api_key_v1';

/** Pure adapter core: browser credentials live only in this instance's memory map. */
export function createAiApiKeyStore(
  platform: string,
  secureStore: SecureKeyValueStore,
  keychainAccessible?: number
): AiApiKeyStore {
  const memory = new Map<string, string>();
  const secureOptions = keychainAccessible === undefined ? undefined : { keychainAccessible };
  return Object.freeze({
    persistentSecurely: platform !== 'web',
    async get() {
      const value = platform === 'web'
        ? memory.get(API_KEY_NAME)
        : await secureStore.getItemAsync(API_KEY_NAME, secureOptions);
      return value?.trim() ? value : undefined;
    },
    async set(value: string) {
      const safe = value.trim();
      if (safe.length > 4_096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(safe)) {
        throw new TypeError('API key is malformed or too long');
      }
      if (platform === 'web') {
        if (safe) memory.set(API_KEY_NAME, safe);
        else memory.delete(API_KEY_NAME);
        return;
      }
      if (safe) await secureStore.setItemAsync(API_KEY_NAME, safe, secureOptions);
      else await secureStore.deleteItemAsync(API_KEY_NAME);
    },
    async clear() {
      if (platform === 'web') memory.delete(API_KEY_NAME);
      else await secureStore.deleteItemAsync(API_KEY_NAME);
    },
  });
}
