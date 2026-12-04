#!/usr/bin/env python3
"""Safely probe the same OpenAI-compatible AI DJ generation request used by HolySic.

Standard library only. Credentials are prompted with getpass, never put in argv, and are
redacted from any provider error text printed by this script. The user prompt is sent to
the endpoint but is never printed or included in the shareable diagnostic summary.
"""
from __future__ import annotations

import getpass
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

TIMEOUT_SECONDS = 30
MAX_RESPONSE_BYTES = 1_000_000
SYSTEM_PROMPT = (
    "Create a simple music-catalogue search plan from the request. Follow the response format exactly: summary is a short sentence; "
    "searchTerms is ONE short plain-text query (not an array); proposedExclusions and uncertainties are arrays, use [] when none; "
    "needsClarification is true or false; clarificationQuestion is a short string when true and null when false. "
    "Keep the query broad enough to find real tracks. Do not return markdown, extra fields, tracks, IDs, sources, BPM, mood measurements, or playback claims. "
    "Search terms are suggestions only. If unsure, prefer a useful best-effort query over asking a question unless the request cannot be interpreted."
)

# Kept in sync with aiDjIntentSchema.jsonSchema. Bounds are validated locally by the app;
# the provider schema intentionally uses the portable strict-JSON-Schema subset.
INTENT_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "summary", "searchTerms", "proposedExclusions", "uncertainties",
        "needsClarification", "clarificationQuestion",
    ],
    "properties": {
        "summary": {"type": "string"},
        "searchTerms": {"type": "string"},
        "proposedExclusions": {"type": "array", "items": {"type": "string"}},
        "uncertainties": {"type": "array", "items": {"type": "string"}},
        "needsClarification": {"type": "boolean"},
        "clarificationQuestion": {"type": ["string", "null"]},
    },
}

TOOL_NAME = "search-ai-dj-catalog"
TOOL_SESSION_ID = "search-diagnostic-tool-0001"
TOOL_QUERIES = ["AI DJ tool compatibility check"]
TOOL_SOURCES = ["itunes"]
TOOL_ARGUMENTS = {"sessionId": TOOL_SESSION_ID, "queries": TOOL_QUERIES, "sources": TOOL_SOURCES}
TOOL_ARGUMENT_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["sessionId", "queries", "sources"],
    "properties": {
        "sessionId": {"type": "string", "minLength": 12, "maxLength": 100},
        "queries": {"type": "array", "minItems": 1, "maxItems": 2, "items": {"type": "string", "minLength": 1, "maxLength": 120}},
        "sources": {"type": "array", "minItems": 1, "maxItems": 5, "items": {"type": "string", "enum": ["itunes", "jiosaavn", "monochrome", "innertube", "zing"]}},
    },
}

HEADER_TOKEN = re.compile(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$")
RESERVED_HEADERS = {
    "connection", "content-length", "content-type", "host", "keep-alive",
    "proxy-authenticate", "proxy-authorization", "te", "trailer",
    "transfer-encoding", "upgrade",
}


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Don't forward an API key to a redirected host; report the redirect instead."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: N803
        return None


def ask(label: str, default: str = "") -> str:
    shown = f" [{default}]" if default else ""
    value = input(f"{label}{shown}: ").strip()
    return value or default


def validate_base_url(raw: str, allow_http: bool) -> str:
    parsed = urllib.parse.urlsplit(raw.strip())
    if parsed.scheme not in (("https", "http") if allow_http else ("https",)):
        raise ValueError("Base URL must use HTTPS. Only allow HTTP for a trusted private endpoint.")
    if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Use a base URL without username/password, query, or fragment.")
    if parsed.port is not None and not (1 <= parsed.port <= 65535):
        raise ValueError("Port must be between 1 and 65535.")
    path = parsed.path.rstrip("/")
    if re.search(r"/(models|responses|chat/completions)$", path, re.IGNORECASE):
        raise ValueError("Enter the API base URL (often ending in /v1), not a /models or generation route.")
    # Normalize only trailing slash; retain any API prefix such as /v1.
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, path, "", ""))


