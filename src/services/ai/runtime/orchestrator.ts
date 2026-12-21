import {strictToolParameters} from '../contracts/strictTool';
import {toolIssue} from '../contracts/toolAdvice';
import type {AiTransferBinding} from '../contracts/types';
import {
  AiConfirmationAuthority,
  AiConfirmationGrant,
  AiDataCategory,
  AiFeatureDefinition,
  AiGenerationRequest,
  AiFeatureId,
  AiFeatureRuntime,
  AiProviderAdapter,
  AiProviderId,
  AiRequestId,
  AiStreamEvent,
  AiToolDefinition,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
  RuntimeSchema,
} from '../contracts/types';
import { AiServiceError, makeAiServiceError, toAiServiceError, ToolEnvelopeRejected } from './errors';
import { AiFeatureRegistry } from '../registry/featureRegistry';
import { isAiModelId, isPlainRecord, normalizeProviderCapabilities, utf8ByteLength, validateJsonValue } from '../contracts/validation';

export interface AiResolvedConfiguration {
  masterEnabled: boolean;
  featureEnabled: boolean;
  providerId?: AiProviderId;
  /** Runtime-selected model; never supplied by feature/model output. */
  modelId?: string;
}

/** Settings/consent adapter. Implementations must check live state at the time of the call. */
export interface AiRuntimePolicy {
  resolveConfiguration(featureId: AiFeatureId): Promise<AiResolvedConfiguration>;
  authorizeFeature(
    feature: AiFeatureDefinition<unknown, unknown>,
    providerId: AiProviderId,
    signal: AbortSignal
  ): Promise<void>;
  authorizeTransfer(input: {
    featureId: AiFeatureId;
    providerId?: AiProviderId;
    destinationId: string;
    categories: readonly AiDataCategory[];
    signal: AbortSignal;
  }): Promise<void>;
}

export interface AiProviderResolver {
  get(providerId: AiProviderId): AiProviderAdapter | undefined;
  supportsModel?(providerId: AiProviderId, modelId: string): boolean;
}

export interface AiToolResolver {
  get(toolId: string): AiToolDefinition | undefined;
}

export type AiRunStage =
  | 'preflight'
  | 'validating_input'
  | 'authorizing'
  | 'feature'
  | 'provider_call'
  | 'tool_dispatch'
  | 'validating_output'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AiRunEvent {
  readonly requestId: AiRequestId;
  readonly featureId: AiFeatureId;
  readonly stage: AiRunStage;
  /** Monotonic milliseconds for stage timing; not a wall-clock timestamp. */
  readonly at: number;
  readonly errorCode?: string;
}

export interface AiRunOptions<I> {
  featureId: AiFeatureId;
  input: I;
  signal?: AbortSignal;
  /** Cancels an older interactive request for this feature before starting the new one. */
  replaceExisting?: boolean;
  /** Closed, app-owned capabilities bound to this run, never a globally mutable host. */
  readonly toolRegistry?: AiToolResolver;
  /** Optional shorter interactive deadline; it can never exceed the registered feature budget. */
  deadlineMs?: number;
  /** Optional inactivity interval for interactive generations. Never moves the absolute safety budget. */
  idleTimeoutMs?: number;
  onEvent?: (event: AiRunEvent) => void;
  /** Ephemeral text/tool telemetry, delivered only to this interactive caller. */
  onStreamEvent?: (event: AiStreamEvent) => void;
  /** Host-owned lease, checked immediately before real transfers or local tool dispatch. */
  assertCurrent?: (route?:AiTransferBinding) => Promise<void>;
}

export interface AiRunResult<O> {
  readonly requestId: AiRequestId;
  readonly value: O;
}

export interface AiOrchestratorOptions {
  features: AiFeatureRegistry;
  providers: AiProviderResolver;
  tools: AiToolResolver;
  policy: AiRuntimePolicy;
  confirmations?: AiConfirmationAuthority;
  maxConcurrentRequests?: number;
  now?: () => number;
  createRequestId?: () => AiRequestId;
}

interface ActiveRun {
  requestId: AiRequestId;
  featureId: AiFeatureId;
  controller: AbortController;
  deadlineAt: number;
  timedOut: boolean;
  idle?: { windowMs: number; expiresAt: number; runningTools: number };
  onEvent?: (event: AiRunEvent) => void;
  onStreamEvent?: (event: AiStreamEvent) => void;
  /** Host-owned lease, checked immediately before real transfers or local tool dispatch. */
  assertCurrent?: (route?:AiTransferBinding) => Promise<void>;
  toolCalls: number;
  providerRetryUsed: boolean;
  providerInputBytes: number;
  providerOutputBytes: number;
  toolResultBytes: number;
  perToolCalls: Map<string, number>;
  activeToolCalls: number;
  toolWaiters: Array<() => void>;
  isCurrent: boolean;
}

function defaultNow(): number {
  const performanceNow = globalThis.performance?.now;
  return typeof performanceNow === 'function' ? performanceNow.call(globalThis.performance) : Date.now();
}

