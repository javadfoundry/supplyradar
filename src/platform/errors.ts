/** Typed domain errors (ARCHITECTURE §7.1). `code` keys the Persian message dictionary. */
export type ErrorCode =
  | "not_found"
  | "forbidden"
  | "conflict"
  | "validation_failed"
  | "connector_blocked"
  | "rate_limited"
  | "external_failure";

export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFound extends DomainError {
  constructor(message = "Not found", details?: Record<string, unknown>) {
    super("not_found", message, details);
  }
}
export class Forbidden extends DomainError {
  constructor(message = "Forbidden", details?: Record<string, unknown>) {
    super("forbidden", message, details);
  }
}
export class Conflict extends DomainError {
  constructor(message = "Conflict", details?: Record<string, unknown>) {
    super("conflict", message, details);
  }
}
export class ValidationFailed extends DomainError {
  constructor(message = "Validation failed", details?: Record<string, unknown>) {
    super("validation_failed", message, details);
  }
}
export class ConnectorBlocked extends DomainError {
  constructor(message = "Connector blocked by policy", details?: Record<string, unknown>) {
    super("connector_blocked", message, details);
  }
}
export class RateLimited extends DomainError {
  constructor(
    message = "Rate limited",
    readonly retryAfterMs?: number,
  ) {
    super("rate_limited", message);
  }
}
export class ExternalFailure extends DomainError {
  constructor(message = "External service failure", details?: Record<string, unknown>) {
    super("external_failure", message, details);
  }
}

/** Worker error classes: map to pg-boss retry vs fail (JOB-QUEUE.md). */
export class RetryableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RetryableError";
  }
}
export class PermanentError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PermanentError";
  }
}

/** Server Action result envelope. */
export type Result<T> =
  { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } };

export function toErrorResult(
  e: unknown,
): { ok: false; error: { code: ErrorCode; message: string } } | null {
  return e instanceof DomainError
    ? { ok: false, error: { code: e.code, message: e.message } }
    : null;
}