def collect_headers() -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    seen: set[str] = set()
    print("Optional custom headers (blank name ends this section; max 10). Values are hidden.")
    while len(rows) < 10:
        name = input("  Header name: ").strip()
        if not name:
            break
        if not HEADER_TOKEN.fullmatch(name) or name.lower() in RESERVED_HEADERS:
            raise ValueError(f"Invalid or reserved custom header name: {name!r}")
        folded = name.lower()
        if folded in seen:
            raise ValueError(f"Duplicate custom header name: {name!r}")
        value = getpass.getpass(f"  Value for {name} (hidden): ").strip()
        if not value or len(value) > 2048 or re.search(r"[\x00-\x1f\x7f]", value):
            raise ValueError(f"Header value for {name!r} is empty, too long, or contains control characters.")
        seen.add(folded)
        rows.append((name, value))
    if len(rows) >= 10:
        print("Reached the app's 10 custom-header limit.")
    return rows


def make_headers(api_key: str, custom: list[tuple[str, str]]) -> dict[str, str]:
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    for name, value in custom:
        old = next((key for key in headers if key.lower() == name.lower()), None)
        if old:
            del headers[old]
        headers[name] = value
    return headers


def scrub(text: str, secrets: list[str], prompt: str) -> str:
    result = text
    for secret in sorted((s for s in secrets if s), key=len, reverse=True):
        result = result.replace(secret, "<redacted>")
        result = result.replace(json.dumps(secret, ensure_ascii=False)[1:-1], "<redacted>")
    if prompt:
        result = result.replace(prompt, "<prompt redacted>")
    result = re.sub(r"(?i)\bBearer\s+[^\s,;\"']+", "Bearer <redacted>", result)
    result = re.sub(
        r"(?i)(api[_ -]?key|authorization|access[_ -]?token)(\s*[:=]\s*)([^\s,;]+)",
        r"\1\2<redacted>", result,
    )
    return result[:1600]


def key_summary(value: dict[str, Any], known: set[str]) -> dict[str, Any]:
    keys = set(value)
    return {"known_keys": sorted(keys & known), "other_key_count": len(keys - known)}


