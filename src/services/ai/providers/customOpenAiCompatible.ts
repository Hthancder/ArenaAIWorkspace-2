import type {
  AiErrorCode,
  AiProviderAdapter,
  AiProviderCapabilities,
  AiStreamEvent,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
  ProviderMessage,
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
    const response = await (options.fetchImpl ?? fetch)(url, { ...init, redirect: 'error', signal: options.signal });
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

function deadlineSignal(parent: AbortSignal | undefined, deadlineAt: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  // The adapter is also called from tests and connection checks with no caller signal; a hard crash
  // on `undefined.addEventListener` is not an acceptable answer to that.
  parent?.addEventListener('abort', abort, { once: true });
  if (parent?.aborted) abort();
  // deadlineAt comes from AiOrchestrator's monotonic clock (performance.now in supported runtimes).
  const remaining = Math.max(0, deadlineAt - monotonicNow());
  const timer = setTimeout(abort, remaining);
  return { signal: controller.signal, cleanup: () => { clearTimeout(timer); parent?.removeEventListener('abort', abort); } };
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

interface StreamedCall {
  callId: string;
  toolId: string;
  argumentsText: string;
}

function notifyStream(callback: ((event: AiStreamEvent) => void) | undefined, event: AiStreamEvent): void {
  try { callback?.(event); } catch { /* Stream observers must not break provider execution. */ }
}

function createSseParser(
  apiFormat: CustomProviderApiFormat,
  onStreamEvent?: (event: AiStreamEvent) => void,
  onResponseCreated?: (id:string) => void,
): { push(block: string): void; finish(): NormalizedGenerationResponse } {
  let content = '';
  let finishReason = '';
  let refused = false;
  let finalResponse: unknown;
  const calls = new Map<number, StreamedCall>();
  const responseCalls = new Map<string, StreamedCall>();
  /** Did the provider tell us the response was finished, or did the socket just go quiet? */
  let responseId: string | undefined;

  const push = (block: string) => {
    const lines = block.split(/\r?\n/);
    const eventName = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() || '';
    const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).replace(/^ /, '')).join('\n');
    if (!data || data === '[DONE]') return;
    let value: any;
    try { value = JSON.parse(data); } catch { throw makeAiServiceError('invalid_response'); }
    if (value?.error || eventName === 'response.failed') throw makeAiServiceError('provider_error');

    if (apiFormat === 'chat_completions') {
      // Use the first requested choice consistently even if a gateway sends other choices.
      const choice = value?.choices?.find?.((item: { index?: number }) => item?.index === 0)
        ?? (value?.choices?.length === 1 && value.choices[0]?.index === undefined ? value.choices[0] : undefined);
      if (finishReason) return;
      const delta = choice?.delta;
      if (typeof delta?.content === 'string' && delta.content) {
        content += delta.content;
        notifyStream(onStreamEvent, { type: 'text_delta', delta: delta.content });
      }
      if (typeof delta?.refusal === 'string' && delta.refusal) refused = true;
      if (typeof choice?.message?.refusal === 'string') refused = true;
      if (Array.isArray(delta?.tool_calls)) {
        for (const partial of delta.tool_calls) {
          const index = Number.isInteger(partial?.index) && partial.index >= 0 ? partial.index : 0;
          const call = calls.get(index) || { callId: '', toolId: '', argumentsText: '' };
          if (typeof partial.id === 'string') call.callId = partial.id;
          const fn = partial.function;
          if (typeof fn?.name === 'string') call.toolId += fn.name;
          if (typeof fn?.arguments === 'string') call.argumentsText += fn.arguments;
          calls.set(index, call);
          notifyStream(onStreamEvent, {
            type: 'tool_call_delta', index,
            ...(typeof fn?.name === 'string' ? { toolId: call.toolId } : {}),
            ...(typeof fn?.arguments === 'string' ? { argumentsDelta: fn.arguments } : {}),
          });
        }
      }
      if (typeof choice?.finish_reason === 'string') finishReason = choice.finish_reason;
      return;
    }

    if (finalResponse) return;
    if (eventName === 'response.created' && typeof value.response?.id === 'string') {
      if (responseId && responseId !== value.response.id) throw makeAiServiceError('invalid_response');
      responseId = value.response.id;
      onResponseCreated?.(responseId!);
    }
    if (eventName === 'response.output_text.delta' && typeof value.delta === 'string') {
      content += value.delta;
      notifyStream(onStreamEvent, { type: 'text_delta', delta: value.delta });
    } else if (eventName === 'response.refusal.delta') {
      refused = true;
    } else if (eventName === 'response.output_item.added' || eventName === 'response.output_item.done') {
      const item = value.item;
      if (item?.type === 'function_call') {
        const key = typeof item.id === 'string' ? item.id : String(value.output_index ?? 0);
        const call = responseCalls.get(key) || { callId: '', toolId: '', argumentsText: '' };
        if (typeof item.call_id === 'string') call.callId = item.call_id;
        if (typeof item.name === 'string') call.toolId = item.name;
        if (typeof item.arguments === 'string') call.argumentsText = item.arguments;
        responseCalls.set(key, call);
        if (eventName === 'response.output_item.added') notifyStream(onStreamEvent, {
          type: 'tool_call_delta', index: Number.isInteger(value.output_index) ? value.output_index : responseCalls.size - 1,
          ...(call.toolId ? { toolId: call.toolId } : {}),
        });
      }
    } else if (eventName === 'response.function_call_arguments.delta' && typeof value.delta === 'string') {
      const key = typeof value.item_id === 'string' ? value.item_id : String(value.output_index ?? 0);
      const call = responseCalls.get(key) || { callId: '', toolId: '', argumentsText: '' };
      call.argumentsText += value.delta;
      responseCalls.set(key, call);
      notifyStream(onStreamEvent, {
        type: 'tool_call_delta', index: Number.isInteger(value.output_index) ? value.output_index : responseCalls.size - 1,
        argumentsDelta: value.delta,
      });
    } else if (eventName === 'response.function_call_arguments.done') {
      const key = typeof value.item_id === 'string' ? value.item_id : String(value.output_index ?? 0);
      const call = responseCalls.get(key) || { callId: '', toolId: '', argumentsText: '' };
      if (typeof value.arguments === 'string') call.argumentsText = value.arguments;
      responseCalls.set(key, call);
    }
    if (eventName === 'response.completed' || eventName === 'response.incomplete') {
      if (!value.response || (responseId && value.response.id !== responseId)) {
        throw makeAiServiceError('invalid_response');
      }
      if (eventName === 'response.incomplete') {
        finalResponse = { status: 'incomplete' };
      } else {
        if (value.response.status !== 'completed') throw makeAiServiceError('invalid_response');
        finalResponse = value.response;
      }
    }
  };

  return {
    push,
    finish() {
      if (apiFormat === 'responses') {
        if (!finalResponse) throw makeAiServiceError('incomplete_response');
        return extractStructuredOutput(finalResponse, apiFormat);
      }
      if (!finishReason) throw makeAiServiceError('incomplete_response');
      if (refused || finishReason === 'content_filter') return { status: 'refused' };
      if (finishReason === 'length') return { status: 'incomplete', safeReason: 'output_limit' };
      if (finishReason === 'tool_calls') {
        const streamedCalls = [...calls.values()];
        const ids = new Set(streamedCalls.map(call => call.callId));
        if (!streamedCalls.length || streamedCalls.length > 32 || ids.size !== streamedCalls.length ||
            streamedCalls.some(call => !call.callId || !call.toolId)) throw makeAiServiceError('invalid_response');
        return {
          status: 'tool_calls',
          calls: streamedCalls.map(call => ({
            callId: call.callId,
            toolId: call.toolId,
            args: parseFunctionArguments(call.argumentsText),
          })),
        };
      }
      if (finishReason !== 'stop' || calls.size || !content.trim()) throw makeAiServiceError('invalid_response');
      try { return { status: 'completed', output: JSON.parse(content) }; }
      catch { throw makeAiServiceError('invalid_response'); }
    },
  };
}

