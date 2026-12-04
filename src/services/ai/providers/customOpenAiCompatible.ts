import type {
  AiErrorCode,
  AiProviderAdapter,
  AiProviderCapabilities,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
} from '../contracts/types';
import { makeAiServiceError } from '../runtime/errors';
import { utf8ByteLength } from '../contracts/validation';
import { isSafeCustomHeaderName, type CustomProviderSecretHeader } from './apiKeyStoreCore';

export const CUSTOM_PROVIDER_ID = 'custom-openai-compatible';
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
const MAX_MODEL_COUNT = 200;
const MAX_RESPONSE_BYTES = 1_000_000;

export interface CustomProviderModel {
  readonly id: string;
  readonly label: string;
}

export type CustomProviderApiFormat = 'chat_completions' | 'responses';

export interface CustomProviderConfig {
  readonly label: string;
  /** OpenAI-compatible API base URL, usually ending in /v1. */
  readonly baseUrl: string;
  readonly apiFormat: CustomProviderApiFormat;
  /** Header names are ordinary config; secret values are stored separately in SecureStore. */
  readonly customHeaderNames: readonly string[];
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
  getCustomHeaders?(): Promise<readonly CustomProviderSecretHeader[]>;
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
  const apiFormat = raw.apiFormat === undefined ? 'chat_completions' : raw.apiFormat;
  if (apiFormat !== 'chat_completions' && apiFormat !== 'responses') return undefined;
  const rawHeaderNames = raw.customHeaderNames === undefined ? [] : raw.customHeaderNames;
  if (!Array.isArray(rawHeaderNames) || rawHeaderNames.length > 10) return undefined;
  const customHeaderNames: string[] = [];
  const seenHeaderNames = new Set<string>();
  for (const item of rawHeaderNames) {
    if (typeof item !== 'string' || !isSafeCustomHeaderName(item.trim()) || seenHeaderNames.has(item.trim().toLowerCase())) return undefined;
    seenHeaderNames.add(item.trim().toLowerCase());
    customHeaderNames.push(item.trim());
  }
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
    apiFormat,
    customHeaderNames: Object.freeze(customHeaderNames),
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
  if (/\/(models|responses|chat\/completions)$/i.test(path)) return undefined;
  url.pathname = path;
  return url.toString().replace(/\/$/, '');
}

function modelsUrl(config: CustomProviderConfig): string { return `${config.baseUrl}/models`; }
function generationUrl(config: CustomProviderConfig): string {
  return config.apiFormat === 'responses' ? `${config.baseUrl}/responses` : `${config.baseUrl}/chat/completions`;
}

function applicableHeaders(config: CustomProviderConfig, headers: readonly CustomProviderSecretHeader[]): CustomProviderSecretHeader[] {
  const allowed = new Set(config.customHeaderNames.map((name) => name.toLowerCase()));
  return headers.filter((header) => allowed.has(header.name.toLowerCase()) && isSafeCustomHeaderName(header.name));
}

