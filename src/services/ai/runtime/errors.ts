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
    this.validationPath = (info.code === 'invalid_output' && SAFE_VALIDATION_PATHS.has(info.validationPath || '')) ||
      (info.code==='provider_request_rejected' && GENERATION_FIELDS.has(info.validationPath || ''))
      ? info.validationPath
      : undefined;
    this.requestId = info.requestId;
  }
}

/** A transport contract was explicitly rejected before generation, not a
 * failure to execute an action. No remote message or field path is retained. */
export class ToolEnvelopeRejected extends AiServiceError {
  constructor(readonly alternative:'compact'|'prompt_only', requestId:AiRequestId, status:400|422) {
    super({code:'provider_request_rejected', retryable:false, providerStatus:status, requestId,
      validationPath:alternative==='prompt_only'?'tools':'tools.format'});
  }
}

const SAFE_VALIDATION_PATHS = new Set([
  'intent', 'summary', 'searchTerms', 'proposedExclusions', 'uncertainties', 'needsClarification', 'clarificationQuestion',
]);

const GENERATION_FIELDS=new Set([
  'tools','tools.format',
  'temperature','top_p','max_tokens','max_completion_tokens','max_output_tokens',
  'seed','frequency_penalty','presence_penalty','reasoning_effort','reasoning.effort',
  'verbosity','text.verbosity','reasoning.summary',
]);