def parse_provider_message(text: str, api_format: str) -> tuple[str, Any | None, dict[str, Any]]:
    """Return (classification, decoded intent or None, small shape-only facts)."""
    try:
        body = json.loads(text)
    except Exception:
        return "invalid_response_json", None, {"response_json": "invalid"}
    if not isinstance(body, dict):
        return "invalid_response_shape", None, {"top_level_type": type(body).__name__}

    if api_format == "chat_completions":
        choices = body.get("choices")
        choice = choices[0] if isinstance(choices, list) and choices else None
        message = choice.get("message") if isinstance(choice, dict) else None
        if not isinstance(message, dict):
            return "invalid_response_shape", None, {"top_level": key_summary(body, {"id", "object", "model", "choices", "output", "output_text", "status", "incomplete_details", "error", "usage", "created"}), "choices_present": isinstance(choices, list)}
        if message.get("refusal"):
            return "provider_refused", None, {"refusal": True}
        if isinstance(choice, dict) and choice.get("finish_reason") == "length":
            return "incomplete_response", None, {"finish_reason": "length"}
        output_text = message.get("content")
        if not isinstance(output_text, str):
            content_type = type(output_text).__name__
            if isinstance(output_text, list):
                content_type = "array/content-parts"
            return "invalid_response_shape", None, {"message": key_summary(message, {"role", "content", "refusal", "annotations", "audio", "function_call", "tool_calls"}), "content_type": content_type}
        finish_reason = choice.get("finish_reason") if isinstance(choice, dict) else None
        facts = {
            "finish_reason": finish_reason if finish_reason in ("stop", "length", "tool_calls", "content_filter", "function_call", None) else "other",
            "message": key_summary(message, {"role", "content", "refusal", "annotations", "audio", "function_call", "tool_calls"}),
        }
    else:
        if body.get("status") == "incomplete" or (isinstance(body.get("incomplete_details"), dict) and body["incomplete_details"].get("reason") == "max_output_tokens"):
            raw_reason = (body.get("incomplete_details") or {}).get("reason") if isinstance(body.get("incomplete_details"), dict) else None
            return "incomplete_response", None, {"response_status": body.get("status") if body.get("status") in ("completed", "incomplete", "failed", "in_progress", "queued", "cancelled") else "other", "incomplete_reason": raw_reason if raw_reason in ("max_output_tokens", "content_filter") else "other" if raw_reason else None}
        output_items = body.get("output") if isinstance(body.get("output"), list) else []
        content_items = [item for row in output_items if isinstance(row, dict) and isinstance(row.get("content"), list) for item in row["content"] if isinstance(item, dict)]
        if any(item.get("type") == "refusal" or isinstance(item.get("refusal"), str) for item in content_items):
            return "provider_refused", None, {"refusal": True}
        chunks = [item["text"] for item in content_items if item.get("type") == "output_text" and isinstance(item.get("text"), str)]
        output_text = "".join(chunks)
        if not output_text and isinstance(body.get("output_text"), str):
            output_text = body["output_text"]
        if not output_text.strip():
            return "invalid_response_shape", None, {"top_level": key_summary(body, {"id", "object", "model", "choices", "output", "output_text", "status", "incomplete_details", "error", "usage", "created"}), "output_items": len(output_items)}
        response_status = body.get("status")
        facts = {"response_status": response_status if response_status in ("completed", "incomplete", "failed", "in_progress", "queued", "cancelled") else "other", "output_items": len(output_items)}

    try:
        intent = json.loads(output_text)
    except Exception:
        return "model_output_not_json", None, {**facts, "model_output": "not valid JSON (content withheld)"}
    return "completed", intent, facts


def parse_provider_tool_call(text: str, api_format: str) -> tuple[str, dict[str, Any]]:
    """Validate a fake tool proposal without executing any app action or printing its arguments."""
    try:
        body = json.loads(text)
    except Exception:
        return "invalid_response_json", {"response_json": "invalid"}
    if not isinstance(body, dict):
        return "invalid_response_shape", {"top_level_type": type(body).__name__}

    if api_format == "chat_completions":
        choices = body.get("choices")
        choice = choices[0] if isinstance(choices, list) and choices else None
        message = choice.get("message") if isinstance(choice, dict) else None
        calls = message.get("tool_calls") if isinstance(message, dict) else None
        if not isinstance(calls, list):
            return "tool_call_missing", {"message_keys": sorted(set(message) & {"role", "content", "refusal", "tool_calls"}) if isinstance(message, dict) else []}
        if len(calls) != 1:
            return "tool_call_count_mismatch", {"tool_call_count": len(calls)}
        call = calls[0]
        function = call.get("function") if isinstance(call, dict) else None
        name = function.get("name") if isinstance(function, dict) else None
        arguments = function.get("arguments") if isinstance(function, dict) else None
    else:
        output = body.get("output") if isinstance(body.get("output"), list) else []
        calls = [item for item in output if isinstance(item, dict) and item.get("type") == "function_call"]
        if len(calls) != 1:
            return "tool_call_count_mismatch" if calls else "tool_call_missing", {"tool_call_count": len(calls)}
        name = calls[0].get("name")
        arguments = calls[0].get("arguments")

    if name != TOOL_NAME:
        return "wrong_tool_name", {"expected_tool": TOOL_NAME, "returned_tool": "matching" if name == TOOL_NAME else "different_or_missing"}
    try:
        parsed_arguments = json.loads(arguments) if isinstance(arguments, str) else arguments
    except Exception:
        return "tool_arguments_invalid", {"arguments_json": "invalid"}
    if not isinstance(parsed_arguments, dict):
        return "tool_arguments_invalid", {"arguments_shape": "not_object"}
    if parsed_arguments != TOOL_ARGUMENTS:
        return "tool_arguments_mismatch", {"arguments_match_confirmed_test": False}
    return "tool_call_completed", {"tool_call_count": 1, "tool_name_match": True, "arguments_match_confirmed_test": True}