function authHeaders(apiKey?: string, customHeaders: readonly CustomProviderSecretHeader[] = []): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(apiKey?.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {}),
  };
  for (const header of customHeaders) {
    const previous = Object.keys(headers).find((name) => name.toLowerCase() === header.name.toLowerCase());
    if (previous) delete headers[previous];
    headers[header.name] = header.value;
  }
  return headers;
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
  if (status >= 400) return 'provider_request_rejected';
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
    if (!response.ok) throw makeAiServiceError(
      safeErrorCode(response.status),
      undefined,
      response.status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined,
      response.status
    );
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
  options: CustomFetchOptions = {},
  customHeaders: readonly CustomProviderSecretHeader[] = []
): Promise<readonly CustomProviderModel[]> {
  const config = normalizeCustomProviderConfig(configInput);
  if (!config) throw makeAiServiceError('unsupported');
  const { body } = await requestJson(modelsUrl(config), {
    method: 'GET',
    headers: authHeaders(apiKey, applicableHeaders(config, customHeaders)),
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

function monotonicNow(): number {
  const now = globalThis.performance?.now;
  return typeof now === 'function' ? now.call(globalThis.performance) : Date.now();
}

function deadlineSignal(parent: AbortSignal, deadlineAt: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  parent.addEventListener('abort', abort, { once: true });
  if (parent.aborted) abort();
  // deadlineAt comes from AiOrchestrator's monotonic clock (performance.now in supported runtimes).
  const remaining = Math.max(0, deadlineAt - monotonicNow());
  const timer = setTimeout(abort, remaining);
  return { signal: controller.signal, cleanup: () => { clearTimeout(timer); parent.removeEventListener('abort', abort); } };
}

function parseFunctionArguments(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (value.length > 4_096) throw makeAiServiceError('invalid_response');
  try { return JSON.parse(value); }
  catch { throw makeAiServiceError('invalid_response'); }
}

function extractStructuredOutput(body: unknown, apiFormat: CustomProviderApiFormat): NormalizedGenerationResponse {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw makeAiServiceError('invalid_response');
  const raw = body as Record<string, any>;
  let text = '';
  if (apiFormat === 'chat_completions') {
    const choice = Array.isArray(raw.choices) ? raw.choices[0] : undefined;
    const message = choice?.message;
    if (!message || typeof message !== 'object') throw makeAiServiceError('invalid_response');
    if (typeof message.refusal === 'string' && message.refusal.length) return { status: 'refused' };
    if (choice.finish_reason === 'length') return { status: 'incomplete', safeReason: 'output_limit' };
    if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
      if (message.tool_calls.length > 32) throw makeAiServiceError('invalid_response');
      return {
        status: 'tool_calls',
        calls: message.tool_calls.map((call: any) => {
          if (call?.type !== 'function' || typeof call.id !== 'string' || typeof call.function?.name !== 'string') throw makeAiServiceError('invalid_response');
          return { callId: call.id, toolId: call.function.name, args: parseFunctionArguments(call.function.arguments) };
        }),
      };
    }
    if (typeof message.content === 'string') text = message.content;
  } else {
    if (raw.status === 'incomplete' || raw.incomplete_details?.reason === 'max_output_tokens') {
      return { status: 'incomplete', safeReason: 'output_limit' };
    }
    const outputItems = Array.isArray(raw.output) ? raw.output : [];
    const functionCalls = outputItems.filter((item: any) => item?.type === 'function_call');
    if (functionCalls.length) {
      if (functionCalls.length > 32) throw makeAiServiceError('invalid_response');
      return {
        status: 'tool_calls',
        calls: functionCalls.map((call: any) => {
          if (typeof call.call_id !== 'string' || typeof call.name !== 'string') throw makeAiServiceError('invalid_response');
          return { callId: call.call_id, toolId: call.name, args: parseFunctionArguments(call.arguments) };
        }),
      };
    }
    const contents = outputItems.flatMap((item: any) => Array.isArray(item?.content) ? item.content : []);
    if (contents.some((item: any) => item?.type === 'refusal' || typeof item?.refusal === 'string')) return { status: 'refused' };
    text = contents.filter((item: any) => item?.type === 'output_text' && typeof item.text === 'string').map((item: any) => item.text).join('');
    if (!text && typeof raw.output_text === 'string') text = raw.output_text;
  }
  if (!text.trim()) throw makeAiServiceError('invalid_response');
  try {
    return { status: 'completed', output: JSON.parse(text) };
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
    proposedToolCalls: true,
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
        await fetchCustomProviderModels(config, await secretStore.getApiKey(), { fetchImpl }, await secretStore.getCustomHeaders?.() || []);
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
      const customHeaders = applicableHeaders(config, await secretStore.getCustomHeaders?.() || []);
      const deadline = deadlineSignal(options.signal, options.deadlineAt);
      try {
        const schemaName = request.schemaId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
        const schemaFormat = config.apiFormat === 'responses'
          ? { type: 'json_schema', name: schemaName, strict: true, schema: request.responseSchema }
          : { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema: request.responseSchema } };
        const maxTokens = Math.max(64, Math.min(8_192, Math.ceil(request.maxOutputBytes / 2)));
        const providerTools = request.tools?.length
          ? request.tools.map((tool) => config.apiFormat === 'responses'
            ? { type: 'function', name: tool.id, description: tool.description, parameters: tool.inputSchema, strict: true }
            : { type: 'function', function: { name: tool.id, description: tool.description, parameters: tool.inputSchema, strict: true } })
          : undefined;
        const toolChoice = request.toolChoice === 'required' ? 'required' : request.toolChoice === 'none' ? 'none' : 'auto';
        const body = config.apiFormat === 'responses'
          ? {
              model: modelId,
              input: request.messages.map((message) => ({ role: message.role, content: message.content })),
              temperature: request.temperature ?? 0.2,
              max_output_tokens: maxTokens,
              ...(request.toolChoice !== 'required' ? { text: { format: schemaFormat } } : {}),
              ...(providerTools ? { tools: providerTools, tool_choice: toolChoice, parallel_tool_calls: false } : {}),
            }
          : {
              model: modelId,
              messages: request.messages.map((message) => ({ role: message.role, content: message.content })),
              temperature: request.temperature ?? 0.2,
              max_tokens: maxTokens,
              ...(request.toolChoice !== 'required' ? { response_format: schemaFormat } : {}),
              ...(providerTools ? { tools: providerTools, tool_choice: toolChoice, parallel_tool_calls: false } : {}),
            };
        const { body: responseBody } = await requestJson(generationUrl(config), {
          method: 'POST',
          headers: authHeaders(apiKey, customHeaders),
          body: JSON.stringify(body),
        }, { signal: deadline.signal, fetchImpl });
        return extractStructuredOutput(responseBody, config.apiFormat);
      } catch (error: any) {
        if (options.signal.aborted) throw makeAiServiceError('cancelled', options.requestId);
        if (monotonicNow() >= options.deadlineAt) throw makeAiServiceError('timeout', options.requestId);
        if (error?.code) throw makeAiServiceError(error.code, options.requestId, error.retryAfterMs, error.providerStatus);
        throw makeAiServiceError('provider_error', options.requestId);
      } finally {
        deadline.cleanup();
      }
    },
  });
}
