import {
  AiJsonValue,
  AiProviderCapabilities,
  RuntimeSchema,
  ValidationIssue,
  ValidationResult,
} from './types';

// Model IDs are JSON values, never URL components. Use the same test at setup and dispatch.
export function isAiModelId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(value);
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        // Lone surrogates are encoded as the three-byte replacement character by UTF-8 encoders.
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
}

export interface JsonValidationLimits {
  maxDepth?: number;
  maxNodes?: number;
  maxStringBytes?: number;
  maxTotalBytes?: number;
  maxArrayLength?: number;
  maxObjectKeys?: number;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

/** Validate untrusted input as bounded JSON data without coercion or invoking custom prototypes. */
export function validateJsonValue(
  input: unknown,
  limits: JsonValidationLimits = {}
): ValidationResult<AiJsonValue> {
  const maxDepth = limits.maxDepth ?? 10;
  const maxNodes = limits.maxNodes ?? 2_000;
  const maxStringBytes = limits.maxStringBytes ?? 32_768;
  const maxTotalBytes = limits.maxTotalBytes ?? 2_000_000;
  const maxArrayLength = limits.maxArrayLength ?? 1_000;
  const maxObjectKeys = limits.maxObjectKeys ?? 1_000;
  const issues: ValidationIssue[] = [];
  let nodes = 0;
  let totalBytes = 0;
  const charge = (bytes: number, path: string): boolean => {
    totalBytes += bytes;
    if (totalBytes <= maxTotalBytes) return true;
    issues.push({ path, code: 'too_large', message: 'JSON value exceeds the total byte budget' });
    return false;
  };

  const visit = (value: unknown, path: string, depth: number): AiJsonValue | undefined => {
    nodes++;
    if (nodes > maxNodes) {
      issues.push({ path, code: 'too_large', message: 'JSON value has too many nodes' });
      return undefined;
    }
    if (depth > maxDepth) {
      issues.push({ path, code: 'too_large', message: 'JSON value is nested too deeply' });
      return undefined;
    }
    if (!charge(1, path)) return undefined;
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const stringBytes = utf8ByteLength(value);
      if (stringBytes > maxStringBytes) {
        issues.push({ path, code: 'too_large', message: 'String exceeds the allowed size' });
        return undefined;
      }
      if (!charge(stringBytes, path)) return undefined;
      return value;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        issues.push({ path, code: 'invalid_value', message: 'Number must be finite' });
        return undefined;
      }
      if (!charge(String(value).length, path)) return undefined;
      return value;
    }
    if (Array.isArray(value)) {
      if (value.length > maxArrayLength || Object.getOwnPropertySymbols(value).length > 0) {
        issues.push({ path, code: 'too_large', message: 'Array exceeds the allowed shape or length' });
        return undefined;
      }
      const ownKeys = Object.keys(value);
      if (
        ownKeys.length !== value.length ||
        ownKeys.some((key) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)
      ) {
        issues.push({ path, code: 'invalid_value', message: 'Array must be dense and contain only indexed values' });
        return undefined;
      }
      const result: AiJsonValue[] = [];
      for (let i = 0; i < value.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
        if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) {
          issues.push({ path: `${path}[${i}]`, code: 'invalid_value', message: 'Array accessors are not allowed' });
          continue;
        }
        const item = visit(descriptor.value, `${path}[${i}]`, depth + 1);
        if (item === undefined) continue;
        result.push(item);
      }
      return result;
    }
    if (!isPlainRecord(value)) {
      issues.push({ path, code: 'type', message: 'Expected plain JSON data' });
      return undefined;
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      issues.push({ path, code: 'invalid_value', message: 'Symbol keys are not allowed' });
      return undefined;
    }
    const keys = Object.keys(value);
    if (keys.length > maxObjectKeys) {
      issues.push({ path, code: 'too_large', message: 'Object exceeds the allowed key count' });
      return undefined;
    }
    const result: Record<string, AiJsonValue> = {};
    for (const key of keys) {
      if (!charge(utf8ByteLength(key), path)) continue;
      if (FORBIDDEN_KEYS.has(key)) {
        issues.push({ path: path ? `${path}.${key}` : key, code: 'invalid_value', message: 'Unsafe object key' });
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) {
        issues.push({
          path: path ? `${path}.${key}` : key,
          code: 'invalid_value',
          message: 'Object accessors are not allowed',
        });
        continue;
      }
      const child = visit(descriptor.value, path ? `${path}.${key}` : key, depth + 1);
      if (child !== undefined) result[key] = child;
    }
    return result;
  };

  let value: AiJsonValue | undefined;
  try {
    value = visit(input, '', 0);
  } catch {
    issues.push({ path: '', code: 'invalid_value', message: 'JSON value could not be safely inspected' });
  }
  if (issues.length || value === undefined) return { ok: false, issues };
  return { ok: true, value };
}

export function makeRuntimeSchema<T>(
  id: string,
  version: number,
  parse: (input: unknown) => ValidationResult<T>,
  jsonSchema?: Readonly<Record<string, unknown>>
): RuntimeSchema<T> {
  return Object.freeze({ id, version, parse, ...(jsonSchema ? { jsonSchema } : {}) });
}

export function normalizeProviderCapabilities(input: unknown): AiProviderCapabilities | undefined {
  const inspected = validateJsonValue(input, { maxDepth: 4, maxNodes: 32, maxTotalBytes: 2_048, maxArrayLength: 8, maxObjectKeys: 16 });
  if (!inspected.ok || !isPlainRecord(inspected.value)) return undefined;
  const safe = inspected.value;
  if (
    typeof safe.structuredOutput !== 'boolean' ||
    typeof safe.proposedToolCalls !== 'boolean' ||
    typeof safe.abortSignal !== 'boolean' ||
    !Number.isSafeInteger(safe.maxInputBytes) || (safe.maxInputBytes as number) < 1 || (safe.maxInputBytes as number) > 2_000_000 ||
    !Number.isSafeInteger(safe.maxOutputBytes) || (safe.maxOutputBytes as number) < 1 || (safe.maxOutputBytes as number) > 2_000_000 ||
    !Array.isArray(safe.modalities) || safe.modalities.length < 1 || safe.modalities.length > 3
  ) return undefined;
  const supported = new Set(['text', 'image', 'audio']);
  const modalities = safe.modalities as unknown[];
  if (
    modalities.some((modality) => typeof modality !== 'string' || !supported.has(modality)) ||
    new Set(modalities).size !== modalities.length ||
    !modalities.includes('text')
  ) return undefined;
  return Object.freeze({
    structuredOutput: safe.structuredOutput,
    proposedToolCalls: safe.proposedToolCalls,
    abortSignal: safe.abortSignal,
    maxInputBytes: safe.maxInputBytes as number,
    maxOutputBytes: safe.maxOutputBytes as number,
    modalities: Object.freeze([...modalities]) as AiProviderCapabilities['modalities'],
  });
}

export function issue(
  path: string,
  code: ValidationIssue['code'],
  message: string
): ValidationIssue {
  return { path, code, message };
}