def normalize_intent(value: Any) -> tuple[list[str], list[str]]:
    """Mirror the app parser: coerce common simple-model output and report normalizations."""
    issues: list[str] = []
    changes: list[str] = []
    if not isinstance(value, dict):
        return ["intent: expected a JSON object"], changes
    extra_count = len(set(value) - set(INTENT_SCHEMA["properties"]))
    if extra_count:
        changes.append(f"ignored {extra_count} unused extra field(s); names withheld")

    summary = value.get("summary")
    summary = summary.strip() if isinstance(summary, str) and summary.strip() else ""
    if summary and len(summary) > 240:
        summary = summary[:240].rstrip()
        changes.append("trimmed summary to app limit")

    raw_terms = value.get("searchTerms")
    if isinstance(raw_terms, str):
        candidates = [raw_terms]
        changes.append("accepted searchTerms as a simple string")
    elif isinstance(raw_terms, list):
        candidates = raw_terms
        changes.append("normalized legacy searchTerms array")
    else:
        candidates = []
    terms: list[str] = []
    for candidate in candidates:
        if not isinstance(candidate, str) or not candidate.strip():
            continue
        term = candidate.strip()
        if len(term) > 120:
            term = term[:120].rstrip()
            changes.append("trimmed a search term to 120 characters")
        if term and term not in terms:
            terms.append(term)
        if len(terms) == 2:
            if len(candidates) > 2:
                changes.append("kept the first two search terms only")
            break
    if not terms and summary:
        terms = [summary[:120].rstrip()]
        changes.append("used summary as fallback catalogue query")
    if not summary and terms:
        summary = terms[0]
        changes.append("used the first query as fallback summary")
    if not terms:
        issues.append("searchTerms: no usable query and no summary fallback")
    if not summary:
        issues.append("summary: required short summary or usable query")

    def normalize_list(key: str, limit: int, max_len: int) -> list[str]:
        raw = value.get(key)
        if isinstance(raw, str):
            items = re.split(r"[;\r\n]+", raw)
            changes.append(f"accepted {key} as plain text")
        elif isinstance(raw, list):
            items = raw
        else:
            items = []
            if raw not in (None, ""):
                changes.append(f"defaulted malformed {key} to empty")
        result = [item.strip() for item in items if isinstance(item, str) and item.strip() and len(item.strip()) <= max_len][:limit]
        if len(items) > limit:
            changes.append(f"kept at most {limit} {key}")
        return result

    normalize_list("proposedExclusions", 8, 100)
    normalize_list("uncertainties", 4, 160)
    needs = value.get("needsClarification")
    question = value.get("clarificationQuestion")
    has_question = isinstance(question, str) and bool(question.strip()) and len(question.strip()) <= 180
    if needs in ("true", "false"):
        changes.append("coerced needsClarification string to boolean")
    if needs is True or needs == "true":
        if not has_question:
            changes.append("cleared clarification flag because no usable question was returned")
    elif needs not in (False, "false", True, "true", None) and has_question:
        changes.append("inferred clarification flag from returned question")
    return issues, changes


def extract_safe_error(body: bytes, secrets: list[str], prompt: str) -> tuple[str, str]:
    decoded = body[:MAX_RESPONSE_BYTES].decode("utf-8", errors="replace")
    try:
        value = json.loads(decoded)
    except Exception:
        return "", scrub(decoded, secrets, prompt)
    if isinstance(value, dict):
        error = value.get("error")
        if isinstance(error, dict):
            code = error.get("code") if isinstance(error.get("code"), str) else ""
            message = error.get("message") if isinstance(error.get("message"), str) else ""
            return scrub(code, secrets, prompt), scrub(message, secrets, prompt)
        if isinstance(error, str):
            return "", scrub(error, secrets, prompt)
    return "", "Provider returned an error body; contents withheld (not a recognized safe error shape)."


