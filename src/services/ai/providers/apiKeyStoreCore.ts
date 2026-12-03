export interface CustomProviderSecretHeader {
  readonly name: string;
  readonly value: string;
}

export interface AiApiKeyStore {
  readonly persistentSecurely: boolean;
  get(): Promise<string | undefined>;
  set(value: string): Promise<void>;
  clear(): Promise<void>;
  getCustomHeaders(): Promise<readonly CustomProviderSecretHeader[]>;
  setCustomHeaders(headers: readonly CustomProviderSecretHeader[]): Promise<void>;
}

export interface SecureKeyValueStore {
  getItemAsync(key: string, options?: { keychainAccessible?: number }): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: { keychainAccessible?: number }): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
  isAvailableAsync?(): Promise<boolean>;
}

// expo-secure-store only permits alphanumeric, dot, dash and underscore in key names.
const API_KEY_NAME = 'holysic.ai.custom-provider.api-key.v1';
const CUSTOM_HEADERS_NAME = 'holysic.ai.custom-provider.headers.v1';
const HEADER_TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/;
const RESERVED_HEADERS = new Set([
  'connection', 'content-length', 'content-type', 'host', 'keep-alive', 'proxy-authenticate',
  'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

export function isSafeCustomHeaderName(name: string): boolean {
  return HEADER_TOKEN.test(name) && !RESERVED_HEADERS.has(name.toLowerCase());
}

function checkedHeaders(input: readonly CustomProviderSecretHeader[]): CustomProviderSecretHeader[] {
  if (!Array.isArray(input) || input.length > 10) throw new TypeError('At most 10 custom headers are allowed');
  const seen = new Set<string>();
  const headers: CustomProviderSecretHeader[] = [];
  let size = 0;
  for (const item of input) {
    if (!item || typeof item.name !== 'string' || !isSafeCustomHeaderName(item.name.trim())) {
      throw new TypeError('A custom header name is invalid or reserved');
    }
    const name = item.name.trim();
    const key = name.toLowerCase();
    if (seen.has(key)) throw new TypeError('Custom header names must be unique');
    seen.add(key);
    if (typeof item.value !== 'string' || !item.value.trim() || item.value.length > 2_048 || /[\u0000-\u001f\u007f]/.test(item.value)) {
      throw new TypeError('A custom header value is invalid or too long');
    }
    size += name.length + item.value.length;
    if (size > 5_000) throw new TypeError('Custom header values exceed the secure-storage limit');
    headers.push(Object.freeze({ name, value: item.value.trim() }));
  }
  return headers;
}

function secureStorageError(error: unknown): Error & { code: string } {
  const result = new Error('Device secure storage operation failed') as Error & { code: string; nativeCode?: string };
  result.code = 'secure_storage_unavailable';
  const code = typeof error === 'object' && error && 'code' in error ? (error as { code?: unknown }).code : undefined;
  if (typeof code === 'string' && /^[A-Z0-9_]{1,80}$/.test(code)) result.nativeCode = code;
  return result;
}

/** Browser credentials live only in this instance's memory map; native secrets use SecureStore. */
export function createAiApiKeyStore(
  platform: string,
  secureStore: SecureKeyValueStore,
  keychainAccessible?: number
): AiApiKeyStore {
  const memory = new Map<string, string>();
  const secureOptions = keychainAccessible === undefined ? undefined : { keychainAccessible };

  const read = async (name: string): Promise<string | undefined> => {
    if (platform === 'web') return memory.get(name);
    try {
      if (secureStore.isAvailableAsync && !(await secureStore.isAvailableAsync())) {
        throw Object.assign(new Error('Secure storage is not available'), { code: 'E_SECURESTORE_UNAVAILABLE' });
      }
      const result = await secureStore.getItemAsync(name, secureOptions);
      return result?.trim() ? result : undefined;
    } catch (error) {
      throw secureStorageError(error);
    }
  };

  const write = async (name: string, value: string | undefined): Promise<void> => {
    if (platform === 'web') {
      if (value) memory.set(name, value);
      else memory.delete(name);
      return;
    }
    try {
      if (secureStore.isAvailableAsync && !(await secureStore.isAvailableAsync())) {
        throw Object.assign(new Error('Secure storage is not available'), { code: 'E_SECURESTORE_UNAVAILABLE' });
      }
      if (value) await secureStore.setItemAsync(name, value, secureOptions);
      else await secureStore.deleteItemAsync(name);
    } catch (error) {
      throw secureStorageError(error);
    }
  };

  return Object.freeze({
    persistentSecurely: platform !== 'web',
    async get() { return read(API_KEY_NAME); },
    async set(value: string) {
      const safe = value.trim();
      if (safe.length > 4_096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(safe)) {
        throw new TypeError('API key is malformed or too long');
      }
      await write(API_KEY_NAME, safe || undefined);
    },
    async clear() { await write(API_KEY_NAME, undefined); },
    async getCustomHeaders() {
      const raw = await read(CUSTOM_HEADERS_NAME);
      if (!raw) return Object.freeze([]);
      try {
        const parsed = JSON.parse(raw);
        return Object.freeze(checkedHeaders(parsed));
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error) throw error;
        throw new TypeError('Stored custom headers are invalid; remove and re-enter them');
      }
    },
    async setCustomHeaders(headers: readonly CustomProviderSecretHeader[]) {
      const safe = checkedHeaders(headers);
      await write(CUSTOM_HEADERS_NAME, safe.length ? JSON.stringify(safe) : undefined);
    },
  });
}
