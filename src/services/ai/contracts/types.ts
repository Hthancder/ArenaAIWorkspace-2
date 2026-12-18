/** Shared AI-platform contracts. Keep this module provider- and feature-neutral. */

export type AiFeatureId = string;
export type AiToolId = string;
export type AiProviderId = string;
export type AiRequestId = string;
export type AiJsonPrimitive = string | number | boolean | null;
export type AiJsonValue = AiJsonPrimitive | AiJsonValue[] | { [key: string]: AiJsonValue };

export interface ValidationIssue {
  path: string;
  code: 'type' | 'required' | 'unknown_key' | 'too_small' | 'too_large' | 'invalid_value';
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ValidationIssue[] };

/** A schema must validate at runtime; TypeScript types do not validate provider or disk data. */
export interface RuntimeSchema<T> {
  readonly id: string;
  readonly version: number;
  /** Required for generation schemas; provider-facing JSON Schema is registered, not model-created. */
  readonly jsonSchema?: Readonly<Record<string, unknown>>;
  parse(input: unknown): ValidationResult<T>;
}

export type AiErrorCode =
  | 'disabled'
  | 'consent_required'
  | 'unsupported'
  | 'offline'
  | 'timeout'
  | 'rate_limited'
  | 'unauthorized'
  | 'transport_error'
  | 'provider_error'
  | 'provider_request_rejected'
  | 'provider_format_mismatch'
  | 'invalid_response'
  | 'invalid_output'
  | 'incomplete_response'
  | 'provider_refused'
  | 'context_too_small'
  | 'policy_rejected'
  | 'tool_error'
  | 'storage_error'
  | 'cancelled'
  | 'internal';

export interface AiErrorInfo {
  code: AiErrorCode;
  retryable: boolean;
  retryAfterMs?: number;
  /** Sanitized HTTP status from the configured provider; never includes its response body. */
  providerStatus?: number;
  /** Allowlisted schema field or rejected generation parameter. Never provider text. */
  validationPath?: string;
  requestId?: AiRequestId;
}

export type AiDataCategory =
  | 'prompt'
  | 'local_preference'
  | 'listener_profile'
  | 'requested_memory'
  | 'playback_status'
  | 'memory'
  | 'web_query' | 'web_page' | 'web_result'
  | 'catalogue_query'
  | 'playback_context'
  | 'catalogue_result'
  | 'library'
  | 'listening_history'
  | 'music_details'
  // One-shot journal attachment only; never added to the persistent Settings or tool allowlists.
  | 'journal_entry'
  | 'diagnostics';

export interface AiDataDestination {
  /** Stable declared destination ID; never a model-provided URL. */
  id: string;
  kind: 'inference_provider' | 'catalogue' | 'web_research' | 'holysic_service';
  /** Localization key or stable display label owned by the app. */
  label: string;
  categories: readonly AiDataCategory[];
}

export interface AiDataManifest {
  /** Data categories collected locally for this feature. */
  localCategories: readonly AiDataCategory[];
  /** Every network recipient this feature may contact, not just the LLM. */
  destinations: readonly AiDataDestination[];
}

export interface AiConsentReceipt {
  policyVersion: string;
  providerId: AiProviderId;
  featureId: AiFeatureId;
  categories: readonly AiDataCategory[];
  grantedAt: number;
}

export interface AiRequestBudget {
  /** Hard wall-clock budget for the full feature run. */
  deadlineMs: number;
  maxProviderCalls: number;
  maxToolCalls: number;
  maxCallsPerTool: number;
  maxToolConcurrency: number;
  maxInputBytes: number;
  maxOutputBytes: number;
  /** Ceiling for a single tool result. */
  maxToolResultBytes: number;
  /**
   * Ceiling for all tool results in one run, added together.
   *
   * Separate from `maxToolResultBytes` because an agent has more than one call: reusing the
   * per-result ceiling as a whole-run budget meant a single maximum-size search result exhausted the
   * run's allowance, and every later tool call failed with `tool_error`. Optional for features that
   * make at most one tool call; defaults to 8× the per-result ceiling when absent.
   */
  maxToolResultTotalBytes?: number;
}

export type AiPermission = 'read_local' | 'network_read' | 'propose_write' | 'confirmed_write';

export interface AiDataTransferDeclaration {
  readonly destinationId: string;
  readonly categories: readonly AiDataCategory[];
}

export interface AiToolDataAccess {
  readonly localCategories: readonly AiDataCategory[];
  readonly transfers: readonly AiDataTransferDeclaration[];
}

export interface AiToolDefinition<Args = unknown, Result = unknown> {
  readonly id: AiToolId;
  readonly version: number;
  readonly description: string;
  readonly permission: AiPermission;
  readonly argsSchema: RuntimeSchema<Args>;
  readonly resultSchema: RuntimeSchema<Result>;
  readonly dataAccess: AiToolDataAccess;
  readonly timeoutMs: number;
  readonly maxCallsPerRequest: number;
  execute(args: Args, context: AiToolExecutionContext): Promise<Result>;
}