def classify_http(status: int) -> str:
    if status in (401, 403):
        return "authentication_rejected"
    if status == 404:
        return "route_not_found"
    if status == 429:
        return "rate_limited"
    if status in (400, 405, 413, 415, 422):
        return "request_rejected"
    if 400 <= status < 500:
        return "client_error"
    if status >= 500:
        return "provider_server_error"
    if 300 <= status < 400:
        return "redirect_not_followed"
    return "http_error"


def advice(result: str, status: int | None, fields: list[str], tool_probe: bool = False) -> str:
    if tool_probe and result == "request_rejected":
        return "The endpoint rejected the function-tool request. Confirm this model and API route support strict function calling; try the other API format if supported. No catalogue action was executed."
    if result == "authentication_rejected":
        return "Check the API key and custom Authorization header; a custom Authorization header overrides the Bearer key."
    if result == "route_not_found":
        return "Set the base URL to the API root (often /v1), not /models, /responses, or /chat/completions; verify the selected API format."
    if result == "request_rejected" and status in (400, 422):
        return "Likely model/API-format/JSON-Schema incompatibility. Confirm the model supports strict Structured Outputs, then try the matching Chat Completions or Responses format. Provider error text below is redacted."
    if result == "request_rejected" and status == 415:
        return "The endpoint rejected the request content type or API format; verify that the chosen route supports this OpenAI-compatible API format."
    if result == "request_rejected" and status == 413:
        return "A proxy/provider body limit rejected the request. Check the gateway limit and endpoint configuration."
    if result == "rate_limited":
        return "Wait for the provider's retry window; verify any account quota/rate limit in the provider dashboard."
    if result == "provider_server_error":
        return "The request reached the provider but its server failed. Check provider status and its request logs using the request ID below."
    if result == "redirect_not_followed":
        return "For safety, this script does not follow redirects with credentials. Enter the final HTTPS API base URL directly."
    if result == "invalid_response_json":
        return "HTTP succeeded but the body was not JSON. Check that this route returns JSON and does not stream SSE."
    if result == "invalid_response_shape":
        return "The HTTP response did not match the selected Chat Completions/Responses envelope. Check API format and endpoint route."
    if result == "model_output_not_json":
        return "The response envelope was recognized, but model content was not JSON. Check that the model honors strict JSON Schema output and that the endpoint does not wrap the JSON in prose/Markdown."
    if result == "invalid_intent":
        return "The model returned JSON, but it violated the app's AI DJ contract. Use the field-level failures below; select a Structured Outputs-capable model if fields keep drifting."
    if result == "incomplete_response":
        return "The provider/model cut off generation. Try a shorter prompt or a model/provider with a higher output-token allowance."
    if result == "provider_refused":
        return "The provider/model refused the request under its policy. Rephrase neutrally or check provider policy."
    if result in ("tool_call_missing", "tool_call_count_mismatch", "wrong_tool_name", "tool_arguments_invalid", "tool_arguments_mismatch"):
        return "The endpoint answered, but the model did not return exactly one matching function call. Choose a model/provider with tool calling and confirm the API format. This was a fake no-op test; no catalogue was searched."
    return "No actionable provider error was classified. Review the safe facts below and share them; do not send API keys or raw prompts."