function parseSseText(
  text: string,
  apiFormat: CustomProviderApiFormat,
  onStreamEvent?: (event: AiStreamEvent) => void,
  onResponseCreated?: (id:string) => void,
): NormalizedGenerationResponse {
  if (utf8ByteLength(text) > MAX_RESPONSE_BYTES) throw makeAiServiceError('invalid_response');
  const parser = createSseParser(apiFormat, onStreamEvent, onResponseCreated);
  let rest = text;
  while (rest) {
    const match = /\r\n\r\n|\n\n|\r\r/.exec(rest);
    if (!match || match.index === undefined) break;
    parser.push(rest.slice(0, match.index));
    rest = rest.slice(match.index + match[0].length);
  }
  if (rest.trim()) parser.push(rest);
  return parser.finish();
}

async function readStreamingResponse(
  response: Response,
  apiFormat: CustomProviderApiFormat,
  onStreamEvent?: (event: AiStreamEvent) => void,
  onResponseCreated?: (id:string) => void,
  expectedSnapshotId?: string,
): Promise<NormalizedGenerationResponse> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const reader = response.body?.getReader?.();

  /** A body is SSE if its first meaningful characters look like SSE fields. */
  const isSse = (text: string) => /^(data|event|id|retry|:)/.test(text.trimStart());

  const asJson = (text: string): NormalizedGenerationResponse => {
    if (utf8ByteLength(text) > MAX_RESPONSE_BYTES) throw makeAiServiceError('invalid_response');
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw makeAiServiceError('invalid_response'); }
    if (expectedSnapshotId) {
      const snapshot = parsed as {id?:unknown;status?:unknown} | null;
      if (snapshot?.id !== expectedSnapshotId || snapshot.status !== 'completed') throw makeAiServiceError('incomplete_response');
    }
    const result = extractStructuredOutput(parsed, apiFormat);
    if (expectedSnapshotId && result.status!=='completed') throw makeAiServiceError('incomplete_response');
    return result;
  };

  if (!reader) {
    const text = await response.text();
    if (isSse(text) || (contentType.includes('text/event-stream') && text.trimStart().startsWith('data:'))) {
      if (expectedSnapshotId) throw makeAiServiceError('invalid_response');
      return parseSseText(text, apiFormat, onStreamEvent, onResponseCreated);
    }
    return asJson(text);
  }

  const decoder = new TextDecoder();
  const parser = createSseParser(apiFormat, onStreamEvent, onResponseCreated);
  let buffer = '';
  let received = 0;
  /** Undecided until the first bytes arrive: the header alone is not trustworthy. */
  let mode: 'unknown' | 'sse' | 'json' = 'unknown';
  let json = '';

  const consume = (chunk: string) => {
    if (mode === 'unknown') {
      if (!chunk.trim()) return;
      // A JSON answer starts with `{` or `[`; every SSE body starts with a field name.
      // A read can split the literal "data:" before the colon.
      const first = chunk.trimStart()[0];
      mode = first === '{' || first === '[' ? 'json' : 'sse';
    }
    if (mode === 'json') {
      json += chunk;
      return;
    }
    buffer += chunk;
    while (true) {
      const match = /\r\n\r\n|\n\n|\r\r/.exec(buffer);
      if (!match || match.index === undefined) break;
      parser.push(buffer.slice(0, match.index));
      buffer = buffer.slice(match.index + match[0].length);
    }
  };

  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      received += next.value.byteLength;
      if (received > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw makeAiServiceError('invalid_response');
      }
      consume(decoder.decode(next.value, { stream: true }));
    }
    consume(decoder.decode());
    const finalMode: string = mode;
    if (finalMode !== 'sse') return asJson(json);
    if (expectedSnapshotId) throw makeAiServiceError('invalid_response');
    if (buffer.trim()) parser.push(buffer);
    return parser.finish();
  } catch (error) {
    try { await reader.cancel(); } catch { /* best-effort stream cleanup */ }
    throw error;
  }
}