export interface AiToolProgressEvent {
  readonly title: string;
  readonly detail?: string;
  readonly data?: unknown;
}

export interface AiToolExecutionContext {
  readonly requestId: AiRequestId;
  readonly featureId: AiFeatureId;
  readonly signal: AbortSignal;
  readonly deadlineAt: number;
  /** Safe progress reporting for the UI; payloads are bounded and revalidated by the runtime. */
  readonly reportProgress?: (event: AiToolProgressEvent) => void;
  /** Exists only for user-confirmed writes; never supplied by a model. */
  readonly confirmation?: AiConfirmationGrant;
}

export interface AiConfirmationGrant {
  readonly grantId: string;
  readonly requestId: AiRequestId;
  readonly actionId: string;
  readonly toolId: AiToolId;
}

/** Trusted app-owned issuer/verifier; grants bind the exact normalized args and are one-use. */
export interface AiConfirmationAuthority {
  consume(
    grant: AiConfirmationGrant,
    action: {
      requestId: AiRequestId;
      featureId: AiFeatureId;
      toolId: AiToolId;
      args: AiJsonValue;
    }
  ): Promise<boolean>;
}

export interface AiFeatureContextPolicy {
  readonly allowedLocalCategories: readonly AiDataCategory[];
  readonly allowedMemoryNamespaces: readonly string[];
  readonly remoteCategories: readonly AiDataCategory[];
}

export interface AiFeatureRuntime {
  readonly requestId: AiRequestId;
  readonly featureId: AiFeatureId;
  readonly signal: AbortSignal;
  readonly deadlineAt: number;
  /** Estimated serialized declaration size for eligible tools, without exposing tools or invoking them. */
  declaredToolChars?(toolIds: readonly AiToolId[]): number;
  /** Presence in the app's live registry is not authorization. */
  hasTool?(id:AiToolId):boolean;
  /** Safe field diagnostics only; never authorizes an execution. */
  toolIssue?(toolId:AiToolId,args:unknown):import('./toolAdvice').ToolIssue|undefined;
  /** Read-only capacity after accepted requests, including any actual retries. */
  remainingGeneration?():{calls:number;inputBytes:number;outputBytes:number};
  /** Provider-neutral generation; implementation applies consent, schema and budget checks. */
  generate(request: AiGenerationRequest): Promise<NormalizedGenerationResponse>;
  /** Feature rejected a registered tool before dispatch, e.g. a request repeated without progress. */
  reportBlockedTool?(toolId:AiToolId):void;
  /** Dispatches only a tool allowed by the active feature and registered in the app. */
  executeTool(
    toolId: AiToolId,
    args: unknown,
    confirmation?: AiConfirmationGrant
  ): Promise<unknown>;
}

export interface AiFeatureDefinition<Input = unknown, Output = unknown> {
  readonly id: AiFeatureId;
  readonly version: number;
  readonly inputSchema: RuntimeSchema<Input>;
  readonly outputSchema: RuntimeSchema<Output>;
  /** Every model-visible structured response schema must be explicitly registered here. */
  readonly generationSchemas: readonly RuntimeSchema<unknown>[];
  readonly promptVersion?: string;
  readonly allowedToolIds: readonly AiToolId[];
  readonly allowedMemoryNamespaces: readonly string[];
  readonly contextPolicy: AiFeatureContextPolicy;
  readonly dataManifest: AiDataManifest;
  readonly budget: AiRequestBudget;
  run(input: Input, runtime: AiFeatureRuntime): Promise<Output>;
}

export interface AiProviderCapabilities {
  readonly structuredOutput: boolean;
  readonly proposedToolCalls: boolean;
  readonly abortSignal: boolean;
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
  readonly modalities: readonly ('text' | 'image' | 'audio')[];
}

export interface ProviderMessage {
  /** `assistant` carries the agent's own earlier turns back to the model (multi-turn tools). */
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool';
  content: string;
  /**
   * Which tool call this message answers. Required by OpenAI-compatible endpoints (and by the
   * Responses API) for `tool` messages: without it the provider either rejects the request or
   * cannot connect the result to the call. Kept on the message rather than inferred, because only
   * the feature knows which call it is replying to.
   */
  toolCallId?: string;
  /** Tool name for `tool` messages: providers echo it back and some require it. */
  name?: string;
  /**
   * Tool calls the assistant asked for, so the next request can replay them in order before their
   * results. Without this the conversation has tool results but no record of what was asked.
   */
  toolCalls?: readonly { readonly callId: string; readonly toolId: string; readonly arguments: string }[];
}

