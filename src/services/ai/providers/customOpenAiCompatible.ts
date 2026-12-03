import type {
  AiErrorCode,
  AiProviderAdapter,
  AiProviderCapabilities,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
} from '../contracts/types';
import { makeAiServiceError } from '../runtime/errors';
import { utf8ByteLength } from '../contracts/validation';

export const CUSTOM_PROVIDER_ID = 'custom-openai-compatible';
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
const MAX_MODEL_COUNT = 200;
const MAX_RESPONSE_BYTES = 1_000_000;

export interface CustomProviderModel {
  readonly id: string;
  readonly label: string;
}

export interface CustomProviderConfig {
  readonly label: string;
  /** OpenAI-compatible API base URL, usually ending in /v1. */
  readonly baseUrl: string;
  readonly modelId?: string;
  readonly modelMode: 'manual' | 'auto';
  readonly allowInsecureHttp: boolean;
  readonly models: readonly CustomProviderModel[];
}

export interface CustomProviderConfigStore {
  load(): Promise<CustomProviderConfig | undefined>;
}

export interface CustomProviderSecretStore {
  getApiKey(): Promise<string | undefined>;
}

export interface CustomFetchOptions {
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}

export function normalizeCustomProviderConfig(input: unknown): CustomProviderConfig | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const raw = input as Record<string, unknown>;
  if (typeof raw.label !== 'string' || raw.label.trim().length < 1 || raw.label.trim().length > 80) return undefined;
  if (typeof raw.baseUrl !== 'string' || raw.baseUrl.length > 500) return undefined;
  if (typeof raw.allowInsecureHttp !== 'boolean' || (raw.modelMode !== 'manual' && raw.modelMode !== 'auto')) return undefined;
  const baseUrl = validateCustomEndpoint(raw.baseUrl, raw.allowInsecureHttp);
  if (!baseUrl) return undefined;
  const modelId = typeof raw.modelId === 'string' && MODEL_ID.test(raw.modelId) ? raw.modelId : undefined;
  const rawModels = Array.isArray(raw.models) ? raw.models.slice(0, MAX_MODEL_COUNT) : [];
  const seen = new Set<string>();
  const models = rawModels.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const model = item as Record<string, unknown>;
    if (typeof model.id !== 'string' || !MODEL_ID.test(model.id) || seen.has(model.id)) return [];
    const label = typeof model.label === 'string' && model.label.trim().length <= 120 ? model.label.trim() : model.id;
    seen.add(model.id);
    return [Object.freeze({ id: model.id, label })];
  });
  if (modelId && !seen.has(modelId)) models.unshift(Object.freeze({ id: modelId, label: modelId }));
  return Object.freeze({
    label: raw.label.trim(),
    baseUrl,
    ...(modelId ? { modelId } : {}),
    modelMode: raw.modelMode,
    allowInsecureHttp: raw.allowInsecureHttp,
    models: Object.freeze(models.slice(0, MAX_MODEL_COUNT)),
  });
}

export function validateCustomEndpoint(input: string, allowInsecureHttp = false): string | undefined {
  const raw = input.trim();
  if (!raw || raw.length > 500 || /[\u0000-\u0020\u007f]/.test(raw)) return undefined;
  let url: URL;
  try { url = new URL(raw); } catch { return undefined; }
  if (url.username || url.password || url.search || url.hash) return undefined;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowInsecureHttp)) return undefined;
  if (url.protocol !== 'https:' && !allowInsecureHttp) return undefined;
  if (!url.hostname || url.hostname.length > 253) return undefined;
  const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '');
  if (/\/(models|chat\/completions)$/i.test(path)) return undefined;
  url.pathname = path;
  return url.toString().replace(/\/$/, '');
}

function modelsUrl(config: CustomProviderConfig): string { return `${config.baseUrl}/models`; }
function completionsUrl(config: CustomProviderConfig): string { return `${config.baseUrl}/chat/completions`; }

function authHeaders(apiKey?: string): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(apiKey?.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {}),
  };
}

async function readJson(response: Response): Promise<unknown> {
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_RESPONSE_BYTES) throw makeAiServiceError('invalid_response');
  const text = await response.text();
  if (utf8ByteLength(text) > MAX_RESPONSE_BYTES) throw makeAiServiceError('invalid_response');
  try { return JSON.parse(text); } catch { throw makeAiServiceError('invalid_response'); }
}

function safeErrorCode(status: number): AiErrorCode {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'provider_error';
  return 'invalid_response';
}

async function requestJson(
  url: string,
  init: RequestInit,
  options: CustomFetchOptions = {}
): Promise<{ response: Response; body: unknown }> {
  if (options.signal?.aborted) throw makeAiServiceError('cancelled');
  try {
    const response = await (options.fetchImpl ?? fetch)(url, { ...init, signal: options.signal });
    if (!response.ok) throw makeAiServiceError(safeErrorCode(response.status), undefined, response.status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined);
    return { response, body: await readJson(response) };
  } catch (error) {
    if (options.signal?.aborted) throw makeAiServiceError('cancelled');
    if (error instanceof Error && error.name === 'AbortError') throw makeAiServiceError('timeout');
    if (typeof error === 'object' && error && 'code' in error) throw error;
    throw makeAiServiceError('offline');
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.min(60_000, seconds * 1000));
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.min(60_000, date - Date.now())) : undefined;
}