/**
 * Provider-shaped messages.
 *
 * The platform carries tool correlation on the message (`toolCallId`, `name`, `toolCalls`); each API
 * format spells it differently, and getting it wrong is not cosmetic: without `tool_call_id` an
 * OpenAI-compatible endpoint rejects the follow-up request, and without the assistant's `tool_calls`
 * the model sees a result for a call it has no record of asking for. That is what made tool rounds
 * stall halfway through a conversation.
 */
function toChatMessage(message: ProviderMessage): Record<string, unknown> {
  if (message.role === 'assistant' && message.toolCalls?.length) {
    return {
      role: 'assistant',
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.callId,
        type: 'function',
        function: { name: call.toolId, arguments: call.arguments },
      })),
    };
  }
  if (message.role === 'tool') {
    return {
      role: 'tool',
      content: message.content,
      ...(message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
      ...(message.name ? { name: message.name } : {}),
    };
  }
  return { role: message.role, content: message.content };
}

/**
 * One provider message may become several Responses API input items.
 *
 * The Responses API has no `tool_calls` field: the assistant's call is its own `function_call` item,
 * and the result is a `function_call_output` correlated by `call_id`. Dropping the call — which is
 * what sending only `{role:'assistant'}` did — left an output that answers a call the model has no
 * record of, and OpenAI-compatible gateways reject that with a 400 in the middle of a tool round.
 */