function defaultRequestId(): AiRequestId {
  // Correlation only, never an authentication token or secret.
  return `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function checkAbort(run: ActiveRun): void {
  if (!run.controller.signal.aborted) return;
  throw run.timedOut
    ? makeAiServiceError('timeout', run.requestId)
    : makeAiServiceError('cancelled', run.requestId);
}

async function raceAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  error: () => Error
): Promise<T> {
  // The host may have synchronously revoked the grant while constructing this
  // promise. Subscribe to its late rejection before checking the aborted signal
  // below; otherwise a cancelled catalogue request can escape as an unhandled error.
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (reason) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(reason);
      }
    );
    if (signal.aborted) onAbort();
  });
}

async function abortableDelay(
  milliseconds: number,
  signal: AbortSignal,
  abortError: () => Error
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await raceAbort(
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, milliseconds);
      }),
      signal,
      abortError
    );
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function serializedByteLength(value: unknown): number {
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    throw makeAiServiceError('policy_rejected');
  }
  if (typeof json !== 'string') throw makeAiServiceError('policy_rejected');
  return utf8ByteLength(json);
}

function assertValidRequest(
  request: AiGenerationRequest,
  feature: AiFeatureDefinition<unknown, unknown>
): void {
  if (!request || typeof request !== 'object') throw makeAiServiceError('policy_rejected');
  if (
    typeof request.schemaId !== 'string' ||
    request.schemaId.length === 0 ||
    request.schemaId.length > 120 ||
    !Number.isSafeInteger(request.schemaVersion) ||
    request.schemaVersion < 1
  ) {
    throw makeAiServiceError('policy_rejected');
  }
  if (!Array.isArray(request.messages) || request.messages.length === 0 || request.messages.length > 64) {
    throw makeAiServiceError('policy_rejected');
  }
  const OPAQUE_ID = /^[A-Za-z0-9_.:-]{1,200}$/;
  for (const message of request.messages) {
    if (
      !message ||
      !['system', 'developer', 'user', 'assistant', 'tool'].includes(message.role) ||
      typeof message.content !== 'string'
    ) {
      throw makeAiServiceError('policy_rejected');
    }
    // Tool correlation: a `tool` message must say which call it answers, or the provider cannot
    // attach it and the model loses the thread of its own conversation.
    if (message.toolCallId !== undefined && (typeof message.toolCallId !== 'string' || !OPAQUE_ID.test(message.toolCallId))) {
      throw makeAiServiceError('policy_rejected');
    }
    if (message.name !== undefined && (typeof message.name !== 'string' || !OPAQUE_ID.test(message.name))) {
      throw makeAiServiceError('policy_rejected');
    }
    if (message.role === 'tool' && message.toolCallId === undefined) {
      throw makeAiServiceError('policy_rejected');
    }
    if (message.toolCalls !== undefined) {
      if (!Array.isArray(message.toolCalls) || message.toolCalls.length > 32) throw makeAiServiceError('policy_rejected');
      for (const call of message.toolCalls) {
        if (!call || typeof call.callId !== 'string' || !OPAQUE_ID.test(call.callId) ||
            typeof call.toolId !== 'string' || !OPAQUE_ID.test(call.toolId) ||
            typeof call.arguments !== 'string' || call.arguments.length > 8_000) {
          throw makeAiServiceError('policy_rejected');
        }
        // The model may only claim to have called a tool this feature is allowed to use.
        if (!feature.allowedToolIds.includes(call.toolId)) throw makeAiServiceError('policy_rejected');
      }
    }
  }
  if (!Array.isArray(request.dataCategories)) throw makeAiServiceError('policy_rejected');
  const categories = new Set(request.dataCategories);
  if (categories.size !== request.dataCategories.length) throw makeAiServiceError('policy_rejected');
  if (!categories.size && request.messages.some((message) => message.role === 'user')) {
    throw makeAiServiceError('policy_rejected');
  }
  for (const category of categories) {
    if (!feature.contextPolicy.remoteCategories.includes(category)) {
      throw makeAiServiceError('policy_rejected');
    }
  }
  const tools = request.tools ?? [];
  if (!Array.isArray(tools) || tools.length > 32) throw makeAiServiceError('policy_rejected');
  if (request.toolChoice !== undefined && !['auto', 'required', 'none'].includes(request.toolChoice)) throw makeAiServiceError('policy_rejected');
  if (request.toolChoice === 'required' && tools.length === 0) throw makeAiServiceError('policy_rejected');
  const seenTools = new Set<string>();
  for (const toolId of tools) {
    if (typeof toolId !== 'string' || !feature.allowedToolIds.includes(toolId)) {
      throw makeAiServiceError('policy_rejected');
    }
    if (seenTools.has(toolId)) throw makeAiServiceError('policy_rejected');
    seenTools.add(toolId);
  }
  if (request.maxOutputTokens !== undefined && (!Number.isSafeInteger(request.maxOutputTokens) || request.maxOutputTokens < 1)) throw makeAiServiceError('policy_rejected');
  if (!Number.isSafeInteger(request.maxOutputBytes) || request.maxOutputBytes < 1) {
    throw makeAiServiceError('policy_rejected');
  }
}

function parseSchemaValue<T>(
  schema: RuntimeSchema<T>,
  input: unknown,
  code: 'policy_rejected' | 'invalid_response' | 'invalid_output' | 'tool_error',
  requestId: AiRequestId
): T {
  let validationPath: string | undefined;
  try {
    const result = schema.parse(input);
    if (result.ok) return result.value;
    validationPath = result.issues[0]?.path;
  } catch {
    // Runtime schema failures are normalized; raw values/errors never reach logs or the UI.
  }
  throw makeAiServiceError(code, requestId, undefined, undefined, validationPath);
}

class AiRunScope {
  private providerCalls = 0;
  private compactToolWire = false;
  private pinnedRoute?: string;
  private providerCapabilities?: ReturnType<AiProviderAdapter['capabilities']>;
  constructor(
    private readonly run: ActiveRun,
    private readonly feature: AiFeatureDefinition<unknown, unknown>,
    private readonly providerId: AiProviderId,
    private readonly modelId: string | undefined,
    private readonly provider: AiProviderAdapter,
    private readonly tools: AiToolResolver,
    private readonly confirmations: AiConfirmationAuthority | undefined,
    private readonly policy: AiRuntimePolicy,
    private readonly now: () => number,
    private readonly emit: (stage: AiRunStage, errorCode?: string) => void
  ) {}

  runtime(): AiFeatureRuntime {
    return {
      requestId: this.run.requestId,
      featureId: this.feature.id,
      signal: this.run.controller.signal,
      deadlineAt: this.run.deadlineAt,
      remainingGeneration:()=>({
        calls:this.feature.budget.maxProviderCalls-this.providerCalls,
        inputBytes:this.feature.budget.maxInputBytes-this.run.providerInputBytes,
        outputBytes:this.feature.budget.maxOutputBytes-this.run.providerOutputBytes,
      }),
      hasTool:id=>this.feature.allowedToolIds.includes(id)&&!!this.tools.get(id),
      toolIssue:(toolId,args)=>this.feature.allowedToolIds.includes(toolId)
        ? toolIssue(this.tools.get(toolId)?.argsSchema.jsonSchema,args) : undefined,
      declaredToolChars: ids => {
        // Descriptors only, from this turn's sealed registry. Charge actual definitions, not a fixed
        // token count per tool: nested argument schemas + descriptions vary widely. The extra 80
        // characters per entry cover the larger of our two provider adapters’ function wrappers.
        let chars = 0;
        for (const id of ids) {
          const tool = this.tools.get(id);
          if (!tool || !this.feature.allowedToolIds.includes(id)) throw makeAiServiceError('policy_rejected', this.run.requestId);
          chars += JSON.stringify({ name: id, description: tool.description, parameters: strictToolParameters(id,tool.argsSchema.jsonSchema??{}) }).length + 80;
        }
        return chars;
      },
      generate: (request) => this.generate(request),
      reportBlockedTool:(toolId)=>{
        if(this.feature.allowedToolIds.includes(toolId)&&this.tools.get(toolId))
          this.stream({type:'tool_failed',toolId,code:'policy_rejected'});
      },
      executeTool: async (toolId, args, confirmation) => {
        try { return await this.executeTool(toolId, args, confirmation); }
        catch (error) {
          // Only identify registered operations. No raw errors or model-generated labels in UI telemetry.
          if (this.feature.allowedToolIds.includes(toolId) && this.tools.get(toolId)) {
            this.stream({type:'tool_failed',toolId,code:toAiServiceError(error,this.run.requestId).code});
          }
          throw error;
        }
      },
    };
  }

  private progress(): void {
    const idle = this.run.idle;
    if (idle) idle.expiresAt = this.now() + idle.windowMs;
  }

  private stream(event: AiStreamEvent): void {
    if (!this.run.isCurrent || this.run.controller.signal.aborted) return;
    // A keepalive, whitespace or a repeated status label cannot keep a stalled provider alive.
    if ((event.type === 'text_delta' || event.type === 'public_summary_delta') && event.delta.trim() ||
        event.type === 'tool_call_delta' && (event.toolId?.trim() || event.argumentsDelta?.trim())) {
      this.progress();
    }
    try { this.run.onStreamEvent?.(event); } catch { /* UI observers never affect execution. */ }
  }

  private remainingMs(): number {
    return Math.max(0, this.run.deadlineAt - this.now());
  }

  private assertLive(): void {
    checkAbort(this.run);
    if (this.remainingMs() <= 0) {
      this.run.timedOut = true;
      this.run.controller.abort();
      checkAbort(this.run);
    }
  }

  private async checkHostLease(route?:AiTransferBinding): Promise<void> {
    this.assertLive();
    if (!this.run.assertCurrent) return;
    try {
      await raceAbort(Promise.resolve().then(()=>this.run.assertCurrent!(route)), this.run.controller.signal,
        () => makeAiServiceError('cancelled', this.run.requestId));
    } catch {
      this.assertLive(); // Preserve a real timeout rather than disguising it as a stale session.
      this.run.controller.abort();
      throw makeAiServiceError('cancelled', this.run.requestId);
    }
    this.assertLive();
  }

  private async providerCaps() {
    if (!this.providerCapabilities) {
      this.providerCapabilities = this.provider.capabilities();
    }
    const rawCaps = await raceAbort(
      this.providerCapabilities,
      this.run.controller.signal,
      () => (this.run.timedOut ? makeAiServiceError('timeout', this.run.requestId) : makeAiServiceError('cancelled', this.run.requestId))
    );
    let caps;
    try {
      caps = normalizeProviderCapabilities(rawCaps);
    } catch {
      caps = undefined;
    }
    if (!caps || !caps.structuredOutput || !caps.abortSignal) {
      throw makeAiServiceError('unsupported', this.run.requestId);
    }
    return caps;
  }

  private async generate(request: AiGenerationRequest): Promise<NormalizedGenerationResponse> {
    this.assertLive();
    assertValidRequest(request, this.feature);
    const responseSchema = this.feature.generationSchemas.find(
      (schema) => schema.id === request.schemaId && schema.version === request.schemaVersion
    );
    if (!responseSchema) throw makeAiServiceError('policy_rejected', this.run.requestId);
    for (const toolId of request.tools ?? []) {
      const definition = this.tools.get(toolId);
      if (!definition) throw makeAiServiceError('policy_rejected', this.run.requestId);
      this.assertToolDataAccess(definition);
    }
    if (this.providerCalls >= this.feature.budget.maxProviderCalls) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    const inferenceDestinations = this.feature.dataManifest.destinations.filter(
      (destination) => destination.kind === 'inference_provider'
    );
    if (inferenceDestinations.length !== 1) {
      throw makeAiServiceError('unsupported', this.run.requestId);
    }
    const destination = inferenceDestinations[0];
    for (const category of request.dataCategories) {
      if (!destination.categories.includes(category)) {
        throw makeAiServiceError('policy_rejected', this.run.requestId);
      }
    }
    const caps = await this.providerCaps();
    if (request.tools?.length && !caps.proposedToolCalls) {
      throw makeAiServiceError('unsupported', this.run.requestId);
    }
    const providerSchema = validateJsonValue(responseSchema.jsonSchema, {
      maxDepth: 16,
      maxNodes: 5_000,
      maxStringBytes: this.feature.budget.maxInputBytes,
      maxTotalBytes: this.feature.budget.maxInputBytes,
      maxArrayLength: 2_000,
      maxObjectKeys: 2_000,
    });
    if (!providerSchema.ok || !isPlainRecord(providerSchema.value)) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    const remainingOutputBytes = this.feature.budget.maxOutputBytes - this.run.providerOutputBytes;
    if (remainingOutputBytes < 1 || request.maxOutputBytes > this.feature.budget.maxOutputBytes ||
        (request.temperature !== undefined && (!Number.isFinite(request.temperature) || request.temperature < 0 || request.temperature > 1))) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    let boundedRequest: NormalizedGenerationRequest = {
      schemaId: request.schemaId,
      schemaVersion: request.schemaVersion,
      messages: request.messages.map((message) => ({
        role: message.role,
        content: message.content,
        ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
        ...(message.name ? { name: message.name } : {}),
        ...(message.toolCalls ? { toolCalls: message.toolCalls.map((call) => ({ ...call })) } : {}),
      })),
      ...(request.toolChoice ? { toolChoice: request.toolChoice } : {}),
      ...(request.tools?.length ? {
        tools: request.tools.map((toolId) => {
          const tool = this.tools.get(toolId);
          if (!tool) throw makeAiServiceError('policy_rejected', this.run.requestId);
          const argsSchema = validateJsonValue(tool.argsSchema.jsonSchema, {
            maxDepth: 16,
            maxNodes: 5_000,
            maxStringBytes: this.feature.budget.maxInputBytes,
            maxTotalBytes: this.feature.budget.maxInputBytes,
            maxArrayLength: 2_000,
            maxObjectKeys: 2_000,
          });
          if (!argsSchema.ok || !isPlainRecord(argsSchema.value)) {
            throw makeAiServiceError('policy_rejected', this.run.requestId);
          }
          return { id: tool.id, description: tool.description, inputSchema: argsSchema.value };
        }),
      } : {}),
      dataCategories: [...request.dataCategories],
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
      maxOutputBytes: Math.min(request.maxOutputBytes, remainingOutputBytes, caps.maxOutputBytes),
      responseSchema: providerSchema.value,
    };
    let inputBytes = serializedByteLength(boundedRequest);
    let promptOnly = false;
    if (inputBytes > caps.maxInputBytes) throw makeAiServiceError('policy_rejected', this.run.requestId);
    let normalized: NormalizedGenerationResponse;
    while (true) {
      this.assertLive();
      if (
        inputBytes >
        Math.min(caps.maxInputBytes, this.feature.budget.maxInputBytes - this.run.providerInputBytes)
      ) {
        throw makeAiServiceError('policy_rejected', this.run.requestId);
      }
      await raceAbort(
        this.policy.authorizeTransfer({
          featureId: this.feature.id,
          providerId: this.providerId,
          destinationId: destination.id,
          categories: boundedRequest.dataCategories,
          signal: this.run.controller.signal,
        }),
        this.run.controller.signal,
        () => (this.run.timedOut ? makeAiServiceError('timeout', this.run.requestId) : makeAiServiceError('cancelled', this.run.requestId))
      );
      await this.checkHostLease();
      this.run.providerInputBytes += inputBytes;
      this.providerCalls++;
      this.emit('provider_call');
      this.progress();
      let receiving = true;
      let receivedText = false;
      let receivedGeneration = false;
      let handedOff = false;
      try {
        const raw = await raceAbort(
          this.provider.generate(boundedRequest, {
            signal: this.run.controller.signal,
            deadlineAt: this.run.deadlineAt,
            requestId: this.run.requestId,
            attempt: this.providerCalls,
            ...(this.compactToolWire ? {compactToolWire:true as const} : {}),
            ...(this.run.assertCurrent ? {beforeTransfer:async route=>{
              const signature=JSON.stringify(route);
              if (this.pinnedRoute && signature!==this.pinnedRoute) throw makeAiServiceError('cancelled',this.run.requestId);
              this.pinnedRoute=signature;
              await this.checkHostLease(route);
            }} : {}),
            ...(this.modelId ? { modelId: this.modelId } : {}),
            ...(this.run.onStreamEvent ? { onStreamEvent: (event) => {
              if (!receiving) return;
              if (event.type!=='transport_handoff') receivedGeneration=true;
              // Do not show a speculative app receipt from a degraded conversation.
              if (promptOnly && event.type!=='transport_handoff') return;
              if ((event.type === 'text_delta' || event.type === 'public_summary_delta') && event.delta) receivedText = true;
              if (event.type === 'transport_handoff' && !handedOff) {
                handedOff = true;
                this.progress();
              }
              this.stream(event);
            } } : {}),
          }),
          this.run.controller.signal,
          () => (this.run.timedOut ? makeAiServiceError('timeout', this.run.requestId) : makeAiServiceError('cancelled', this.run.requestId))
        );
        receiving = false;
        this.progress();
        await this.checkHostLease();
        const safeRaw = validateJsonValue(raw, {
          maxDepth: 20,
          maxNodes: 10_000,
          maxStringBytes: boundedRequest.maxOutputBytes,
          maxTotalBytes: boundedRequest.maxOutputBytes,
          maxArrayLength: 4_000,
          maxObjectKeys: 4_000,
        });
        if (!safeRaw.ok || !isPlainRecord(safeRaw.value)) {
          this.run.providerOutputBytes = this.feature.budget.maxOutputBytes;
          throw makeAiServiceError('invalid_response', this.run.requestId);
        }
        const responseBytes = serializedByteLength(safeRaw.value);
        if (this.run.providerOutputBytes + responseBytes > this.feature.budget.maxOutputBytes) {
          throw makeAiServiceError('invalid_response', this.run.requestId);
        }
        this.run.providerOutputBytes += responseBytes;
        normalized = this.validateProviderResponse(
          safeRaw.value as unknown as NormalizedGenerationResponse,
          boundedRequest,
          responseSchema
        );
        if (normalized.status === 'tool_calls') {
          normalized.calls.forEach((call) => this.stream({
            type: 'tool_call', callId: call.callId, toolId: call.toolId, arguments: call.args,
          }));
        }
        break;
      } catch (error) {
        receiving = false;
        const safeError = error instanceof AiServiceError ? error : toAiServiceError(error, this.run.requestId);
        // One *budgeted* compatibility attempt, never a second hidden fetch.
        // An HTTP parameter rejection is pre-generation evidence. Once a tool
        // has run, a stream has emitted data, or authority changed, fail closed.
        if (safeError instanceof ToolEnvelopeRejected && this.providerCalls===1 && !this.run.toolCalls &&
            !receivedGeneration && this.pinnedRoute && !this.run.controller.signal.aborted && !this.run.providerRetryUsed &&
            this.providerCalls < this.feature.budget.maxProviderCalls && this.remainingMs()>0 &&
            boundedRequest.toolChoice==='auto' && boundedRequest.tools?.length &&
            !boundedRequest.messages.some(m=>m.role==='tool'||m.toolCalls?.length)) {
          if (safeError.alternative==='prompt_only') {
            const last=boundedRequest.messages[boundedRequest.messages.length-1];
            if (!request.allowPromptOnlyReply || last?.role!=='user' || !boundedRequest.dataCategories.includes('prompt')) throw safeError;
            // No history, profile, role, tool output or remote error text in this projection.
            boundedRequest={...boundedRequest,tools:undefined,toolChoice:'none',dataCategories:['prompt'],
              messages:[{role:'system',content:'Answer only this message in the user’s language. You have no tools, app state, history or memory. If the request needs these, say so. Never claim a lookup, a change or an action.'},
                {role:'user',content:last.content}]};
            inputBytes=serializedByteLength(boundedRequest);
            promptOnly=true;
          }
          if (inputBytes>this.feature.budget.maxInputBytes-this.run.providerInputBytes) throw safeError;
          this.compactToolWire=true;
          this.run.providerRetryUsed=true;
          continue; // Reauthorize disclosure, recheck route, limits, host lease and cancellation.
        }
        const retryDelayMs = safeError.retryAfterMs ?? 150;
        const canRetry =
          !this.run.controller.signal.aborted &&
          !receivedText &&
          !(handedOff && this.run.assertCurrent) &&
          !this.run.providerRetryUsed &&
          safeError.retryable &&
          this.providerCalls < this.feature.budget.maxProviderCalls &&
          retryDelayMs <= 1_500 &&
          retryDelayMs < this.remainingMs() &&
          inputBytes <= this.feature.budget.maxInputBytes - this.run.providerInputBytes;
        if (!canRetry) throw safeError;
        this.run.providerRetryUsed = true;
        await abortableDelay(retryDelayMs, this.run.controller.signal, () =>
          this.run.timedOut ? makeAiServiceError('timeout', this.run.requestId) : makeAiServiceError('cancelled', this.run.requestId)
        );
      }
    }
    return promptOnly && normalized.status==='completed' ? {...normalized,promptOnlyReply:true} : normalized;
  }

  private validateProviderResponse(
    response: NormalizedGenerationResponse,
    request: NormalizedGenerationRequest,
    responseSchema: RuntimeSchema<unknown>
  ): NormalizedGenerationResponse {
    if (!isPlainRecord(response) || typeof response.status !== 'string') {
      throw makeAiServiceError('invalid_response', this.run.requestId);
    }
    const safeEnvelope = validateJsonValue(response, {
      maxDepth: 20,
      maxNodes: 10_000,
      maxStringBytes: request.maxOutputBytes,
      maxTotalBytes: request.maxOutputBytes,
      maxArrayLength: 4_000,
      maxObjectKeys: 4_000,
    });
    if (
      !safeEnvelope.ok ||
      serializedByteLength(safeEnvelope.value) > Math.min(request.maxOutputBytes, this.feature.budget.maxOutputBytes)
    ) {
      throw makeAiServiceError('invalid_response', this.run.requestId);
    }
    response = safeEnvelope.value as unknown as NormalizedGenerationResponse;
    if (response.status === 'refused') {
      throw makeAiServiceError('provider_refused', this.run.requestId);
    }
    if (response.status === 'incomplete') {
      throw makeAiServiceError('incomplete_response', this.run.requestId);
    }
    if (response.status === 'completed') {
      const parsed = parseSchemaValue(responseSchema, response.output, 'invalid_output', this.run.requestId);
      const safe = validateJsonValue(parsed, {
        maxDepth: 20,
        maxNodes: 10_000,
        maxStringBytes: request.maxOutputBytes,
        maxTotalBytes: request.maxOutputBytes,
        maxArrayLength: 4_000,
        maxObjectKeys: 4_000,
      });
      if (!safe.ok || serializedByteLength(safe.value) > Math.min(request.maxOutputBytes, this.feature.budget.maxOutputBytes)) {
        throw makeAiServiceError('invalid_response', this.run.requestId);
      }
      return { status: 'completed', output: safe.value, providerRequestId: boundedProviderId(response.providerRequestId) };
    }
    if (response.status === 'tool_calls') {
      if (
        !Array.isArray(response.calls) ||
        response.calls.length === 0 ||
        response.calls.length > this.feature.budget.maxToolCalls
      ) {
        throw makeAiServiceError('invalid_response', this.run.requestId);
      }
      const declared = new Set((request.tools ?? []).map((tool) => tool.id));
      const seenCallIds = new Set<string>();
      const calls = response.calls.map((call) => {
        if (
          !isPlainRecord(call) ||
          typeof call.callId !== 'string' ||
          !/^[A-Za-z0-9_.:-]{1,160}$/.test(call.callId) ||
          typeof call.toolId !== 'string' ||
          !declared.has(call.toolId) ||
          !this.feature.allowedToolIds.includes(call.toolId) ||
          seenCallIds.has(call.callId)
        ) {
          throw makeAiServiceError('policy_rejected', this.run.requestId);
        }
        seenCallIds.add(call.callId);
        const tool = this.tools.get(call.toolId);
        if (!tool) throw makeAiServiceError('policy_rejected', this.run.requestId);
        // Arguments that do not fit the tool's schema are the *model's* mistake about the call, not a
        // violation of the run's policy. They are left intact here and refused inside `executeTool`,
        // which the feature turns into a tool error the model can read and correct. Validating them
        // here made one malformed argument kill the whole turn — the exact "the AI hangs" report.
        const safeArgs = validateJsonValue(call.args, {
          maxDepth: 16,
          maxNodes: 5_000,
          maxStringBytes: this.feature.budget.maxToolResultBytes,
          maxTotalBytes: this.feature.budget.maxToolResultBytes,
        });
        if (!safeArgs.ok) throw makeAiServiceError('invalid_response', this.run.requestId);
        return {
          callId: call.callId,
          toolId: call.toolId,
          args: safeArgs.value,
        };
      });
      return {
        status: 'tool_calls',
        calls,
        providerRequestId: boundedProviderId(response.providerRequestId),
      };
    }
    throw makeAiServiceError('invalid_response', this.run.requestId);
  }

  private async acquireToolSlot(): Promise<() => void> {
    this.assertLive();
    const max = this.feature.budget.maxToolConcurrency;
    if (this.run.activeToolCalls < max) {
      this.run.activeToolCalls++;
      return () => this.releaseToolSlot();
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        this.run.controller.signal.removeEventListener('abort', onAbort);
        this.run.toolWaiters = this.run.toolWaiters.filter((wake) => wake !== onWake);
        reject(this.run.timedOut ? makeAiServiceError('timeout', this.run.requestId) : makeAiServiceError('cancelled', this.run.requestId));
      };
      const onWake = () => {
        if (settled) return;
        settled = true;
        this.run.controller.signal.removeEventListener('abort', onAbort);
        this.run.activeToolCalls++;
        resolve();
      };
      this.run.toolWaiters.push(onWake);
      this.run.controller.signal.addEventListener('abort', onAbort, { once: true });
      if (this.run.controller.signal.aborted) onAbort();
    });
    return () => this.releaseToolSlot();
  }

  private releaseToolSlot(): void {
    this.run.activeToolCalls = Math.max(0, this.run.activeToolCalls - 1);
    const next = this.run.toolWaiters.shift();
    if (next) next();
  }

  private async executeTool(
    toolId: string,
    args: unknown,
    confirmation?: AiConfirmationGrant
  ): Promise<unknown> {
    this.assertLive();
    if (!this.feature.allowedToolIds.includes(toolId)) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    if (this.run.toolCalls >= this.feature.budget.maxToolCalls) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    const tool = this.tools.get(toolId);
    if (!tool) throw makeAiServiceError('unsupported', this.run.requestId);
    const perToolLimit = Math.min(this.feature.budget.maxCallsPerTool, tool.maxCallsPerRequest);
    const count = this.run.perToolCalls.get(toolId) ?? 0;
    if (count >= perToolLimit) throw makeAiServiceError('policy_rejected', this.run.requestId);
    if (tool.permission === 'confirmed_write') {
      if (
        !confirmation ||
        !this.confirmations ||
        confirmation.requestId !== this.run.requestId ||
        confirmation.toolId !== toolId ||
        typeof confirmation.grantId !== 'string' ||
        confirmation.grantId.length < 1 ||
        confirmation.grantId.length > 160 ||
        typeof confirmation.actionId !== 'string' ||
        confirmation.actionId.length < 1 ||
        confirmation.actionId.length > 160
      ) {
        throw makeAiServiceError('policy_rejected', this.run.requestId);
      }
    }
    const parsedArgs = parseSchemaValue(tool.argsSchema, args, 'policy_rejected', this.run.requestId);
    const safeArgs = validateJsonValue(parsedArgs, {
      maxDepth: 16,
      maxNodes: 5_000,
      maxStringBytes: this.feature.budget.maxToolResultBytes,
      maxTotalBytes: this.feature.budget.maxToolResultBytes,
    });
    if (!safeArgs.ok || serializedByteLength(safeArgs.value) > this.feature.budget.maxToolResultBytes) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    this.assertToolDataAccess(tool);
    for (const transfer of tool.dataAccess.transfers) {
      const destination = this.feature.dataManifest.destinations.find(
        (candidate) => candidate.id === transfer.destinationId
      );
      await raceAbort(
        this.policy.authorizeTransfer({
          featureId: this.feature.id,
          providerId: destination?.kind === 'inference_provider' ? this.providerId : undefined,
          destinationId: transfer.destinationId,
          categories: transfer.categories,
          signal: this.run.controller.signal,
        }),
        this.run.controller.signal,
        () => (this.run.timedOut ? makeAiServiceError('timeout', this.run.requestId) : makeAiServiceError('cancelled', this.run.requestId))
      );
    }
    this.run.toolCalls++;
    this.run.perToolCalls.set(toolId, count + 1);
    const release = await this.acquireToolSlot();
    const operationController = new AbortController();
    const parentSignal = this.run.controller.signal;
    const abortChild = () => operationController.abort();
    parentSignal.addEventListener('abort', abortChild, { once: true });
    const toolDeadline = Math.min(this.run.deadlineAt, this.now() + tool.timeoutMs);
    let toolTimedOut = false;
    let executing = false;
    const timeout = setTimeout(() => {
      toolTimedOut = true;
      operationController.abort();
    }, Math.max(0, toolDeadline - this.now()));
    try {
      this.assertLive();
      if (tool.permission === 'confirmed_write') {
        const accepted = await raceAbort(
          this.confirmations!.consume(confirmation!, {
            requestId: this.run.requestId,
            featureId: this.feature.id,
            toolId,
            args: safeArgs.value,
          }),
          operationController.signal,
          () => (this.run.timedOut ? makeAiServiceError('timeout', this.run.requestId) : makeAiServiceError('cancelled', this.run.requestId))
        );
        if (!accepted) throw makeAiServiceError('policy_rejected', this.run.requestId);
      }
      await this.checkHostLease();
      // Only the bounded operation itself owns the clock. A blocked authorization or lease
      // cannot suspend the provider watchdog; an expired lease must never dispatch a tool.
      if (operationController.signal.aborted) throw makeAiServiceError('timeout', this.run.requestId);
      executing = true;
      if (this.run.idle) this.run.idle.runningTools++;
      this.emit('tool_dispatch');
      this.stream({ type: 'tool_started', toolId, arguments: safeArgs.value });
      this.assertLive();
      const operation = tool.execute(safeArgs.value, {
        requestId: this.run.requestId,
        featureId: this.feature.id,
        signal: operationController.signal,
        deadlineAt: toolDeadline,
        reportProgress: (event) => {
          if (!executing || operationController.signal.aborted) return;
          if (!event || typeof event.title !== 'string' || !event.title.trim() || event.title.length > 120 ||
              (event.detail !== undefined && (typeof event.detail !== 'string' || event.detail.length > 500))) return;
          let data: unknown;
          if (event.data !== undefined) {
            const checked = validateJsonValue(event.data, { maxDepth: 8, maxNodes: 128, maxStringBytes: 512, maxTotalBytes: 2_048, maxArrayLength: 32, maxObjectKeys: 32 });
            if (!checked.ok) return;
            data = checked.value;
          }
          this.stream({ type: 'tool_progress', toolId, title: event.title.trim(), ...(event.detail ? { detail: event.detail } : {}), ...(data !== undefined ? { data } : {}) });
        },
        confirmation,
      });
      const rawResult = await raceAbort(operation, operationController.signal, () =>
        toolTimedOut
          ? makeAiServiceError('timeout', this.run.requestId)
          : this.run.timedOut
            ? makeAiServiceError('timeout', this.run.requestId)
            : makeAiServiceError('cancelled', this.run.requestId)
      );
      this.assertLive();
      const parsedResult = parseSchemaValue(tool.resultSchema, rawResult, 'tool_error', this.run.requestId);
      const safeResult = validateJsonValue(parsedResult, {
        maxDepth: 20,
        maxNodes: 10_000,
        maxStringBytes: this.feature.budget.maxToolResultBytes,
        maxTotalBytes: this.feature.budget.maxToolResultBytes,
      });
      if (!safeResult.ok) throw makeAiServiceError('tool_error', this.run.requestId);
      const resultBytes = serializedByteLength(safeResult.value);
      // Per-result and whole-run ceilings are different questions. Using one number for both is how
      // a single large search result used to kill every subsequent tool call in the run.
      const totalBytes = this.feature.budget.maxToolResultTotalBytes
        ?? this.feature.budget.maxToolResultBytes * 8;
      if (resultBytes > this.feature.budget.maxToolResultBytes || this.run.toolResultBytes + resultBytes > totalBytes) {
        throw makeAiServiceError('tool_error', this.run.requestId);
      }
      this.run.toolResultBytes += resultBytes;
      this.stream({ type: 'tool_completed', toolId, result: safeResult.value });
      return safeResult.value;
    } catch (error) {
      if (error instanceof AiServiceError) throw error;
      throw new AiServiceError({ code: 'tool_error', retryable: false, requestId: this.run.requestId });
    } finally {
      if (executing) {
        executing = false;
        if (this.run.idle) this.run.idle.runningTools--;
        this.progress();
      }
      clearTimeout(timeout);
      parentSignal.removeEventListener('abort', abortChild);
      release();
    }
  }

  private assertToolDataAccess(tool: AiToolDefinition): void {
    if (!tool.dataAccess || !Array.isArray(tool.dataAccess.localCategories) || !Array.isArray(tool.dataAccess.transfers)) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    for (const category of tool.dataAccess.localCategories) {
      if (
        !this.feature.contextPolicy.allowedLocalCategories.includes(category) ||
        !this.feature.dataManifest.localCategories.includes(category)
      ) {
        throw makeAiServiceError('policy_rejected', this.run.requestId);
      }
    }
    if (tool.permission === 'read_local' && tool.dataAccess.transfers.length > 0) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    if (tool.permission === 'network_read' && tool.dataAccess.transfers.length === 0) {
      throw makeAiServiceError('policy_rejected', this.run.requestId);
    }
    for (const transfer of tool.dataAccess.transfers) {
      const destination = this.feature.dataManifest.destinations.find(
        (candidate) => candidate.id === transfer.destinationId
      );
      if (!destination || !Array.isArray(transfer.categories) || transfer.categories.length === 0) {
        throw makeAiServiceError('policy_rejected', this.run.requestId);
      }
      for (const category of transfer.categories) {
        if (
          !destination.categories.includes(category) ||
          !this.feature.contextPolicy.remoteCategories.includes(category)
        ) {
          throw makeAiServiceError('policy_rejected', this.run.requestId);
        }
      }
    }
  }
}

function boundedProviderId(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= 160 ? value : undefined;
}

/** Bounded request coordinator. Provider calls and side effects remain behind injected adapters. */
export class AiOrchestrator {
  private readonly active = new Map<AiRequestId, ActiveRun>();
  private readonly maxConcurrentRequests: number;
  private readonly now: () => number;
  private readonly createRequestId: () => AiRequestId;

  constructor(private readonly options: AiOrchestratorOptions) {
    this.maxConcurrentRequests = options.maxConcurrentRequests ?? 2;
    this.now = options.now ?? defaultNow;
    this.createRequestId = options.createRequestId ?? defaultRequestId;
    if (!Number.isSafeInteger(this.maxConcurrentRequests) || this.maxConcurrentRequests < 1) {
      throw new TypeError('maxConcurrentRequests must be a positive integer');
    }
  }

  get activeCount(): number {
    return this.active.size;
  }

  cancel(requestId: AiRequestId): boolean {
    const run = this.active.get(requestId);
    if (!run || run.controller.signal.aborted) return false;
    run.isCurrent = false;
    run.controller.abort();
    return true;
  }

  cancelFeature(featureId: AiFeatureId): number {
    let cancelled = 0;
    for (const run of this.active.values()) {
      if (run.featureId !== featureId || run.controller.signal.aborted) continue;
      run.isCurrent = false;
      run.controller.abort();
      cancelled++;
    }
    return cancelled;
  }

  async run<I, O>(options: AiRunOptions<I>): Promise<AiRunResult<O>> {
    const feature = this.options.features.get<I, O>(options.featureId);
    if (!feature) throw makeAiServiceError('unsupported');
    if (options.signal?.aborted) throw makeAiServiceError('cancelled');
    const superseded = options.replaceExisting ? this.cancelFeature(options.featureId) : 0;
    if (this.active.size - superseded >= this.maxConcurrentRequests) {
      throw new AiServiceError({ code: 'rate_limited', retryable: true, retryAfterMs: 250 });
    }
    const deadlineMs = options.deadlineMs ?? feature.budget.deadlineMs;
    if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > feature.budget.deadlineMs) {
      throw makeAiServiceError('policy_rejected');
    }
    const idleMs = options.idleTimeoutMs;
    if (idleMs !== undefined && (!Number.isSafeInteger(idleMs) || idleMs < 1 || idleMs > deadlineMs)) {
      throw makeAiServiceError('policy_rejected');
    }
    const requestId = this.createRequestId();
    if (typeof requestId !== 'string' || requestId.length < 1 || requestId.length > 160) {
      throw new Error('AI request ID factory returned an invalid ID');
    }
    if (this.active.has(requestId)) throw new Error('AI request ID collision');
    const controller = new AbortController();
    const run: ActiveRun = {
      requestId,
      featureId: feature.id,
      controller,
      deadlineAt: this.now() + deadlineMs,
      timedOut: false,
      idle: idleMs ? { windowMs: idleMs, expiresAt: this.now() + idleMs, runningTools: 0 } : undefined,
      onEvent: options.onEvent,
      onStreamEvent: options.onStreamEvent,
      assertCurrent: options.assertCurrent,
      toolCalls: 0,
      providerRetryUsed: false,
      providerInputBytes: 0,
      providerOutputBytes: 0,
      toolResultBytes: 0,
      perToolCalls: new Map(),
      activeToolCalls: 0,
      toolWaiters: [],
      isCurrent: true,
    };
    this.active.set(requestId, run);
    const abortFromCaller = () => {
      run.isCurrent = false;
      controller.abort();
    };
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });
    if (options.signal?.aborted) abortFromCaller();
    const expire = () => {
      if (controller.signal.aborted) return;
      run.timedOut = true;
      run.isCurrent = false;
      controller.abort();
    };
    const timeout = setTimeout(expire, deadlineMs);
    // Constant timer count even for token-heavy streams. The adapter and every tool keep
    // their own fixed deadlines; a tool can neither spend nor extend a generation's wait.
    let idleAlarm: ReturnType<typeof setTimeout> | undefined;
    const checkIdle = () => {
      const idle = run.idle;
      if (!idle || !run.isCurrent || controller.signal.aborted) return;
      const remaining = idle.runningTools ? idle.windowMs : idle.expiresAt - this.now();
      if (remaining <= 0) expire();
      else idleAlarm = setTimeout(checkIdle, Math.ceil(remaining));
    };
    if (idleMs) idleAlarm = setTimeout(checkIdle, idleMs);
    const emit = (stage: AiRunStage, errorCode?: string) => {
      if (!run.isCurrent && stage !== 'cancelled' && stage !== 'failed') return;
      try {
        run.onEvent?.({ requestId, featureId: feature.id, stage, at: this.now(), errorCode });
      } catch {
        // Observers are UI/diagnostic sinks; they must never break a feature request.
      }
    };

    try {
      emit('preflight');
      const rawInput = validateJsonValue(options.input, {
        maxDepth: 16,
        maxNodes: 10_000,
        maxStringBytes: feature.budget.maxInputBytes,
        maxTotalBytes: feature.budget.maxInputBytes,
        maxArrayLength: 4_000,
        maxObjectKeys: 4_000,
      });
      if (!rawInput.ok) throw makeAiServiceError('policy_rejected', requestId);
      const parsedInput = parseSchemaValue(feature.inputSchema, rawInput.value, 'policy_rejected', requestId);
      const safeInput = validateJsonValue(parsedInput, {
        maxDepth: 16,
        maxNodes: 10_000,
        maxStringBytes: feature.budget.maxInputBytes,
        maxTotalBytes: feature.budget.maxInputBytes,
        maxArrayLength: 4_000,
        maxObjectKeys: 4_000,
      });
      if (!safeInput.ok || serializedByteLength(safeInput.value) > feature.budget.maxInputBytes) {
        throw makeAiServiceError('policy_rejected', requestId);
      }
      const input = safeInput.value as I;
      emit('validating_input');
      const configuration = await raceAbort(
        this.options.policy.resolveConfiguration(feature.id),
        controller.signal,
        () => (run.timedOut ? makeAiServiceError('timeout', requestId) : makeAiServiceError('cancelled', requestId))
      );
      if (!configuration.masterEnabled || !configuration.featureEnabled) {
        throw makeAiServiceError('disabled', requestId);
      }
      if (
        typeof configuration.providerId !== 'string' ||
        !/^[a-z][a-z0-9-]{0,63}$/.test(configuration.providerId)
      ) {
        throw makeAiServiceError('unsupported', requestId);
      }
      if (configuration.modelId !== undefined) {
        if (
          !isAiModelId(configuration.modelId) ||
          !this.options.providers.supportsModel?.(configuration.providerId, configuration.modelId)
        ) throw makeAiServiceError('unsupported', requestId);
      }
      const provider = this.options.providers.get(configuration.providerId);
      if (!provider || provider.id !== configuration.providerId) throw makeAiServiceError('unsupported', requestId);
      emit('authorizing');
      await raceAbort(
        this.options.policy.authorizeFeature(
          feature as AiFeatureDefinition<unknown, unknown>,
          configuration.providerId,
          controller.signal
        ),
        controller.signal,
        () => (run.timedOut ? makeAiServiceError('timeout', requestId) : makeAiServiceError('cancelled', requestId))
      );
      checkAbort(run);
      const scope = new AiRunScope(
        run,
        feature as AiFeatureDefinition<unknown, unknown>,
        configuration.providerId,
        configuration.modelId,
        provider,
        options.toolRegistry ?? this.options.tools,
        this.options.confirmations,
        this.options.policy,
        this.now,
        emit
      );
      emit('feature');
      const rawOutput = await raceAbort(
        feature.run(input, scope.runtime()),
        controller.signal,
        () => (run.timedOut ? makeAiServiceError('timeout', requestId) : makeAiServiceError('cancelled', requestId))
      );
      checkAbort(run);
      emit('validating_output');
      const parsedOutput = parseSchemaValue(feature.outputSchema, rawOutput, 'invalid_response', requestId);
      const safeOutput = validateJsonValue(parsedOutput, {
        maxDepth: 20,
        maxNodes: 10_000,
        maxStringBytes: feature.budget.maxOutputBytes,
        maxTotalBytes: feature.budget.maxOutputBytes,
        maxArrayLength: 4_000,
        maxObjectKeys: 4_000,
      });
      if (!safeOutput.ok || serializedByteLength(safeOutput.value) > feature.budget.maxOutputBytes) {
        throw makeAiServiceError('invalid_response', requestId);
      }
      const value = safeOutput.value as O;
      checkAbort(run);
      emit('completed');
      return { requestId, value };
    } catch (error) {
      const normalized = error instanceof AiServiceError ? error : toAiServiceError(error, requestId);
      run.isCurrent = false;
      const stage: AiRunStage = normalized.code === 'cancelled' ? 'cancelled' : 'failed';
      emit(stage, normalized.code);
      throw new AiServiceError({
        code: normalized.code,
        retryable: normalized.retryable,
        retryAfterMs: normalized.retryAfterMs,
        providerStatus: normalized.providerStatus,
        validationPath: normalized.validationPath,
        requestId,
      });
    } finally {
      run.isCurrent = false;
      clearTimeout(timeout);
      if (idleAlarm !== undefined) clearTimeout(idleAlarm);
      options.signal?.removeEventListener('abort', abortFromCaller);
      if (this.active.get(requestId) === run) this.active.delete(requestId);
    }
  }
}