export async function fetchCustomProviderModels(
  configInput: unknown,
  apiKey: string | undefined,
  options: CustomFetchOptions = {}
): Promise<readonly CustomProviderModel[]> {
  const config = normalizeCustomProviderConfig(configInput);
  if (!config) throw makeAiServiceError('unsupported');
  const { body } = await requestJson(modelsUrl(config), {
    method: 'GET',
    headers: authHeaders(apiKey),
  }, options);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw makeAiServiceError('invalid_response');
  const data = (body as Record<string, unknown>).data;
  if (!Array.isArray(data) || data.length > 2_000) throw makeAiServiceError('invalid_response');
  const seen = new Set<string>();
  const models: CustomProviderModel[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.id !== 'string' || !MODEL_ID.test(raw.id) || seen.has(raw.id)) continue;
    const label = typeof raw.name === 'string' && raw.name.trim().length <= 120 ? raw.name.trim() : raw.id;
    seen.add(raw.id);
    models.push(Object.freeze({ id: raw.id, label }));
    if (models.length >= MAX_MODEL_COUNT) break;
  }
  if (!models.length) throw makeAiServiceError('invalid_response');
  return Object.freeze(models);
}

function deadlineSignal(parent: AbortSignal, deadlineAt: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  parent.addEventListener('abort', abort, { once: true });
  if (parent.aborted) abort();
  const remaining = Math.max(0, deadlineAt - Date.now());
  const timer = setTimeout(abort, remaining);
  return { signal: controller.signal, cleanup: () => { clearTimeout(timer); parent.removeEventListener('abort', abort); } };
}

function extractStructuredOutput(body: unknown): NormalizedGenerationResponse {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw makeAiServiceError('invalid_response');
  const choices = (body as Record<string, any>).choices;
  const choice = Array.isArray(choices) ? choices[0] : undefined;
  const message = choice?.message;
  if (!message || typeof message !== 'object') throw makeAiServiceError('invalid_response');
  if (typeof message.refusal === 'string' && message.refusal.length) return { status: 'refused' };
  if (choice.finish_reason === 'length') return { status: 'incomplete', safeReason: 'output_limit' };
  if (typeof message.content !== 'string' || !message.content.trim()) throw makeAiServiceError('invalid_response');
  try {
    return { status: 'completed', output: JSON.parse(message.content) };
  } catch {
    throw makeAiServiceError('invalid_response');
  }
}

/** OpenAI Chat Completions-compatible adapter. It forwards only the platform-normalized payload. */
export function createCustomOpenAiCompatibleAdapter(
  configStore: CustomProviderConfigStore,
  secretStore: CustomProviderSecretStore,
  fetchImpl: typeof fetch = fetch
): AiProviderAdapter {
  const capabilities: AiProviderCapabilities = Object.freeze({
    structuredOutput: true,
    proposedToolCalls: false,
    abortSignal: true,
    maxInputBytes: 200_000,
    maxOutputBytes: 64_000,
    modalities: Object.freeze(['text'] as const),
  });
  return Object.freeze({
    id: CUSTOM_PROVIDER_ID,
    async capabilities() { return capabilities; },
    async testConnection() {
      const checkedAt = Date.now();
      try {
        const config = await configStore.load();
        if (!config) return { ok: false, checkedAt, errorCode: 'unsupported' as const };
        await fetchCustomProviderModels(config, await secretStore.getApiKey(), { fetchImpl });
        return { ok: true, checkedAt };
      } catch (error: any) {
        return { ok: false, checkedAt, errorCode: error?.code && typeof error.code === 'string' ? error.code : 'provider_error' };
      }
    },
    async generate(request: NormalizedGenerationRequest, options: Parameters<AiProviderAdapter['generate']>[1]) {
      const config = await configStore.load();
      if (!config || !config.modelId || !config.models.some((model) => model.id === (options.modelId || config.modelId))) {
        throw makeAiServiceError('unsupported', options.requestId);
      }
      const modelId = options.modelId || config.modelId;
      const apiKey = await secretStore.getApiKey();
      const deadline = deadlineSignal(options.signal, options.deadlineAt);
      try {
        const body = {
          model: modelId,
          messages: request.messages.map((message) => ({ role: message.role, content: message.content })),
          temperature: 0.2,
          max_tokens: Math.max(64, Math.min(8_192, Math.ceil(request.maxOutputBytes / 2))),
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: request.schemaId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
              strict: true,
              schema: request.responseSchema,
            },
          },
        };
        const { body: responseBody } = await requestJson(completionsUrl(config), {
          method: 'POST',
          headers: authHeaders(apiKey),
          body: JSON.stringify(body),
        }, { signal: deadline.signal, fetchImpl });
        return extractStructuredOutput(responseBody);
      } catch (error: any) {
        if (options.signal.aborted) throw makeAiServiceError('cancelled', options.requestId);
        if (Date.now() >= options.deadlineAt) throw makeAiServiceError('timeout', options.requestId);
        if (error?.code) throw makeAiServiceError(error.code, options.requestId, error.retryAfterMs);
        throw makeAiServiceError('provider_error', options.requestId);
      } finally {
        deadline.cleanup();
      }
    },
  });
}
