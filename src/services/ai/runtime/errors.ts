import { AiErrorCode, AiErrorInfo, AiRequestId } from '../contracts/types';

/** Safe, user-facing category for an AI-platform failure. Never stores raw provider payloads. */
export class AiServiceError extends Error implements AiErrorInfo {
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly providerStatus?: number;
  readonly validationPath?: string;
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
    this.providerStatus = Number.isInteger(info.providerStatus) && info.providerStatus! >= 100 && info.providerStatus! <= 599
      ? info.providerStatus
      : undefined;
    this.validationPath = info.code === 'invalid_output' && SAFE_VALIDATION_PATHS.has(info.validationPath || '')
      ? info.validationPath
      : undefined;
    this.requestId = info.requestId;
  }
}

const SAFE_VALIDATION_PATHS = new Set([
  'intent', 'summary', 'searchTerms', 'proposedExclusions', 'uncertainties', 'needsClarification', 'clarificationQuestion',
]);

const NON_RETRYABLE = new Set<AiErrorCode>([
  'disabled',
  'consent_required',
  'unsupported',
  'unauthorized',
  'provider_request_rejected',
  'invalid_response',
  'invalid_output',
  'incomplete_response',
  'provider_refused',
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
      providerStatus: error.providerStatus,
      validationPath: error.validationPath,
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
  retryAfterMs?: number,
  providerStatus?: number,
  validationPath?: string
): AiServiceError {
  return new AiServiceError({
    code,
    retryable: !NON_RETRYABLE.has(code),
    requestId,
    retryAfterMs,
    providerStatus,
    validationPath,
  });
}