const NON_RETRYABLE = new Set<AiErrorCode>([
  'disabled',
  'consent_required',
  'unsupported',
  'unauthorized',
  'provider_request_rejected',
  'provider_format_mismatch',
  // `invalid_response` is deliberately NOT here: a dropped stream, a proxy that answered JSON
  // instead of SSE, or a truncated tool-call delta are transient transport problems. The
  // orchestrator retries once (bounded by `providerRetryUsed`), which is what turns an intermittent
  // "it died mid-answer" into an answer. Genuinely malformed output still fails closed on the retry.
  'invalid_output',
  'incomplete_response',
  'provider_refused',
  'context_too_small',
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

/**
 * What to tell the person when a run fails.
 *
 * The chat used to say "DJ không trả lời được. Kiểm tra endpoint/model" for every failure, including
 * a timeout and a cancelled run. Each of those needs a different next step, and only the error code
 * knows which.
 */
export function describeAiDjFailure(code: AiErrorCode | undefined, vi: boolean, providerStatus?: number, rejectedField?: string): string {
  const status = Number.isInteger(providerStatus) && providerStatus! >= 400 && providerStatus! <= 599
    ? ' (HTTP ' + providerStatus + ')' : '';
  switch (code) {
    case 'timeout':
      return vi
        ? 'Model trả lời quá lâu. Thử lại, hoặc chọn model nhanh hơn trong AI & Quyền riêng tư.'
        : 'The model took too long. Try again, or pick a faster model in AI & Privacy.';
    case 'consent_required':
      return vi ? 'Chưa có sự đồng ý gửi yêu cầu tới endpoint.' : 'Consent to send requests to this endpoint is missing.';
    case 'disabled':
      return vi ? 'AI DJ đang tắt trong cài đặt.' : 'AI DJ is turned off in settings.';
    case 'cancelled':
      return vi ? 'Đã dừng.' : 'Stopped.';
    case 'provider_refused':
      return vi ? 'Model từ chối trả lời yêu cầu này.' : 'The model refused this request.';
    case 'incomplete_response':
      return vi ? 'Câu trả lời bị cắt giữa chừng. Thử lại.' : 'The answer was cut short. Try again.';
    case 'invalid_response':
    case 'invalid_output':
      return vi
        ? 'Model trả về dữ liệu không đúng định dạng (có thể do endpoint không hỗ trợ JSON Schema). Thử lại hoặc đổi model.'
        : 'The model returned data in the wrong shape (the endpoint may not support JSON Schema). Retry, or switch model.';
    case 'unauthorized':
      return vi ? 'Endpoint từ chối API key.' : 'The endpoint rejected the API key.';
    case 'rate_limited':
      return vi ? 'Bị giới hạn tần suất. Chờ một lát rồi thử lại.' : 'Rate limited. Wait a moment and retry.';
    case 'transport_error':
      return vi ? 'Chưa nhận được phản hồi HTTP. Kiểm tra kết nối tới API và chứng chỉ HTTPS. Nếu chỉ Chat lỗi, thử Chế độ tương thích trong Kết nối AI.'
        : 'No HTTP response. Check network access and HTTPS. If only Chat fails, try Compatibility mode in AI connection.';
    case 'provider_error':
      return vi ? 'Máy chủ AI không phản hồi đúng cách' + status + '. Hãy thử lại sau.'
        : 'The provider did not respond correctly' + status + '. Try again later.';
    case 'provider_format_mismatch':
      return vi ? 'Phản hồi không khớp định dạng API đã chọn. Kiểm tra Chat Completions hoặc Responses trong Kết nối.'
        : 'Reply format does not match the selected API. Check Chat Completions or Responses in Connection.';
    case 'provider_request_rejected':
      if (rejectedField==='tools') return vi
        ? 'Mô hình này không nhận công cụ. Chọn mô hình hỗ trợ gọi công cụ để thực hiện yêu cầu.'
        : 'This model rejected tools. Choose a model with tool calling to perform this request.';
      if (rejectedField==='tools.format') return vi
        ? 'Mô hình từ chối định dạng công cụ. Kiểm tra “Gửi công cụ dạng gọn” trong Kết nối & mô hình.'
        : 'The model rejected the tool format. Check “Compact tool requests” in Connection & model.';
      if (rejectedField && GENERATION_FIELDS.has(rejectedField)) {
        const hint = rejectedField==='reasoning.summary' ?
          (vi?'Tắt tóm tắt trong Tùy chọn Responses.':'Turn off summaries in Responses options.') :
          (vi?'Kiểm tra mục Thông số nâng cao trong Kết nối & mô hình.':'Check Advanced parameters in Connection & model.');
        return (vi?'Máy chủ từ chối tham số ':'The provider rejected ')+rejectedField+status+'. '+hint;
      }
      return vi ? 'Máy chủ từ chối yêu cầu' + status + '. Kiểm tra model, định dạng API, hỗ trợ công cụ và Thông số nâng cao.'
        : 'The provider rejected the request' + status + '. Check model, API format, tool support and Advanced parameters.';
    case 'storage_error':
      return vi?'Không đọc hoặc lưu được dữ liệu trên máy. Kiểm tra dung lượng rồi thử lại.':'Device storage could not be read or written. Check available space, then try again.';
    case 'offline':
      return vi ? 'Không có kết nối mạng.' : 'No network connection.';
    case 'tool_error':
      return vi ? 'Một bước tra cứu thất bại. Thử lại.' : 'A lookup step failed. Try again.';
    case 'context_too_small':
      return vi ? 'Yêu cầu hoặc kết quả tra cứu không vừa giới hạn hội thoại. Hãy rút ngắn tin nhắn hoặc tăng giới hạn ngữ cảnh và số token dành cho câu trả lời.'
        : 'The request or lookup is too large for this context window. Shorten the message or increase the context size and answer reserve.';
    case 'policy_rejected':
      // Two very different causes share this code, and only one is about data policy. Saying
      // "blocked by the data policy" when the agent simply used up its tool rounds sends the person
      // to the privacy settings to fix something that is not wrong there.
      return vi
        ? 'Yêu cầu bị dừng: hoặc do chính sách dữ liệu, hoặc DJ đã dùng hết số bước cho phép trong một lượt. Thử hỏi ngắn hơn.'
        : 'The request was stopped: either by the data policy, or because the DJ used every step allowed in one turn. Try a shorter ask.';
    default:
      return vi
        ? 'DJ không trả lời được. Kiểm tra endpoint/model trong AI & Quyền riêng tư.'
        : 'The DJ could not answer. Check the endpoint/model in AI & Privacy.';
  }
}

/**
 * Whether going to AI & Privacy is actually the fix.
 *
 * The chat's error line has an "Open settings" button. It used to appear for *every* failure the
 * refusal path produced and never for the rest, so a timeout and a bad API key looked the same and
 * a rate limit sent people to a settings page that could not help. This is the one place that
 * decides, so the button means something.
 */
export function isSettingsFixableFailure(code: AiErrorCode | undefined): boolean {
  switch (code) {
    case 'disabled':
    case 'consent_required':
    case 'unauthorized':
    case 'unsupported':
    case 'invalid_output':
    case 'transport_error':
    case 'provider_request_rejected':
    case 'provider_format_mismatch':
      return true;
    default:
      return false;
  }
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

/** Only repeatable transport/output failures offer a direct replay; consent, refusal, Stop
 * and retention changes require a new, reviewed send. */
export function retryableAiDjFailure(code:AiErrorCode|undefined):boolean {
 return ['offline','timeout','rate_limited','transport_error','provider_error','tool_error','incomplete_response','invalid_response','invalid_output'].includes(code??'');
}
