import { AiErrorCode } from '../contracts/types';
import { AiDurableStore } from '../contracts/storage';
import { isPlainRecord, validateJsonValue } from '../contracts/validation';
import { makeAiServiceError } from '../runtime/errors';

export type AiDiagnosticStatus = 'started' | 'completed' | 'failed' | 'cancelled';
export type AiDiagnosticStage =
  | 'preflight'
  | 'validating_input'
  | 'authorizing'
  | 'feature'
  | 'provider_call'
  | 'tool_dispatch'
  | 'validating_output'
  | 'completed';

export interface AiDiagnosticEvent {
  readonly requestId: string;
  readonly featureId: string;
  readonly providerId?: string;
  readonly status: AiDiagnosticStatus;
  readonly errorCode?: AiErrorCode;
  readonly at: number;
  readonly stageMs?: Partial<Record<AiDiagnosticStage, number>>;
  readonly counts?: {
    readonly providerCalls?: number;
    readonly toolCalls?: number;
    readonly outputBytes?: number;
    readonly candidateCount?: number;
  };
}

interface DiagnosticsEnvelope { version: 1; events: AiDiagnosticEvent[] }

const STORAGE_KEY = '@holysic/ai/diagnostics_v1';
const MAX_EVENTS = 200;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const CODES = new Set<AiErrorCode>([
  'disabled', 'consent_required', 'unsupported', 'offline', 'timeout', 'rate_limited', 'unauthorized',
  'provider_error', 'provider_request_rejected', 'invalid_response', 'invalid_output', 'incomplete_response', 'provider_refused',
  'policy_rejected', 'tool_error', 'storage_error', 'cancelled', 'internal',
]);
const STAGES = new Set<AiDiagnosticStage>([
  'preflight', 'validating_input', 'authorizing', 'feature', 'provider_call', 'tool_dispatch', 'validating_output', 'completed',
]);
const EMPTY: DiagnosticsEnvelope = { version: 1, events: [] };

function safeId(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && value.length <= 120 && pattern.test(value);
}
function isEnvelope(value: unknown): value is DiagnosticsEnvelope {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (value as any).version === 1 && Array.isArray((value as any).events);
}
function count(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000
    ? value as number
    : undefined;
}

/** Redacted local ring buffer. It copies only an explicit metadata allowlist; payload fields are never persisted. */
export class AiLocalDiagnostics {
  private queue: Promise<void> = Promise.resolve();
  constructor(
    private readonly storage: AiDurableStore,
    private readonly enabled: () => boolean,
    private readonly now: () => number = Date.now
  ) {}

  private sanitize(raw: unknown): AiDiagnosticEvent | undefined {
    const inspected = validateJsonValue(raw, {
      maxDepth: 12,
      maxNodes: 500,
      maxStringBytes: 2_048,
      maxTotalBytes: 8_192,
      maxArrayLength: 200,
      maxObjectKeys: 100,
    });
    if (!inspected.ok || !isPlainRecord(inspected.value)) return undefined;
    const event = inspected.value as Record<string, any>;
    if (
      !safeId(event.requestId, /^(?:ai|request)-[A-Za-z0-9._-]{1,114}$/) ||
      !safeId(event.featureId, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/) ||
      !['started', 'completed', 'failed', 'cancelled'].includes(event.status) ||
      !Number.isSafeInteger(event.at) || event.at < 0 || event.at > this.now() + 60_000
    ) return undefined;
    const providerId = event.providerId === undefined
      ? undefined
      : safeId(event.providerId, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/) ? event.providerId : undefined;
    const stageMs: Partial<Record<AiDiagnosticStage, number>> = {};
    if (event.stageMs && typeof event.stageMs === 'object' && !Array.isArray(event.stageMs)) {
      for (const stage of STAGES) {
        const rawDuration = event.stageMs[stage];
        if (Number.isFinite(rawDuration) && rawDuration >= 0 && rawDuration <= 300_000) {
          stageMs[stage] = Math.round(rawDuration);
        }
      }
    }
    const rawCounts = event.counts && typeof event.counts === 'object' && !Array.isArray(event.counts) ? event.counts : {};
    const counts = {
      ...(count(rawCounts.providerCalls) === undefined ? {} : { providerCalls: count(rawCounts.providerCalls) }),
      ...(count(rawCounts.toolCalls) === undefined ? {} : { toolCalls: count(rawCounts.toolCalls) }),
      ...(count(rawCounts.outputBytes) === undefined ? {} : { outputBytes: count(rawCounts.outputBytes) }),
      ...(count(rawCounts.candidateCount) === undefined ? {} : { candidateCount: count(rawCounts.candidateCount) }),
    };
    const errorCode = CODES.has(event.errorCode) ? event.errorCode as AiErrorCode : undefined;
    return {
      requestId: event.requestId,
      featureId: event.featureId,
      ...(providerId ? { providerId } : {}),
      status: event.status,
      ...(errorCode ? { errorCode } : {}),
      at: event.at,
      ...(Object.keys(stageMs).length ? { stageMs } : {}),
      ...(Object.keys(counts).length ? { counts } : {}),
    };
  }

  async list(): Promise<readonly AiDiagnosticEvent[]> {
    if (!this.enabled()) return [];
    try {
      const result = await this.storage.read(STORAGE_KEY, {
        fallback: EMPTY,
        validate: isEnvelope,
        backup: false,
      });
      if (!isEnvelope(result.value)) return [];
      const cutoff = this.now() - RETENTION_MS;
      return result.value.events
        .slice(-MAX_EVENTS)
        .map((event) => this.sanitize(event))
        .filter((event): event is AiDiagnosticEvent => !!event && event.at >= cutoff)
        .slice(-MAX_EVENTS);
    } catch {
      return [];
    }
  }

  async record(raw: AiDiagnosticEvent): Promise<void> {
    if (!this.enabled()) return;
    const event = this.sanitize(raw);
    if (!event) return;
    this.queue = this.queue.then(async () => {
      if (!this.enabled()) return;
      const events = await this.list();
      const cutoff = this.now() - RETENTION_MS;
      const next = [...events.filter((item) => item.at >= cutoff), event].slice(-MAX_EVENTS);
      await this.storage.write(STORAGE_KEY, { version: 1, events: next });
    }).catch(() => undefined);
    await this.queue;
  }

  async clear(): Promise<void> {
    const operation = this.queue.then(async () => {
      try {
        for (const key of [STORAGE_KEY, `${STORAGE_KEY}::corrupt`]) {
          if (this.storage.removeChecked) {
            if (!(await this.storage.removeChecked(key))) throw makeAiServiceError('storage_error');
          } else {
            await this.storage.remove(key);
          }
        }
      } catch {
        throw makeAiServiceError('storage_error');
      }
    });
    this.queue = operation.then(() => undefined, () => undefined);
    await operation;
  }

  /** User-triggered export data only; it includes no prompts, memory, tool payloads or credentials. */
  async exportJson(): Promise<string> {
    return JSON.stringify({ format: 'holysic-ai-diagnostics-v1', exportedAt: this.now(), events: await this.list() }, null, 2);
  }
}