export interface ProviderToolDeclaration {
  id: AiToolId;
  description: string;
  /** Provider-facing JSON Schema. It is still validated locally after the response. */
  inputSchema: Record<string, unknown>;
}

export interface AiGenerationRequest {
  schemaId: string;
  schemaVersion: number;
  messages: readonly ProviderMessage[];
  /** App-registered tool IDs to expose for this one generation call. */
  tools?: readonly AiToolId[];
  /** `required` forces a tool proposal; `auto` lets the model choose; `none` hides tool execution. */
  toolChoice?: 'auto' | 'required' | 'none';
  /** Caller opt-in: an ordinary first question can be answered without any app access. */
  allowPromptOnlyReply?: true;
  /** Data categories in this exact outbound inference payload, verified against the manifest. */
  dataCategories: readonly AiDataCategory[];
  /** Optional provider generation temperature, bounded by the app runtime. */
  temperature?: number;
  /** Provider completion-token ceiling; separate from the runtime's byte accounting. */
  maxOutputTokens?: number;
  maxOutputBytes: number;
}

/** Provider-facing request. The runtime inserts the registered schema; features cannot substitute it. */
export interface NormalizedGenerationRequest extends Omit<AiGenerationRequest, 'tools'> {
  /** Reconstructed from app-owned tool registrations by the runtime. */
  tools?: readonly ProviderToolDeclaration[];
  responseSchema: Record<string, unknown>;
}

export interface NormalizedToolCall {
  /** Opaque provider call ID; not an app capability. */
  callId: string;
  toolId: AiToolId;
  args: unknown;
}

/** Ephemeral stream telemetry for an interactive UI; never persisted in diagnostics or memory. */
export type AiStreamEvent =
  | { readonly type: 'transport_handoff'; readonly publicDjRound?: true }
  /** Optional provider-authored public summary. Ephemeral display only; never use as tool evidence. */
  | { readonly type: 'public_summary_delta'; readonly delta: string }
  | { readonly type: 'tool_failed'; readonly toolId: AiToolId; readonly code: AiErrorCode }
  | { readonly type: 'text_delta'; readonly delta: string }
  | { readonly type: 'tool_call_delta'; readonly index: number; readonly toolId?: AiToolId; readonly argumentsDelta?: string }
  | { readonly type: 'tool_call'; readonly callId: string; readonly toolId: AiToolId; readonly arguments: unknown }
  | { readonly type: 'tool_started'; readonly toolId: AiToolId; readonly arguments: unknown }
  | { readonly type: 'tool_progress'; readonly toolId: AiToolId; readonly title: string; readonly detail?: string; readonly data?: unknown }
  | { readonly type: 'tool_completed'; readonly toolId: AiToolId; readonly result: unknown };

export type NormalizedGenerationResponse =
  | { status: 'completed'; output: unknown; providerRequestId?: string; promptOnlyReply?: true }
  | { status: 'tool_calls'; calls: readonly NormalizedToolCall[]; providerRequestId?: string }
  | { status: 'refused'; safeReason?: string; providerRequestId?: string }
  | { status: 'incomplete'; safeReason?: string; providerRequestId?: string };

/** Non-secret generation route pinned by the adapter. Not exported in logs or provider payloads. */
export interface AiTransferBinding {
  readonly streamingEnabled?:boolean;
  readonly compactTools?:boolean;
  readonly generation?:import('../providers/generationProfiles').GenerationProfiles;
  readonly compatibilityMode?:boolean;
  readonly requestPublicSummary?:boolean;
  readonly baseUrl:string;readonly modelId:string;readonly apiFormat:string;readonly allowInsecureHttp:boolean;readonly customHeaderNames:readonly string[]}
export interface AiProviderAdapter {
  readonly id: AiProviderId;
  capabilities(): Promise<AiProviderCapabilities>;
  generate(
    request: NormalizedGenerationRequest,
    options: {
      signal: AbortSignal;
      /** Absolute deadline in the runtime's monotonic clock domain (performance.now where available). */
      deadlineAt: number;
      requestId: AiRequestId;
      attempt: number;
      /** Recheck an app-owned disclosure lease after asynchronous credential/config reads, just before sending. */
      beforeTransfer?: (route:AiTransferBinding) => Promise<void>;
      /** Scoped to one run after an explicit, pre-generation contract rejection. */
      compactToolWire?: true;
      modelId?: string;
      onStreamEvent?: (event: AiStreamEvent) => void;
    }
  ): Promise<NormalizedGenerationResponse>;
  testConnection(): Promise<{ ok: boolean; checkedAt: number; errorCode?: AiErrorCode }>;
}

export interface AiRequestSnapshot {
  readonly requestId: AiRequestId;
  readonly featureId: AiFeatureId;
  readonly featureVersion: number;
  readonly providerId: AiProviderId;
  readonly consent: AiConsentReceipt;
  readonly startedAt: number;
  readonly deadlineAt: number;
}