function toResponsesInput(message: ProviderMessage): Array<Record<string, unknown>> {
  if (message.role === 'tool') {
    return [{
      type: 'function_call_output',
      call_id: message.toolCallId ?? '',
      output: message.content,
    }];
  }
  if (message.role === 'assistant' && message.toolCalls?.length) {
    const items: Array<Record<string, unknown>> = [];
    if (message.content) items.push({ role: 'assistant', content: [{ type: 'output_text', text: message.content }] });
    for (const call of message.toolCalls) {
      items.push({
        type: 'function_call',
        call_id: call.callId,
        name: call.toolId,
        arguments: call.arguments,
      });
    }
    return items;
  }
  return [{ role: message.role, content: message.content }];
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
    /**
     * What this proves: the saved endpoint answers the declared GET /models request with the saved
     * key and headers. What it does not prove: that the configured model can generate. The settings
     * screen says so in the same words.
     */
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
        const maxTokens = Math.min(request.maxOutputTokens ?? 8_192, Math.max(64, Math.min(8_192, Math.ceil(request.maxOutputBytes / 2))));
        const providerTools = request.tools?.length
          ? request.tools.map((tool) => config.apiFormat === 'responses'
            ? { type: 'function', name: tool.id, description: tool.description, parameters: tool.inputSchema, strict: true }
            : { type: 'function', function: { name: tool.id, description: tool.description, parameters: tool.inputSchema, strict: true } })
          : undefined;
        const toolChoice = request.toolChoice === 'required' ? 'required' : request.toolChoice === 'none' ? 'none' : 'auto';
        const streaming = typeof options.onStreamEvent === 'function';
        const body = config.apiFormat === 'responses'
          ? {
              model: modelId,
              input: request.messages.flatMap(toResponsesInput),
              temperature: request.temperature ?? 0.2,
              max_output_tokens: maxTokens,
              ...(streaming ? { stream: true } : {}),
              ...(request.toolChoice !== 'required' ? { text: { format: schemaFormat } } : {}),
              ...(providerTools ? { tools: providerTools, tool_choice: toolChoice, parallel_tool_calls: false } : {}),
            }
          : {
              model: modelId,
              messages: request.messages.map(toChatMessage),
              temperature: request.temperature ?? 0.2,
              max_tokens: maxTokens,
              ...(streaming ? { stream: true } : {}),
              ...(request.toolChoice !== 'required' ? { response_format: schemaFormat } : {}),
              ...(providerTools ? { tools: providerTools, tool_choice: toolChoice, parallel_tool_calls: false } : {}),
            };
        const headers = authHeaders(apiKey, customHeaders);
        if (streaming) headers.Accept = 'text/event-stream, application/json';
        const encodedBody = JSON.stringify(body);
        const route = {baseUrl:config.baseUrl,modelId,apiFormat:config.apiFormat,allowInsecureHttp:config.allowInsecureHttp,customHeaderNames:config.customHeaderNames};
        if(options.beforeTransfer)await options.beforeTransfer(route);
        if(deadline.signal.aborted)throw makeAiServiceError('cancelled',options.requestId);
        try { options.onStreamEvent?.({type:'transport_handoff'}); } catch { /* Telemetry cannot block transport. */ }
        const response = await fetchImpl(generationUrl(config), {
          redirect: 'error',
          method: 'POST',
          headers,
          body: encodedBody,
          signal: deadline.signal,
        });
        if (!response.ok) throw makeAiServiceError(
          safeErrorCode(response.status), options.requestId,
          response.status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined,
          response.status
        );
        let responseId: string | undefined;
        try {
          return await readStreamingResponse(response, config.apiFormat, options.onStreamEvent,id=>{responseId=id;});
        } catch (error) {
          const recheck = options.beforeTransfer;
          // Retrieve a final snapshot only from the documented OpenAI Responses endpoint.
          // Never opt into new retention, resend the POST, or execute calls from a recovered snapshot.
          if (!recheck || config.baseUrl!=='https://api.openai.com/v1' || config.apiFormat!=='responses' ||
              !responseId || !/^resp_[a-zA-Z0-9_-]{1,160}$/.test(responseId) || deadline.signal.aborted ||
              (!(error instanceof TypeError) && (error as {code?:string})?.code!=='incomplete_response')) throw error;
          const verify = async () => {
            const current = await configStore.load();
            const liveKey = await secretStore.getApiKey();
            const liveHeaders = current ? applicableHeaders(current,await secretStore.getCustomHeaders?.() || []) : [];
            if (!current || JSON.stringify(current)!==JSON.stringify(config) || liveKey!==apiKey ||
                JSON.stringify(liveHeaders)!==JSON.stringify(customHeaders)) throw makeAiServiceError('cancelled',options.requestId);
            await recheck(route);
            if(deadline.signal.aborted)throw makeAiServiceError('cancelled',options.requestId);
          };
          await verify();
          try {
            const snapshot = await fetchImpl(`${generationUrl(config)}/${responseId}`,{
              redirect:'error',method:'GET',headers:authHeaders(apiKey,customHeaders),signal:deadline.signal,
            });
            if (!snapshot.ok) throw error;
            const result = await readStreamingResponse(snapshot,'responses',undefined,undefined,responseId);
            await verify();
            return result;
          } catch (failure) {
            if ((failure as {code?:string})?.code==='cancelled' || deadline.signal.aborted) throw failure;
            throw error;
          }
        }
      } catch (error: any) {
        if (options.signal?.aborted) throw makeAiServiceError('cancelled', options.requestId);
        if (monotonicNow() >= options.deadlineAt) throw makeAiServiceError('timeout', options.requestId);
        if (error?.code) throw makeAiServiceError(error.code, options.requestId, error.retryAfterMs, error.providerStatus);
        throw makeAiServiceError('provider_error', options.requestId);
      } finally {
        deadline.cleanup();
      }
    },
  });
}
