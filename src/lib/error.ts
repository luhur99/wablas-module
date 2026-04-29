/**
 * Canonical error hierarchy for the Wablas module.
 *
 * All custom errors extend `AppError`, which itself extends `Error`.
 * Every class captures a proper stack trace and serialises cleanly to JSON
 * for structured logging.
 *
 * Import errors from here rather than from `wablas.service.ts` in
 * application-layer code (routes, DB queries, utilities).
 */

// ─── Base ─────────────────────────────────────────────────────────────────────

export class AppError extends Error {
  /** Machine-readable error identifier (e.g. 'VALIDATION_ERROR'). */
  readonly code: string
  /** Suggested HTTP status code for this error type. */
  readonly statusCode: number
  /** Arbitrary structured context — safe to log, never include secrets. */
  readonly context: Record<string, unknown>

  constructor(
    message: string,
    code: string,
    statusCode = 500,
    context: Record<string, unknown> = {}
  ) {
    super(message)
    this.name       = this.constructor.name
    this.code       = code
    this.statusCode = statusCode
    this.context    = context

    // Maintain a proper V8 stack trace pointing to the call site
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor)
    }
  }

  toJSON() {
    return {
      name:       this.name,
      message:    this.message,
      code:       this.code,
      statusCode: this.statusCode,
      context:    this.context,
    }
  }

  toString() {
    const ctx = Object.keys(this.context).length
      ? ` | context: ${JSON.stringify(this.context)}`
      : ''
    return `[${this.name}] ${this.code}: ${this.message}${ctx}`
  }
}

// ─── Validation ───────────────────────────────────────────────────────────────

/**
 * Thrown when user-supplied input fails format or constraint checks.
 * Maps to HTTP 400.
 */
export class ValidationError extends AppError {
  /** Individual field-level error messages (when multiple fields fail). */
  readonly fields?: string[]

  constructor(
    message: string,
    context: Record<string, unknown> = {},
    fields?: string[]
  ) {
    super(message, 'VALIDATION_ERROR', 400, context)
    this.fields = fields
  }
}

// ─── Wablas API ───────────────────────────────────────────────────────────────

/**
 * Thrown when a call to the Wablas REST API fails (network error, non-2xx
 * response, or unexpected response shape).
 */
export class WablasApiError extends AppError {
  readonly endpoint?: string
  readonly rawResponse?: unknown

  constructor(
    message: string,
    context: Record<string, unknown> & { endpoint?: string; rawResponse?: unknown } = {}
  ) {
    const { endpoint, rawResponse, ...rest } = context
    super(message, 'WABLAS_API_ERROR', 502, rest)
    this.endpoint    = endpoint
    this.rawResponse = rawResponse
  }
}

// ─── Webhook ──────────────────────────────────────────────────────────────────

/**
 * Thrown when an inbound webhook fails signature verification or has an
 * unrecognised / malformed payload.
 */
export class WebhookError extends AppError {
  readonly userId?: string
  readonly eventType?: string

  constructor(
    message: string,
    context: Record<string, unknown> & { userId?: string; eventType?: string } = {}
  ) {
    const { userId, eventType, ...rest } = context
    super(message, 'WEBHOOK_ERROR', 400, rest)
    this.userId    = userId
    this.eventType = eventType
  }
}

// ─── Authentication ───────────────────────────────────────────────────────────

/** Thrown when a request arrives without valid authentication. Maps to 401. */
export class AuthError extends AppError {
  constructor(message = 'Authentication required', context: Record<string, unknown> = {}) {
    super(message, 'AUTH_ERROR', 401, context)
  }
}

// ─── Configuration ────────────────────────────────────────────────────────────

/** Thrown at startup when required environment variables are missing. */
export class ConfigError extends AppError {
  readonly missingVars: string[]

  constructor(missingVars: string[]) {
    super(
      `Missing required environment variables: ${missingVars.join(', ')}`,
      'CONFIG_ERROR',
      500,
      { missingVars }
    )
    this.missingVars = missingVars
  }
}

// ─── Not found ────────────────────────────────────────────────────────────────

/** Thrown when a requested resource does not exist or is not owned by the caller. */
export class NotFoundError extends AppError {
  constructor(resource: string, context: Record<string, unknown> = {}) {
    super(`${resource} not found`, 'NOT_FOUND', 404, context)
  }
}

// ─── Type guard ───────────────────────────────────────────────────────────────

/** Returns true if `e` is any of the module's custom error types. */
export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError
}

/** Extract a human-readable message from any caught value. */
export function getErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  return 'An unexpected error occurred'
}
