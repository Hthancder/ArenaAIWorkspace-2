import { assertToolPairs, localToolArguments, ResponseReferences, ResponsesCallFrames, strictToolParameters } from './toolWire';
import { effectiveOutputTokens, generationFor, normalizeGenerationProfiles, type GenerationProfiles } from './generationProfiles';
import { isDjPlainText } from '../contracts/djAnswerText';
import type {
  AiErrorCode,
  AiProviderAdapter,
  AiProviderCapabilities,
  AiStreamEvent,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
  ProviderMessage,
} from '../contracts/types';
import { AiServiceError, makeAiServiceError, ToolEnvelopeRejected } from '../runtime/errors';
import { isAiModelId, utf8ByteLength } from '../contracts/validation';
import { isSafeCustomHeaderName, type CustomProviderSecretHeader } from './apiKeyStoreCore';

export const CUSTOM_PROVIDER_ID = 'custom-openai-compatible';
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
  /** Explicit connection opt-in; not every Responses-compatible model supports this parameter. */
  readonly requestPublicSummary?: true;
  readonly compatibilityMode?: true;
  /** Absent on v71. Preserve its compatibility-mode default until explicitly changed. */
  readonly streamingEnabled?: boolean;
  readonly compactTools?: true;
  readonly generation?: GenerationProfiles;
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
  const generation=normalizeGenerationProfiles(raw.generation,baseUrl);
  if (raw.generation!==undefined && !generation) return undefined;
  const rawHeaderNames = raw.customHeaderNames === undefined ? [] : raw.customHeaderNames;
  if (!Array.isArray(rawHeaderNames) || rawHeaderNames.length > 10) return undefined;
  const customHeaderNames: string[] = [];
  const seenHeaderNames = new Set<string>();
  for (const item of rawHeaderNames) {
    if (typeof item !== 'string' || !isSafeCustomHeaderName(item.trim()) || seenHeaderNames.has(item.trim().toLowerCase())) return undefined;
    seenHeaderNames.add(item.trim().toLowerCase());
    customHeaderNames.push(item.trim());
  }
  const modelId = isAiModelId(raw.modelId) ? raw.modelId : undefined;
  const rawModels = Array.isArray(raw.models) ? raw.models.slice(0, MAX_MODEL_COUNT) : [];
  const seen = new Set<string>();
  const models = rawModels.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const model = item as Record<string, unknown>;
    if (!isAiModelId(model.id) || seen.has(model.id)) return [];
    const label = typeof model.label === 'string' && model.label.trim().length <= 120 ? model.label.trim() : model.id;
    seen.add(model.id);
    return [Object.freeze({ id: model.id, label })];
  });
  if (modelId && !seen.has(modelId)) models.unshift(Object.freeze({ id: modelId, label: modelId }));
  return Object.freeze({
    label: raw.label.trim(),
    baseUrl,
    apiFormat,
    ...(generation ? {generation} : {}),
    ...(typeof raw.streamingEnabled==='boolean' ? {streamingEnabled:raw.streamingEnabled} : {}),
    ...(raw.compactTools===true ? {compactTools:true as const} : {}),
    ...(raw.compatibilityMode===true ? {compatibilityMode:true as const} : {}),
    ...(apiFormat==='responses' && raw.requestPublicSummary===true ? {requestPublicSummary:true as const} : {}),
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

// Optional diagnostic only. Never await an unbounded error stream or copy its message.
// The service error constructor subsequently checks the parameter against a fixed enum.
async function rejectedParameter(response:Response):Promise<{field:string; unsupported:boolean}|undefined> {
  if (response.status!==400 && response.status!==422) return;
  const limit=16384;
  try {
    const length=Number(response.headers.get('content-length') || 0);
    if (length>limit || !/json/i.test(response.headers.get('content-type') || '')) return;
    let raw:string;
    if (typeof response.body?.getReader==='function' && typeof TextDecoder==='function') {
      const reader=response.body.getReader();
      const stop=()=>{void reader.cancel().catch(()=>{});};
      let expired=false;
      const timer=setTimeout(()=>{expired=true;stop();},300);
      try {
        const data=new Uint8Array(limit);
        let count=0;
        while (true) {
          const {done,value}=await reader.read();
          if (done) break;
          if (count+value.byteLength>limit) {stop();return;}
          data.set(value,count);count+=value.byteLength;
        }
        if (expired) return; // Local cancellation is not a complete rejection envelope.
        raw=new TextDecoder().decode(data.subarray(0,count));
      } finally { clearTimeout(timer); }
    } else {
      // RN's fetch can expose only a finished, buffered body.
      if (!(length>0)) return;
      raw=await response.text();
    }
    if (raw.length>limit) return;
    const payload=JSON.parse(raw);
    const error=payload?.error;
    if(typeof error?.param==='string') return {field:error.param,
      unsupported:(error.code==='unsupported_parameter' || error.code==='unknown_parameter') &&
        (error.type==null || error.type==='invalid_request_error' || error.type===error.code) &&
        (error.status==null || error.status===response.status) &&
        !('choices' in payload || 'output' in payload || 'response' in payload)};
  } catch {return;}
}

// Do not infer capabilities from a gateway's model name or error prose. A
// malformed argument/schema, rate limit, 2xx error or generic 400 never qualifies.
function rejectedToolContract(field:string, api:CustomProviderApiFormat, toolCount:number, compact:boolean) {
  if (field==='tools') return 'prompt_only';
  if (compact) return;
  if (field==='parallel_tool_calls' || field==='tool_choice' ||
      field===(api==='responses'?'text.format':'response_format')) return 'compact';
  const strict = (api==='responses' ? /^tools\[(0|[1-9]\d?)\]\.strict$/ :
    /^tools\[(0|[1-9]\d?)\]\.function\.strict$/).exec(field);
  if (strict && Number(strict[1])<toolCount) return 'compact';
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
    if (!isAiModelId(raw.id) || seen.has(raw.id)) continue;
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

/**
 * Some compatible servers ignore json_schema. Accept their final *assistant text* as
 * a DJ reply, not as executable data. Never repair a truncated JSON object, guess a
 * tool from prose or relax the contract for structured-only features.
 */
function decodeAnswer(text: string, allowDjText: boolean): NormalizedGenerationResponse {
  const value = text.trim();
  if (!value) throw makeAiServiceError('invalid_response');
  try {
    const parsed:unknown=JSON.parse(value);
    // A terse answer like “3” is also a valid JSON number. Retain its
    // original spelling as visible text, never as a call or structured claim.
    if (allowDjText && typeof parsed==='number' && Number.isFinite(parsed) && isDjPlainText(value))
      return {status:'completed',output:{reply:value,searched:false,toolCallCount:0}};
    return { status: 'completed', output: parsed };
  } catch {
    if (!allowDjText) throw makeAiServiceError('invalid_response');
  }
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*)\r?\n```$/i.exec(value);
  if (fence) {
    let object: unknown;
    try { object = JSON.parse(fence[1]); } catch { throw makeAiServiceError('invalid_response'); }
    if (object && typeof object === 'object' && 'reply' in object && typeof object.reply === 'string' &&
        Object.keys(object).every(key => ['reply','searched','toolCallCount'].includes(key))) {
      return { status: 'completed', output: {reply: object.reply, searched: false, toolCallCount: 0} };
    }
    throw makeAiServiceError('invalid_response');
  }
  if (!isDjPlainText(value)) throw makeAiServiceError('invalid_response');
  return { status: 'completed', output: {reply: value, searched: false, toolCallCount: 0} };
}

// A relay may omit the index for one choice. Never combine content and a stop
// marker from different choices, or silently take the first of two primary choices.
function primaryChoice(choices: unknown) {
  if (!Array.isArray(choices)) return undefined;
  const matches = choices.filter(choice => choice?.index === 0);
  if (matches.length > 1) throw makeAiServiceError('invalid_response');
  return matches[0] ?? (choices.length === 1 && choices[0]?.index === undefined ? choices[0] : undefined);
}

// A relay may send an error inside a successful HTTP envelope. Never echo its text.
function envelopeError(value:unknown){
  const error=value as {code?:unknown;type?:unknown;status?:unknown;param?:unknown} | null;
  const code=String(typeof error?.code==='string'?error.code:error?.type??'').toLowerCase();
  if(['invalid_api_key','authentication_error','unauthorized','permission_denied'].includes(code))return makeAiServiceError('unauthorized');
  if(['rate_limit_exceeded','rate_limit_error','insufficient_quota'].includes(code))return makeAiServiceError('rate_limited');
  if(code==='context_length_exceeded')return makeAiServiceError('context_too_small');
  if(['unsupported_parameter','unsupported_value','model_not_found','invalid_request_error','invalid_json_schema','invalid_function_parameters'].includes(code) ||
    error?.type==='invalid_request_error')return makeAiServiceError('provider_request_rejected',undefined,undefined,undefined,
      typeof error?.param==='string'?error.param:undefined);
  const status=typeof error?.status==='number'?error.status:typeof error?.code==='number'?error.code:0;
  return makeAiServiceError(status>=400 && status<=599?safeErrorCode(status):'provider_error');
}

function extractStructuredOutput(body: unknown, apiFormat: CustomProviderApiFormat, allowDjText: boolean): NormalizedGenerationResponse {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw makeAiServiceError('invalid_response');
  const raw = body as Record<string, any>;
  let text = '';
  if (raw.error) throw envelopeError(raw.error);
  if (apiFormat === 'chat_completions') {
    if (raw.object === 'response' || Array.isArray(raw.output) || typeof raw.output_text === 'string') {
      throw makeAiServiceError('provider_format_mismatch');
    }
    const choice = primaryChoice(raw.choices);
    const message = choice?.message;
    if (!message || typeof message !== 'object') throw makeAiServiceError('invalid_response');
    if (message.role != null && message.role !== 'assistant') throw makeAiServiceError('invalid_response');
    if (choice.finish_reason === 'content_filter' || (typeof message.refusal === 'string' && message.refusal.length)) return { status: 'refused' };
    if (choice.finish_reason === 'length') return { status: 'incomplete', safeReason: 'output_limit' };
    if (message.function_call != null) throw makeAiServiceError('invalid_response');
    if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
      if (choice.finish_reason == null) throw makeAiServiceError('incomplete_response');
      if (choice.finish_reason !== 'tool_calls' || message.tool_calls.length > 32 ||
          new Set(message.tool_calls.map((call: any) => call?.id)).size !== message.tool_calls.length)
        throw makeAiServiceError('invalid_response');
      return {
        status: 'tool_calls',
        calls: message.tool_calls.map((call: any) => {
          if (call?.type !== 'function' || typeof call.id !== 'string' || !call.id.trim() ||
              typeof call.function?.name !== 'string' || !call.function.name.trim()) throw makeAiServiceError('invalid_response');
          return { callId: call.id, toolId: call.function.name, args: parseFunctionArguments(call.function.arguments) };
        }),
      };
    }
    if ((message.tool_calls != null && !Array.isArray(message.tool_calls)) ||
        (choice.finish_reason != null && choice.finish_reason !== 'stop')) throw makeAiServiceError('invalid_response');
    allowDjText = allowDjText && choice.finish_reason === 'stop';
    if (typeof message.content === 'string') text = message.content;
  } else {
    if (Array.isArray(raw.choices)) throw makeAiServiceError('provider_format_mismatch');
    if (raw.status === 'failed') throw makeAiServiceError('provider_error');
    if (raw.incomplete_details?.reason === 'content_filter') return {status:'refused'};
    if (raw.status === 'incomplete' || raw.incomplete_details != null) {
      return { status: 'incomplete', ...(raw.incomplete_details?.reason === 'max_output_tokens' ? {safeReason:'output_limit'} : {}) };
    }
    const outputItems = Array.isArray(raw.output) ? raw.output : [];
    if (raw.status != null && raw.status !== 'completed') throw makeAiServiceError('incomplete_response');
    const messages = outputItems.filter((item: any) => item?.type === 'message');
    if (messages.some((item: any) => (item.role != null && item.role !== 'assistant') ||
        (item.status != null && item.status !== 'completed'))) throw makeAiServiceError('invalid_response');
    const contents = messages.flatMap((item: any) => Array.isArray(item.content) ? item.content : []);
    if (contents.some((item: any) => item?.type === 'refusal' || typeof item?.refusal === 'string')) return { status: 'refused' };
    const functionCalls = outputItems.filter((item: any) => item?.type === 'function_call');
    if (functionCalls.length) {
      if (raw.status !== 'completed') throw makeAiServiceError('incomplete_response');
      // call_id correlates the output; item.id identifies a streamed item. Neither
      // may point to two actions in the same envelope. Relays can omit item.id.
      const itemIds = outputItems.flatMap((item:any) => item?.id == null ? [] : [item.id]);
      if (functionCalls.length > 32 || new Set(functionCalls.map((call: any) => call.call_id)).size !== functionCalls.length ||
          itemIds.some((id:unknown) => typeof id !== 'string' || !id || id.length > 200) ||
          new Set(itemIds).size !== itemIds.length) throw makeAiServiceError('invalid_response');
      return {
        status: 'tool_calls',
        calls: functionCalls.map((call: any) => {
          if ((call.status !== undefined && call.status !== 'completed') ||
              typeof call.call_id !== 'string' || !call.call_id.trim() ||
              typeof call.name !== 'string' || !call.name.trim()) throw makeAiServiceError('invalid_response');
          return { callId: call.call_id, toolId: call.name, args: parseFunctionArguments(call.arguments) };
        }),
      };
    }
    text = contents.filter((item: any) => item?.type === 'output_text' && typeof item.text === 'string').map((item: any) => item.text).join('');
    if (!text && !outputItems.length && typeof raw.output_text === 'string') text = raw.output_text;
    allowDjText = allowDjText && raw.status === 'completed' && !raw.incomplete_details &&
      messages.length <= 1 && outputItems.every((item: any) => item?.type === 'message' || item?.type === 'reasoning') &&
      contents.every((item: any) => item?.type === 'output_text' && typeof item.text === 'string');
  }
  return decodeAnswer(text, allowDjText);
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
  allowDjText: boolean,
  onStreamEvent?: (event: AiStreamEvent) => void,
  onResponseCreated?: (id:string) => void,
  onFinalOutput?: (output:unknown) => void,
): { push(block: string): void; terminal():boolean; finish(): NormalizedGenerationResponse } {
  let content = '';
  let finishReason = '';
  let refused = false;
  let finalResponse: unknown;
  const calls = new Map<number, StreamedCall>();
  const responseCalls = new ResponsesCallFrames();
  // Explicit sequence_number is a packet identity. Neither the request id nor
  // the literal delta text is unique: syllables, digits and braces can repeat.
  const packets = new Map<number,string>();
  /** Did the provider tell us the response was finished, or did the socket just go quiet? */
  let responseId: string | undefined;
  let created = false;
  // The completion ID is shared across chunks, not a packet number or a call ID.
  // Accept relays that omit it, but never join pieces belonging to different runs.
  const bind = (id:unknown) => {
    if (id == null) return;
    if (typeof id !== 'string' || !id || id.length > 256 || responseId && responseId !== id)
      throw makeAiServiceError('invalid_response');
    responseId = id;
  };
  let ended = false;
  // Bind public summary frames to an actual reasoning ITEM and summary PART on this stream.
  // Do not look at reasoning_text, reasoning_content, encrypted_content, or arbitrary result fields.
  const items = new Map<string,number>(), parts = new Set<string>();
  let emitted=0, lastPart='';
  const partKey=(v:{item_id?:unknown;summary_index?:unknown})=>JSON.stringify([v.item_id,v.summary_index]);
  const push = (block: string) => {
    const lines = block.split(/\r\n|\r|\n/);
    const eventField = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() || '';
    const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).replace(/^ /, '')).join('\n');
    if (ended || !data) return;
    if (data.trim() === '[DONE]') {ended=true;return;}
    let value: any;
    try { value = JSON.parse(data); } catch { throw makeAiServiceError('invalid_response'); }
    // Some relays forward the typed JSON in data: but strip SSE's optional event: field.
    // A named event must agree with its payload. Never switch the configured API or resend.
    const payloadType = typeof value?.type === 'string' ? value.type : '';
    const named = eventField && eventField !== 'message' ? eventField : '';
    if (named && payloadType && named !== payloadType &&
        (named.startsWith('response.') || payloadType.startsWith('response.'))) throw makeAiServiceError('invalid_response');
    const eventName = named || payloadType;
    if (value?.error || eventName === 'error' || eventName === 'response.failed') throw envelopeError(value?.error ?? value?.response?.error ?? value);

    if (value?.sequence_number!=null) {
      const seq=value.sequence_number;
      if(!Number.isSafeInteger(seq)||seq<0)throw makeAiServiceError('invalid_response');
      const packet=eventName+'\n'+data;
      if(packets.has(seq)){
        if(packets.get(seq)!==packet)throw makeAiServiceError('invalid_response');
        return;
      }
      packets.set(seq,packet);
    }
    if (apiFormat === 'chat_completions') {
      if (eventName.startsWith('response.')) throw makeAiServiceError('provider_format_mismatch');
      const choice = primaryChoice(value?.choices);
      if (!choice) return; // E.g. a trailing usage-only chunk.
      bind(value.id);
      const delta = choice.delta;
      if (finishReason) {
        if (choice.finish_reason && choice.finish_reason !== finishReason || delta?.refusal || delta?.content ||
            delta?.tool_calls?.length || delta?.function_call || choice.message) throw makeAiServiceError('invalid_response');
        return;
      }
      if ((delta?.role != null && delta.role !== 'assistant') || delta?.function_call != null ||
          (delta?.tool_calls != null && !Array.isArray(delta.tool_calls)) || choice?.message?.tool_calls != null ||
          choice?.message?.function_call != null) throw makeAiServiceError('invalid_response');
      if (typeof delta?.content === 'string' && delta.content) {
        content += delta.content;
        notifyStream(onStreamEvent, { type: 'text_delta', delta: delta.content });
      }
      if (typeof delta?.refusal === 'string' && delta.refusal) refused = true;
      if (typeof choice?.message?.refusal === 'string') refused = true;
      if (Array.isArray(delta?.tool_calls)) {
        for (const partial of delta.tool_calls) {
          const index=partial?.index??0;
          if(!partial||!Number.isSafeInteger(index)||index<0||index>=32 ||
            (partial.index==null && (delta.tool_calls.length>1||calls.size>1||calls.size===1&&!calls.has(0))) ||
            (partial.type!=null && partial.type!=='function'))throw makeAiServiceError('invalid_response');
          const call = calls.get(index) || { callId: '', toolId: '', argumentsText: '' };
          if (partial.id!=null && (typeof partial.id!=='string'||call.callId&&partial.id&&call.callId!==partial.id))
            throw makeAiServiceError('invalid_response');
          if (partial.id) call.callId = partial.id;
          const fn = partial.function;
          if(fn?.name!=null&&typeof fn.name!=='string'||fn?.arguments!=null&&typeof fn.arguments!=='string')
            throw makeAiServiceError('invalid_response');
          // Compatible relays sometimes repeat id/name in each fragment.
          if (fn?.name&&fn.name!==call.toolId) call.toolId += fn.name;
          if (typeof fn?.arguments === 'string') call.argumentsText += fn.arguments;
          if(call.toolId.length>200||call.argumentsText.length>4096)throw makeAiServiceError('invalid_response');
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

    if (Array.isArray(value?.choices)) throw makeAiServiceError('provider_format_mismatch');
    if (finalResponse) return;
    // Some compatible streams start at in_progress or the first item. Bind
    // their supplied IDs, but only .created may unlock public summaries or a GET.
    if (!eventName.startsWith('response.reasoning_')) {
      bind(value?.response_id);
      bind(value?.response?.id);
    }
    if (eventName === 'response.created' && typeof value.response?.id === 'string') {
      created = true;
      onResponseCreated?.(value.response.id);
    }
    if (created && value.type===eventName && (!value.response_id || value.response_id===responseId)) {
      if (eventName==='response.output_item.added' && value.item?.type==='reasoning' && typeof value.item.id==='string' &&
          value.item.id.length>0 && value.item.id.length<=128 && Number.isSafeInteger(value.output_index) && value.output_index>=0 && items.size<32) {
        items.set(value.item.id,value.output_index);
      } else if (typeof value.item_id==='string' && items.has(value.item_id) && items.get(value.item_id)===value.output_index &&
                 Number.isSafeInteger(value.summary_index) && value.summary_index>=0 && value.summary_index<32) {
        const k=partKey(value);
        if (eventName==='response.reasoning_summary_part.added' && value.part?.type==='summary_text') parts.add(k);
        if (eventName==='response.reasoning_summary_part.done') parts.delete(k);
        if (eventName==='response.reasoning_summary_text.delta' && parts.has(k) && typeof value.delta==='string' && emitted<1600) {
          const plain=value.delta.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'');
          const delta=((lastPart && lastPart!==k?'\n':'')+plain).slice(0,1600-emitted);
          if(delta){emitted+=delta.length;lastPart=k;notifyStream(onStreamEvent,{type:'public_summary_delta',delta});}
        }
      }
      if(eventName==='response.output_item.done'&&typeof value.item?.id==='string')items.delete(value.item.id);
    }
    if (eventName === 'response.output_text.delta' && typeof value.delta === 'string') {
      content += value.delta;
      notifyStream(onStreamEvent, { type: 'text_delta', delta: value.delta });
    } else if (eventName === 'response.refusal.delta' || eventName === 'response.refusal.done') {
      refused = true;
    } else if (eventName === 'response.output_item.added' || eventName === 'response.output_item.done') {
      const item = value.item;
      if (item?.type === 'function_call') {
        const {first,index}=responseCalls.note(eventName,value);
        if(first||eventName==='response.output_item.added')notifyStream(onStreamEvent,{
          type:'tool_call_delta',index,...(typeof item.name==='string'?{toolId:item.name}:{}),
        });
      }
    } else if(eventName==='response.function_call_arguments.delta'||eventName==='response.function_call_arguments.done'){
      const {first,index}=responseCalls.note(eventName,value);
      if(first||eventName.endsWith('.delta'))notifyStream(onStreamEvent,{
        type:'tool_call_delta',index,...(typeof value.delta==='string'?{argumentsDelta:value.delta}:{}),
      });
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
    terminal:()=>ended || !!finalResponse,
    finish() {
      if (refused) return { status: 'refused' };
      if (apiFormat === 'responses') {
        if (!finalResponse) throw makeAiServiceError('incomplete_response');
        const result = extractStructuredOutput(finalResponse, apiFormat, allowDjText && !responseCalls.size);
        if (responseCalls.size && result.status === 'completed') throw makeAiServiceError('invalid_response');
        if(result.status==='tool_calls'){
          const output=(finalResponse as {output:unknown}).output;
          responseCalls.verify(output);
          onFinalOutput?.(output);
        }
        return result;
      }
      if (!finishReason) throw makeAiServiceError('incomplete_response');
      if (finishReason === 'content_filter') return { status: 'refused' };
      if (finishReason === 'length') return { status: 'incomplete', safeReason: 'output_limit' };
      if (finishReason === 'tool_calls') {
        const streamedCalls = [...calls.entries()].sort(([a],[b])=>a-b).map(([index,call],i)=>{
          if(i!==index)throw makeAiServiceError('invalid_response');
          return call;
        });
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
      return decodeAnswer(content, allowDjText);
    },
  };
}

function parseSseText(
  text: string,
  parser: ReturnType<typeof createSseParser>,
): NormalizedGenerationResponse {
  if (utf8ByteLength(text) > MAX_RESPONSE_BYTES) throw makeAiServiceError('invalid_response');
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
  allowDjText: boolean,
  onStreamEvent?: (event: AiStreamEvent) => void,
  onResponseCreated?: (id:string) => void,
  expectedSnapshotId?: string,
  onFinalOutput?:(output:unknown)=>void,
): Promise<NormalizedGenerationResponse> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  // Some native runtimes expose a reader but no streaming UTF-8 decoder.
  // Probe before locking the body so response.text() remains usable.
  let decoder:TextDecoder|undefined;
  if(response.body?.getReader && typeof TextDecoder==='function'){
    try {
      const probe=new TextDecoder();
      if(probe.decode(new Uint8Array([0xc3]),{stream:true})==='' &&
         probe.decode(new Uint8Array([0xa9]))==='é')decoder=new TextDecoder();
    } catch { /* buffered decoding below */ }
  }
  const reader = decoder ? response.body?.getReader?.() : undefined;
  const parser = createSseParser(apiFormat, allowDjText, onStreamEvent, onResponseCreated, onFinalOutput);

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
    const result = extractStructuredOutput(parsed, apiFormat, allowDjText);
    if(result.status==='tool_calls'&&apiFormat==='responses')onFinalOutput?.((parsed as {output:unknown}).output);
    if (expectedSnapshotId && result.status!=='completed') throw makeAiServiceError('incomplete_response');
    return result;
  };

  // A broken socket after HTTP success is an interrupted answer, not a bad
  // endpoint. Do not catch protocol validation errors or convert an explicit Stop.
  const interruptedRead = (error:unknown):never => {
    if (error instanceof AiServiceError || (error as {name?:unknown})?.name==='AbortError') throw error;
    throw makeAiServiceError('incomplete_response');
  };
  if (!reader || !decoder) {
    const text = await response.text().catch(interruptedRead);
    if (isSse(text) || (contentType.includes('text/event-stream') && text.trimStart().startsWith('data:'))) {
      if (expectedSnapshotId) throw makeAiServiceError('invalid_response');
      return parseSseText(text, parser);
    }
    return asJson(text);
  }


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
      let next;
      try { next = await reader.read(); }
      catch (error) {
        if (error instanceof AiServiceError || (error as {name?:unknown})?.name==='AbortError') throw error;
        // A reset after a full SSE terminal must not discard a verified answer.
        // Never execute a call from a broken stream or promote a trailing fragment.
        if ((mode as string)==='sse' && !buffer.trim() && !expectedSnapshotId) {
          const final=parser.finish();
          if (final.status==='completed' || final.status==='refused') return final;
        }
        return interruptedRead(error);
      }
      if (next.done) break;
      received += next.value.byteLength;
      if (received > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw makeAiServiceError('invalid_response');
      }
      consume(decoder.decode(next.value, { stream: true }));
      // A complete SSE envelope is a protocol boundary. An otherwise healthy
      // relay may leave HTTP open for usage/keepalive events. Never promote
      // finish_reason alone on a broken tool stream, or args.done alone.
      if(!expectedSnapshotId && parser.terminal() && buffer.split(/\r\n|\r|\n/).every(s=>!s.trim() || s.startsWith(':'))){
        const final=parser.finish();
        void reader.cancel().catch(()=>{});
        return final;
      }
    }
    consume(decoder.decode());
    const finalMode: string = mode;
    if (finalMode !== 'sse') return asJson(json);
    if (expectedSnapshotId) throw makeAiServiceError('invalid_response');
    if (buffer.trim()) parser.push(buffer);
    return parser.finish();
  } catch (error) {
    try { void reader.cancel().catch(()=>{}); } catch { /* best-effort stream cleanup */ }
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
function toChatMessage(message: ProviderMessage, relay: boolean): Record<string, unknown> {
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
      // Some gateways require name; the official tool message only has
      // role, content and tool_call_id. The name is already on the call.
      ...(relay && message.name ? { name: message.name } : {}),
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

// Some relays reject constraint keywords. Never strip field names, enum values or
// descriptions. The original registered schema still validates every call locally.
function compactToolSchema(schema: Record<string,unknown>): Record<string,unknown> {
  const out:Record<string,unknown> = {};
  const visit = (v:unknown):unknown => v && typeof v==='object' && !Array.isArray(v)
    ? compactToolSchema(v as Record<string,unknown>) : v;
  for (const [key,value] of Object.entries(schema)) {
    if (['minLength','maxLength','minimum','maximum','minItems','maxItems','pattern','uniqueItems'].includes(key)) continue;
    if (key === 'properties' && value && typeof value==='object') {
      out[key] = Object.fromEntries(Object.entries(value).map(([name,child])=>[name,visit(child)]));
    } else if (key==='items') out[key]=visit(value);
    else if (['anyOf','oneOf','allOf'].includes(key) && Array.isArray(value)) out[key]=value.map(visit);
    else out[key]=value;
  }
  return out;
}

/** OpenAI Chat Completions-compatible adapter. It forwards only the platform-normalized payload. */
export function createCustomOpenAiCompatibleAdapter(
  configStore: CustomProviderConfigStore,
  secretStore: CustomProviderSecretStore,
  fetchImpl: typeof fetch = fetch
): AiProviderAdapter {
  const references=new ResponseReferences();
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
      assertToolPairs(request.messages);
      const config = await configStore.load();
      if (!config || !config.modelId || !config.models.some((model) => model.id === (options.modelId || config.modelId))) {
        throw makeAiServiceError('unsupported', options.requestId);
      }
      const modelId = options.modelId || config.modelId;
      const generation=normalizeGenerationProfiles(config.generation,config.baseUrl);
      if (config.generation!==undefined && !generation) throw makeAiServiceError('unsupported',options.requestId);
      const tuning=generationFor({baseUrl:config.baseUrl,apiFormat:config.apiFormat,modelId,generation});
      const apiKey = await secretStore.getApiKey();
      const customHeaders = applicableHeaders(config, await secretStore.getCustomHeaders?.() || []);
      const deadline = deadlineSignal(options.signal, options.deadlineAt);
      try {
        const schemaName = request.schemaId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
        const schemaFormat = config.apiFormat === 'responses'
          ? { type: 'json_schema', name: schemaName, strict: true, schema: request.responseSchema }
          : { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema: request.responseSchema } };
        const maxTokens=effectiveOutputTokens(request.maxOutputBytes,request.maxOutputTokens,tuning?.outputTokens);
        // Custom mode is explicit even when all controls are empty. Never add the
        // app's fallback temperature alongside Top P or a reasoning-only request.
        const temperature = tuning ? tuning.temperature : config.compatibilityMode ? undefined : request.temperature ?? 0.2;
        const sampling = {
          ...(temperature!==undefined ? {temperature} : {}),
          ...(tuning?.topP!==undefined ? {top_p:tuning.topP} : {}),
        };
        // Keep the local schema and authority intact. Only change the provider envelope.
        const compact = config.compactTools === true || options.compactToolWire === true;
        const official = config.baseUrl === 'https://api.openai.com/v1';
        const refs=config.apiFormat==='responses'&&official&&options.beforeTransfer
          ? references.get(options.signal,options.requestId,modelId,request):undefined;
        const providerTools = request.toolChoice!=='none' && request.tools?.length ? request.tools.map(tool => {
          const fn = { name: tool.id, description: tool.description,
            parameters: compact ? compactToolSchema(tool.inputSchema) : strictToolParameters(tool.id,tool.inputSchema),
            // Responses normalizes omitted strict to true. Explicitly opt out
            // on that API only; don't send optional flags to compact relays.
            ...(!compact ? {strict:true} : official && config.apiFormat==='responses' ? {strict:false} : {}) };
          return config.apiFormat === 'responses' ? {type:'function', ...fn} : {type:'function', function:fn};
        }) : undefined;
        const toolFields = providerTools ? { tools:providerTools,
          ...(options.compactToolWire && request.toolChoice==='auto' ? {} : {tool_choice:request.toolChoice ?? 'auto'}),
          ...(compact ? {} : {parallel_tool_calls:false}) } : {};
        // Only DJ chat has a validated plain-text fallback. Keep other output contracts.
        const includeFormat = request.toolChoice !== 'required' &&
          !(compact && request.schemaId==='ai-dj-agent-output' && request.schemaVersion===1);
        const streaming = (config.streamingEnabled ?? !config.compatibilityMode) && typeof options.onStreamEvent === 'function';
        const promptOnly = options.compactToolWire && request.toolChoice==='none' && request.schemaId==='ai-dj-agent-output';
        const summaries = streaming && !promptOnly && config.apiFormat==='responses' && config.requestPublicSummary===true && request.schemaId==='ai-dj-agent-output';
        const body = config.apiFormat === 'responses'
          ? {
              model: modelId,
              input: request.messages.flatMap(message=>[...(refs?.prefix.get(message)??[]),...toResponsesInput(message)]),
              ...(summaries || tuning?.effort ? {reasoning:{
                ...(summaries ? {summary:'auto'} : {}), ...(tuning?.effort ? {effort:tuning.effort} : {}),
              }} : {}),
              ...sampling,
              max_output_tokens: maxTokens,
              ...(streaming ? { stream: true } : {}),
              ...(includeFormat || tuning?.verbosity ? {text:{
                ...(includeFormat?{format:schemaFormat}:{}), ...(tuning?.verbosity?{verbosity:tuning.verbosity}:{}),
              }} : {}),
              ...toolFields,
            }
          : {
              model: modelId,
              messages: request.messages.map(message => toChatMessage(message,!official)),
              ...sampling,
              ...(tuning?.effort?{reasoning_effort:tuning.effort}:{}),
              ...(tuning?.verbosity?{verbosity:tuning.verbosity}:{}),
              ...(tuning?.frequencyPenalty!==undefined?{frequency_penalty:tuning.frequencyPenalty}:{}),
              ...(tuning?.presencePenalty!==undefined?{presence_penalty:tuning.presencePenalty}:{}),
              ...(tuning?.seed!==undefined?{seed:tuning.seed}:{}),
              ...(tuning?.completionTokens?{max_completion_tokens:maxTokens}:{max_tokens:maxTokens}),
              ...(streaming ? { stream: true } : {}),
              ...(includeFormat ? { response_format: schemaFormat } : {}),
              ...toolFields,
            };
        const headers = authHeaders(apiKey, customHeaders);
        if (streaming) headers.Accept = 'text/event-stream, application/json';
        const encodedBody = JSON.stringify(body);
        const route = {
          ...(tuning?{generation:{baseUrl:config.baseUrl,profiles:[{apiFormat:config.apiFormat,modelId,options:tuning}]}}:{}),
          streamingEnabled:config.streamingEnabled,compactTools:config.compactTools,compatibilityMode:config.compatibilityMode,requestPublicSummary:config.requestPublicSummary,baseUrl:config.baseUrl,modelId,apiFormat:config.apiFormat,allowInsecureHttp:config.allowInsecureHttp,customHeaderNames:config.customHeaderNames};
        if(options.beforeTransfer)await options.beforeTransfer(route);
        if(deadline.signal.aborted)throw makeAiServiceError('cancelled',options.requestId);
        const allowDjText = request.schemaId === 'ai-dj-agent-output' && request.schemaVersion === 1 && request.toolChoice !== 'required';
        // Expose only whether this specific request could yield a public DJ prefix.
        // Merely granting a tool does not imply that any private content was sent.
        // Legacy direct adapters can omit transfer categories. Allow the normal
        // response but never make such a round resumable from the visible text.
        const scopes = request.dataCategories;
        const publicDjRound = allowDjText && Array.isArray(scopes) && scopes.includes('prompt') &&
          scopes.every(c => c === 'prompt' || c === 'catalogue_result');
        notifyStream(options.onStreamEvent,{type:'transport_handoff',...(publicDjRound?{publicDjRound:true as const}:{})});
        const response = await fetchImpl(generationUrl(config), {
          redirect: 'error',
          method: 'POST',
          headers,
          body: encodedBody,
          signal: deadline.signal,
        }).catch((failure:unknown)=>{
          if(failure instanceof AiServiceError || (failure as {name?:string})?.name==='AbortError')throw failure;
          throw makeAiServiceError('transport_error',options.requestId);
        });
        if (!response.ok) {
          const rejected=await rejectedParameter(response);
          if ((response.status===400 || response.status===422) && rejected?.unsupported && allowDjText &&
              request.toolChoice==='auto' && providerTools?.length) {
            const alternative=rejectedToolContract(rejected.field,config.apiFormat,providerTools.length,compact);
            if (alternative) throw new ToolEnvelopeRejected(alternative,options.requestId,response.status);
          }
          throw makeAiServiceError(
            safeErrorCode(response.status), options.requestId,
            response.status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined,
            response.status, rejected?.field==='tools' || rejected?.field==='tools.format' ? undefined : rejected?.field
          );
        }
        let responseId: string | undefined;
        try {
          let output:unknown;
          const raw=await readStreamingResponse(response, config.apiFormat, allowDjText, event=>{
            if(!options.signal?.aborted && (event.type!=='public_summary_delta'||summaries))notifyStream(options.onStreamEvent,event);
          },id=>{responseId=id;},undefined,refs?items=>{output=items;}:undefined);
          if ((request.toolChoice==='none' && raw.status==='tool_calls') ||
              (request.toolChoice==='required' && raw.status==='completed')) throw makeAiServiceError('invalid_response');
          if (promptOnly && raw.status==='completed') {
            const answer=raw.output as Record<string,unknown>|null;
            if (!answer || typeof answer.reply!=='string' || !isDjPlainText(answer.reply) ||
                Object.keys(answer).some(k=>!['reply','searched','toolCallCount'].includes(k)) ||
                (answer.searched!==undefined && answer.searched!==false) ||
                (answer.toolCallCount!==undefined && answer.toolCallCount!==0))
              throw makeAiServiceError('invalid_response');
          }
          const result=localToolArguments(raw,request);
          refs?.capture(output,result);
          return result;
        } catch (error) {
          const recheck = options.beforeTransfer;
          // Retrieve a final snapshot only from the documented OpenAI Responses endpoint.
          // Never opt into new retention, resend the POST, or execute calls from a recovered snapshot.
          if (!recheck || promptOnly || request.toolChoice==='required' || !official || config.apiFormat!=='responses' ||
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
            const result = await readStreamingResponse(snapshot,'responses',false,undefined,undefined,responseId);
            await verify();
            return result;
          } catch (failure) {
            if ((failure as {code?:string})?.code==='cancelled' || deadline.signal.aborted) throw failure;
            throw error;
          }
        }
      } catch (error: any) {
        if (options.signal?.aborted) throw makeAiServiceError('cancelled', options.requestId);
        // The adapter timer can fire just before the orchestrator's timer rounds up.
        // A browser AbortError carries DOM code 20, not an AI error code.
        if (deadline.signal.aborted || error?.name === 'AbortError' || monotonicNow() >= options.deadlineAt) {
          throw makeAiServiceError('timeout', options.requestId);
        }
        if (error instanceof ToolEnvelopeRejected) throw error;
        if (error instanceof AiServiceError || error?.code === 'cancelled') {
          throw makeAiServiceError(error.code, options.requestId, error.retryAfterMs, error.providerStatus, error.validationPath);
        }
        throw makeAiServiceError('internal', options.requestId);
      } finally {
        deadline.cleanup();
      }
    },
  });
}