def send_json_request(endpoint: str, body: dict[str, Any], headers: dict[str, str]) -> tuple[int | None, Any, bytes, str, float]:
    request = urllib.request.Request(
        endpoint,
        data=json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    opener = urllib.request.build_opener(NoRedirectHandler())
    started = time.monotonic()
    status: int | None = None
    response_headers: Any = {}
    response_bytes = b""
    transport_error = ""
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            status = response.status
            response_headers = response.headers
            response_bytes = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as error:
        status = error.code
        response_headers = error.headers or {}
        try:
            response_bytes = error.read(MAX_RESPONSE_BYTES + 1)
        except Exception:
            response_bytes = b""
    except urllib.error.URLError as error:
        reason = getattr(error, "reason", error)
        transport_error = f"{type(reason).__name__}: {reason}"
    except TimeoutError:
        transport_error = "TimeoutError: endpoint did not return within the socket timeout"
    except Exception as error:
        transport_error = f"{type(error).__name__}: {error}"
    return status, response_headers, response_bytes, transport_error, time.monotonic() - started


def response_id(headers: Any) -> str:
    for key in ("x-request-id", "request-id", "openai-request-id", "cf-ray"):
        value = headers.get(key)
        if value and re.fullmatch(r"[A-Za-z0-9._:-]{1,120}", value):
            return f"{key}={value}"
    return "not provided"


def main() -> int:
    print("HolySic AI DJ provider diagnostic — Python 3, standard library only")
    print("This sends an AI DJ intent request and, if that passes, a fake no-op tool-call compatibility request.")
    print("The tool probe uses fixed dummy arguments and NEVER searches a catalogue or executes an app action.")
    print("The API key and custom header values are hidden. Your prompt is sent but omitted from the report.\n")

    base_raw = ask("API base URL (for example https://api.example.com/v1)")
    http_ok = ask("Allow unencrypted HTTP? Type 'yes' only for a trusted private endpoint", "no").lower() == "yes"
    base_url = validate_base_url(base_raw, http_ok)
    model = ask("Model ID").strip()
    if not model or len(model) > 120 or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}", model):
        raise ValueError("Model ID is empty or contains unsupported characters.")
    print("API format: 1) Chat Completions  2) Responses")
    fmt = ask("Choose format", "1")
    if fmt not in ("1", "2"):
        raise ValueError("Choose 1 or 2 for API format.")
    api_format = "chat_completions" if fmt == "1" else "responses"
    api_key = getpass.getpass("API key (hidden; blank if endpoint needs none): ").strip()
    custom_headers = collect_headers()
    prompt = ask("AI DJ prompt (will be sent to provider; not printed in report)")
    if not prompt or len(prompt) > 500:
        raise ValueError("Prompt must be 1–500 characters.")
    target_raw = ask("Target length in minutes, or 'auto'", "auto").lower()
    target: str | int
    if target_raw == "auto":
        target = "auto"
    else:
        try:
            target = int(target_raw)
        except ValueError as exc:
            raise ValueError("Target must be 'auto' or an integer from 15 to 180.") from exc
        if not 15 <= target <= 180:
            raise ValueError("Target must be 'auto' or an integer from 15 to 180.")
    print("Explicit-content mode: 1) default  2) exclude known explicit  3) metadata-confirmed clean")
    explicit_choice = ask("Choose mode", "1")
    explicit_modes = {"1": "default", "2": "exclude_known_explicit", "3": "metadata_confirmed_clean"}
    if explicit_choice not in explicit_modes:
        raise ValueError("Choose 1, 2, or 3 for explicit-content mode.")
    explicit_mode = explicit_modes[explicit_choice]

    parsed_base = urllib.parse.urlsplit(base_url)
    suffix = "/responses" if api_format == "responses" else "/chat/completions"
    endpoint = base_url.rstrip("/") + suffix
    user_content = json.dumps(
        {"request": prompt, "target": target, "explicitMode": explicit_mode},
        ensure_ascii=False, separators=(",", ":"),
    )
    schema_name = "ai-dj-intent"
    if api_format == "responses":
        body = {
            "model": model,
            "input": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
            "temperature": 0.2,
            "max_output_tokens": 2048,
            "text": {"format": {"type": "json_schema", "name": schema_name, "strict": True, "schema": INTENT_SCHEMA}},
        }
    else:
        body = {
            "model": model,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
            "temperature": 0.2,
            "max_tokens": 2048,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": schema_name, "strict": True, "schema": INTENT_SCHEMA},
            },
        }

    headers = make_headers(api_key, custom_headers)
    secrets = [api_key, *(value for _, value in custom_headers)]
    status, response_headers, response_bytes, transport_error, elapsed = send_json_request(endpoint, body, headers)

    host_label = parsed_base.hostname or "unknown-host"
    safe_base = f"{parsed_base.scheme}://{host_label}{parsed_base.path}"
    request_id = response_id(response_headers)
    content_type = response_headers.get("content-type", "not provided") if response_headers else "not provided"
    result = "unknown"
    fields: list[str] = []
    normalizations: list[str] = []
    safe_message = ""
    safe_error_code = ""
    shape: dict[str, Any] = {}

    if transport_error:
        result = "transport_error"
        safe_message = scrub(transport_error, secrets, prompt)
    elif status is None:
        result = "no_http_response"
    elif status < 200 or status >= 300:
        result = classify_http(status)
        safe_error_code, safe_message = extract_safe_error(response_bytes, secrets, prompt)
        if status in (301, 302, 303, 307, 308) and response_headers.get("Location"):
            safe_message = "Redirect returned; not followed. Enter the final endpoint URL directly."
    elif len(response_bytes) > MAX_RESPONSE_BYTES:
        result = "oversized_response"
        safe_message = f"Response exceeded the app's {MAX_RESPONSE_BYTES}-byte limit."
    else:
        decoded = response_bytes.decode("utf-8", errors="replace")
        result, intent, shape = parse_provider_message(decoded, api_format)
        if result == "completed":
            fields, normalizations = normalize_intent(intent)
            if fields:
                result = "invalid_intent"

    tool_result = "not_run"
    tool_status: int | None = None
    tool_elapsed = 0.0
    tool_request_id = "not provided"
    tool_shape: dict[str, Any] = {}
    tool_safe_message = ""
    tool_error_code = ""
    if result == "completed":
        probe_instruction = (
            "Compatibility check only. Call the required function exactly once with the fixed JSON arguments provided. "
            "This is a synthetic no-op probe: do not search or access any catalogue, and do not claim that a search happened."
        )
        if api_format == "responses":
            tool_body = {
                "model": model,
                "input": [{"role": "user", "content": probe_instruction + "\n" + json.dumps(TOOL_ARGUMENTS, separators=(",", ":"))}],
                "tools": [{"type": "function", "name": TOOL_NAME, "description": "Fake no-op diagnostic probe. Does not search or execute anything.", "parameters": TOOL_ARGUMENT_SCHEMA, "strict": True}],
                "tool_choice": {"type": "function", "name": TOOL_NAME},
                "parallel_tool_calls": False,
                "max_output_tokens": 256,
            }
        else:
            tool_body = {
                "model": model,
                "messages": [{"role": "user", "content": probe_instruction + "\n" + json.dumps(TOOL_ARGUMENTS, separators=(",", ":"))}],
                "tools": [{"type": "function", "function": {"name": TOOL_NAME, "description": "Fake no-op diagnostic probe. Does not search or execute anything.", "parameters": TOOL_ARGUMENT_SCHEMA, "strict": True}}],
                "tool_choice": {"type": "function", "function": {"name": TOOL_NAME}},
                "parallel_tool_calls": False,
                "max_tokens": 256,
            }
        tool_status, tool_headers, tool_bytes, tool_transport_error, tool_elapsed = send_json_request(endpoint, tool_body, headers)
        tool_request_id = response_id(tool_headers)
        if tool_transport_error:
            tool_result = "transport_error"
            tool_safe_message = scrub(tool_transport_error, secrets, prompt)
        elif tool_status is None:
            tool_result = "no_http_response"
        elif tool_status < 200 or tool_status >= 300:
            tool_result = classify_http(tool_status)
            tool_error_code, tool_safe_message = extract_safe_error(tool_bytes, secrets, prompt)
        elif len(tool_bytes) > MAX_RESPONSE_BYTES:
            tool_result = "oversized_response"
            tool_safe_message = f"Response exceeded the {MAX_RESPONSE_BYTES}-byte limit."
        else:
            tool_result, tool_shape = parse_provider_tool_call(tool_bytes.decode("utf-8", errors="replace"), api_format)

    print("\n=== Diagnostic ===")
    print(f"Endpoint: POST {safe_base}{suffix}")
    print(f"Model: {model}")
    print(f"API format: {api_format}")
    print(f"Custom header names: {', '.join(name for name, _ in custom_headers) or '(none)'}")
    print(f"API key supplied: {'yes' if api_key else 'no'} (value hidden)")
    print(f"HTTP status: {status if status is not None else 'no response'}")
    print(f"Elapsed: {elapsed:.2f}s (app deadline: {TIMEOUT_SECONDS}s)")
    print(f"Provider request ID: {request_id}")
    print(f"Content-Type: {content_type}")
    print(f"Result: {result}")
    if safe_error_code:
        print(f"Provider error code: {safe_error_code}")
    if shape:
        print("Response shape facts: " + json.dumps(shape, ensure_ascii=False, sort_keys=True))
    if fields:
        print("Intent validation failures (field names only):")
        for issue in fields:
            print(f"  - {issue}")
    if normalizations:
        print("Compatibility normalizations: " + "; ".join(normalizations))
    if safe_message:
        print("Provider/transport detail (redacted): " + safe_message.replace("\n", " "))
    print("Next step: " + advice(result, status, fields))
    if tool_result != "not_run":
        print("\nTool-call compatibility probe (fake no-op; nothing executed):")
        print(f"  HTTP status: {tool_status if tool_status is not None else 'no response'}")
        print(f"  Elapsed: {tool_elapsed:.2f}s")
        print(f"  Provider request ID: {tool_request_id}")
        print(f"  Result: {tool_result}")
        if tool_error_code:
            print(f"  Provider error code: {tool_error_code}")
        if tool_shape:
            print("  Safe facts: " + json.dumps(tool_shape, ensure_ascii=False, sort_keys=True))
        if tool_safe_message:
            print("  Provider/transport detail (redacted): " + tool_safe_message.replace("\n", " "))
        print("  Next step: " + advice(tool_result, tool_status, [], tool_probe=True))
    else:
        print("\nTool-call compatibility probe not run because the intent check failed.")

    print("\n=== SAFE SUMMARY TO SEND BACK ===")
    print(f"format={api_format}; model={model}; endpoint_host={host_label}; endpoint_path={parsed_base.path or '/'}")
    print(f"http_status={status if status is not None else 'none'}; result={result}; elapsed_seconds={elapsed:.2f}; request_id={request_id}")
    print(f"custom_header_names={','.join(name for name, _ in custom_headers) or 'none'}; api_key_supplied={'yes' if api_key else 'no'}")
    if safe_error_code:
        print(f"provider_error_code={safe_error_code}")
    if fields:
        print("field_failures=" + " | ".join(fields))
    if normalizations:
        print("normalizations=" + " | ".join(normalizations))
    if shape:
        print("response_shape=" + json.dumps(shape, ensure_ascii=False, sort_keys=True))
    if safe_message:
        print("redacted_detail=" + safe_message.replace("\n", " "))
    print(f"tool_probe_result={tool_result}; tool_probe_status={tool_status if tool_status is not None else 'none'}; tool_probe_elapsed_seconds={tool_elapsed:.2f}; tool_probe_request_id={tool_request_id}")
    if tool_error_code:
        print(f"tool_probe_error_code={tool_error_code}")
    if tool_shape:
        print("tool_probe_facts=" + json.dumps(tool_shape, ensure_ascii=False, sort_keys=True))
    if tool_safe_message:
        print("tool_probe_redacted_detail=" + tool_safe_message.replace("\n", " "))
    print("(This summary excludes the API key, custom header values, prompt, and raw response bodies.)")
    return 0 if result == "completed" and tool_result == "tool_call_completed" else 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (KeyboardInterrupt, EOFError):
        print("\nCancelled. No diagnostic report generated.", file=sys.stderr)
        raise SystemExit(130)
    except Exception as error:
        print(f"Input/setup error: {error}", file=sys.stderr)
        raise SystemExit(2)
