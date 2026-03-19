export type ServiceErrorCode =
  | "config"
  | "validation"
  | "policy"
  | "upstream-auth"
  | "upstream-rate-limit"
  | "upstream-temporary"
  | "upstream-unknown";

export interface ServiceErrorOptions {
  readonly metadata?: Record<string, unknown>;
  readonly retryable?: boolean;
  readonly cause?: unknown;
}

export class ServiceError extends Error {
  public readonly code: ServiceErrorCode;
  public readonly metadata: Record<string, unknown>;
  public readonly retryable: boolean;

  public constructor(
    code: ServiceErrorCode,
    message: string,
    options: ServiceErrorOptions = {},
  ) {
    super(message, options.cause instanceof Error ? { cause: options.cause } : undefined);
    this.name = "ServiceError";
    this.code = code;
    this.metadata = options.metadata ?? {};
    this.retryable = options.retryable ?? false;
  }
}

export function isServiceError(value: unknown): value is ServiceError {
  return value instanceof ServiceError;
}

export function toServiceError(
  value: unknown,
  fallbackMessage = "Unexpected runtime error",
): ServiceError {
  if (isServiceError(value)) {
    return value;
  }

  if (value instanceof Error) {
    return new ServiceError("upstream-unknown", value.message || fallbackMessage, {
      cause: value,
    });
  }

  return new ServiceError("upstream-unknown", fallbackMessage, {
    metadata: { value: String(value) },
  });
}

const SENSITIVE_KEY_PATTERN =
  /secret|token|authorization|signature|oauth|app[_-]?key|consumer[_-]?key|credential/i;

function sanitizeValue(
  value: unknown,
  seen: WeakSet<object>,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, seen));
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  if (seen.has(value)) {
    return "[circular]";
  }

  seen.add(value);
  const output: Record<string, unknown> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = "[redacted]";
      continue;
    }

    output[key] = sanitizeValue(rawValue, seen);
  }

  return output;
}

export function sanitizeErrorMetadata(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") {
    return {};
  }

  return sanitizeValue(value, new WeakSet<object>()) as Record<string, unknown>;
}
