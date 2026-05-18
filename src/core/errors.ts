/**
 * Base error for everything thrown by the SDK. All other SDK errors extend it,
 * so consumers can rely on a single `instanceof MaisonError` check at the boundary.
 */
export class MaisonError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MaisonError";
  }
}

/** The request never reached the server (DNS, offline, abort, etc.). */
export class MaisonNetworkError extends MaisonError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MaisonNetworkError";
  }
}

/** Request timed out (configured `timeoutMs`). */
export class MaisonTimeoutError extends MaisonNetworkError {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`Request timed out after ${timeoutMs}ms`);
    this.name = "MaisonTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

/**
 * The server returned a non-2xx response. `body` is the parsed JSON if the
 * response was JSON, otherwise the raw text, otherwise `null`.
 */
export class MaisonApiError extends MaisonError {
  readonly status: number;
  readonly body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "MaisonApiError";
    this.status = status;
    this.body = body;
  }
}

/** A specific helper for 404 — distinguishes "tenant not found" or "session not found" from generic 4xx. */
export class MaisonNotFoundError extends MaisonApiError {
  constructor(message: string, body: unknown) {
    super(message, 404, body);
    this.name = "MaisonNotFoundError";
  }
}

/** A specific helper for 400 — request payload didn't pass server validation. */
export class MaisonValidationError extends MaisonApiError {
  constructor(message: string, body: unknown) {
    super(message, 400, body);
    this.name = "MaisonValidationError";
  }
}

/** A specific helper for 403 — tenant inactive, feature disabled, etc. */
export class MaisonForbiddenError extends MaisonApiError {
  constructor(message: string, body: unknown) {
    super(message, 403, body);
    this.name = "MaisonForbiddenError";
  }
}

export function isMaisonError(value: unknown): value is MaisonError {
  return value instanceof MaisonError;
}
