import { AiErrorCode, AiErrorInfo, AiRequestId } from '../contracts/types';

/** Safe, user-facing category for an AI-platform failure. Never stores raw provider payloads. */
export class AiServiceError extends Error implements AiErrorInfo {
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly requestId?: AiRequestId;

  constructor(info: AiErrorInfo) {
    super(info.code);
    this.name = 'AiServiceError';
    this.code = info.code;
    this.retryable = info.retryable;
    this.retryAfterMs =
      typeof info.retryAfterMs === 'number' && Number.isFinite(info.retryAfterMs)
        ? Math.max(0, info.retryAfterMs)
        : undefined;
    this.requestId = info.requestId;
  }
}

const NON_RETRYABLE = new Set<AiErrorCode>([
  'disabled',
  'consent_required',
  'unsupported',
  'unauthorized',
  'invalid_response',
  'policy_rejected',
  'cancelled',
]);

export function toAiServiceError(
  error: unknown,
  requestId?: AiRequestId
): AiServiceError {
  if (error instanceof AiServiceError) {
    return new AiServiceError({
      code: error.code,
      retryable: error.retryable,
      retryAfterMs: error.retryAfterMs,
      requestId: error.requestId || requestId,
    });
  }
  return new AiServiceError({
    code: 'internal',
    retryable: false,
    requestId,
  });
}

export function makeAiServiceError(
  code: AiErrorCode,
  requestId?: AiRequestId,
  retryAfterMs?: number
): AiServiceError {
  return new AiServiceError({
    code,
    retryable: !NON_RETRYABLE.has(code),
    requestId,
    retryAfterMs,
  });
}
