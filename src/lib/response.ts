import { NextResponse } from 'next/server'

// ─── Canonical response shape ─────────────────────────────────────────────────

export interface ApiOk<T> {
  success: true
  data: T
  message?: string
}

export interface ApiError {
  success: false
  error: string | string[]
  code?: string
}

export type ApiResult<T> = ApiOk<T> | ApiError

// ─── Factory helpers ──────────────────────────────────────────────────────────

/** 200 OK with typed data payload. */
export function ok<T>(data: T, message?: string, status = 200): NextResponse<ApiOk<T>> {
  return NextResponse.json<ApiOk<T>>({ success: true, data, message }, { status })
}

/** 201 Created. */
export function created<T>(data: T, message?: string): NextResponse<ApiOk<T>> {
  return ok(data, message, 201)
}

/** 400 Bad Request — single error string or an array of validation errors. */
export function badRequest(error: string | string[], code?: string): NextResponse<ApiError> {
  return NextResponse.json<ApiError>({ success: false, error, code }, { status: 400 })
}

/** 401 Unauthorized. */
export function unauthorized(error = 'Authentication required'): NextResponse<ApiError> {
  return NextResponse.json<ApiError>(
    { success: false, error, code: 'UNAUTHORIZED' },
    { status: 401 }
  )
}

/** 403 Forbidden. */
export function forbidden(error = 'Access denied'): NextResponse<ApiError> {
  return NextResponse.json<ApiError>(
    { success: false, error, code: 'FORBIDDEN' },
    { status: 403 }
  )
}

/** 404 Not Found. */
export function notFound(error = 'Resource not found'): NextResponse<ApiError> {
  return NextResponse.json<ApiError>(
    { success: false, error, code: 'NOT_FOUND' },
    { status: 404 }
  )
}

/** 422 Unprocessable Entity — semantic validation failure. */
export function unprocessable(error: string | string[]): NextResponse<ApiError> {
  return NextResponse.json<ApiError>(
    { success: false, error, code: 'UNPROCESSABLE' },
    { status: 422 }
  )
}

/** 500 Internal Server Error. */
export function serverError(error: string, code = 'INTERNAL_ERROR'): NextResponse<ApiError> {
  return NextResponse.json<ApiError>({ success: false, error, code }, { status: 500 })
}

/**
 * Convert any caught error into a `serverError` response.
 * Logs the original error to stderr in all environments.
 */
export function fromCaughtError(err: unknown, context?: string): NextResponse<ApiError> {
  const message = err instanceof Error ? err.message : 'An unexpected error occurred'
  const prefix  = context ? `[${context}] ` : ''
  console.error(`${prefix}${message}`, err)
  return serverError(message)
}

// ─── Plain-object response formatters ────────────────────────────────────────
// These return plain JS objects (not NextResponse) and are used to shape the
// `data` payload before passing it to `ok()`, or in non-Next contexts.

export interface SuccessPayload<T> {
  success: true
  data: T
  message?: string
}

export interface ErrorPayload {
  success: false
  error: string
  statusCode: number
}

export interface PaginatedPayload<T> {
  success: true
  data: T[]
  pagination: {
    total:      number
    page:       number
    limit:      number
    totalPages: number
    hasNext:    boolean
    hasPrev:    boolean
  }
}

/** Build a plain success object. Pass this to `ok(successResponse(data))` if needed. */
export function successResponse<T>(data: T, message?: string): SuccessPayload<T> {
  return { success: true, data, ...(message ? { message } : {}) }
}

/** Build a plain error object (for non-HTTP contexts such as logging or queues). */
export function errorResponse(error: Error | string, statusCode = 500): ErrorPayload {
  return {
    success:    false,
    error:      typeof error === 'string' ? error : error.message,
    statusCode,
  }
}

/**
 * Build a paginated response envelope.
 * Use inside a route handler:
 *   return ok(paginatedResponse(rows, total, page, limit))
 */
export function paginatedResponse<T>(
  data: T[],
  total: number,
  page: number,
  limit: number
): PaginatedPayload<T> {
  const totalPages = limit > 0 ? Math.ceil(total / limit) : 0
  return {
    success: true,
    data,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  }
}
