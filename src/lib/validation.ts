import { formatPhone } from '@/lib/utils'
import { ValidationError } from '@/lib/error'
import { MESSAGE_CONSTRAINTS, TIMEZONES } from '@/lib/constants'

// ─── Result type ──────────────────────────────────────────────────────────────

type Ok<T> = { ok: true; value: T }
type Err   = { ok: false; error: string }
type Result<T> = Ok<T> | Err

const ok  = <T>(value: T): Ok<T> => ({ ok: true, value })
const err = (error: string): Err => ({ ok: false, error })

// ─── Individual validators ────────────────────────────────────────────────────

/** Parse and normalise an Indonesian phone number. */
export function validatePhone(raw: unknown, label = 'phone'): Result<string> {
  if (typeof raw !== 'string' || !raw.trim()) {
    return err(`${label} is required`)
  }
  const formatted = formatPhone(raw.trim())
  if (!/^62[0-9]{9,13}$/.test(formatted)) {
    return err(`${label} must be a valid Indonesian number (e.g. 6281234567890)`)
  }
  return ok(formatted)
}

/** Validate that a value is a non-empty string. */
export function validateString(
  raw: unknown,
  label: string,
  opts: { maxLength?: number; minLength?: number } = {}
): Result<string> {
  if (typeof raw !== 'string' || !raw.trim()) {
    return err(`${label} is required and must be a non-empty string`)
  }
  const trimmed = raw.trim()
  if (opts.minLength !== undefined && trimmed.length < opts.minLength) {
    return err(`${label} must be at least ${opts.minLength} characters`)
  }
  if (opts.maxLength !== undefined && trimmed.length > opts.maxLength) {
    return err(`${label} must not exceed ${opts.maxLength} characters`)
  }
  return ok(trimmed)
}

/** Validate that a value is a URL. */
export function validateUrl(raw: unknown, label = 'url'): Result<string> {
  if (typeof raw !== 'string' || !raw.trim()) {
    return err(`${label} is required`)
  }
  try {
    const u = new URL(raw.trim())
    if (!['http:', 'https:'].includes(u.protocol)) {
      return err(`${label} must use http or https`)
    }
    return ok(raw.trim())
  } catch {
    return err(`${label} must be a valid URL`)
  }
}

/** Validate that a value belongs to an allowed set. */
export function validateEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  label: string
): Result<T> {
  if (!allowed.includes(raw as T)) {
    return err(`${label} must be one of: ${allowed.join(', ')}`)
  }
  return ok(raw as T)
}

/** Validate an array of phone numbers; returns normalised list on success. */
export function validatePhoneArray(
  raw: unknown,
  label = 'phones',
  opts: { min?: number; max?: number } = {}
): Result<string[]> {
  if (!Array.isArray(raw) || raw.length === 0) {
    return err(`${label} must be a non-empty array`)
  }
  const min = opts.min ?? 1
  const max = opts.max ?? 500
  if (raw.length < min) return err(`${label} must contain at least ${min} item(s)`)
  if (raw.length > max) return err(`${label} must not exceed ${max} items`)

  const normalised: string[] = []
  for (let i = 0; i < raw.length; i++) {
    const result = validatePhone(raw[i], `${label}[${i}]`)
    if (!result.ok) return result
    normalised.push(result.value)
  }
  return ok(normalised)
}

/** Validate an optional string — returns undefined if absent, error if present but invalid. */
export function validateOptionalString(
  raw: unknown,
  label: string,
  opts: { maxLength?: number } = {}
): Result<string | undefined> {
  if (raw === undefined || raw === null || raw === '') return ok(undefined)
  return validateString(raw, label, opts)
}

/** Validate a date string in YYYY-MM-DD format. */
export function validateDate(raw: unknown, label = 'date'): Result<string> {
  if (typeof raw !== 'string' || !raw.trim()) {
    return err(`${label} is required`)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return err(`${label} must be in YYYY-MM-DD format`)
  }
  const [, mm, dd] = raw.trim().split('-').map(Number)
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return err(`${label} contains an invalid month or day`)
  }
  return ok(raw.trim())
}

/** Validate a time string in HH:mm or HH:mm:ss format. */
export function validateTime(raw: unknown, label = 'time'): Result<string> {
  if (typeof raw !== 'string' || !raw.trim()) {
    return err(`${label} is required`)
  }
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(raw.trim())) {
    return err(`${label} must be in HH:mm or HH:mm:ss format`)
  }
  const [h, m] = raw.trim().split(':').map(Number)
  if (h > 23 || m > 59) {
    return err(`${label} contains an invalid hour or minute value`)
  }
  return ok(raw.trim())
}

/** Validate an IANA timezone identifier (e.g. 'Asia/Jakarta'). */
export function validateTimezone(raw: unknown, label = 'timezone'): Result<string> {
  if (typeof raw !== 'string' || !raw.trim()) {
    return err(`${label} is required`)
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: raw.trim() })
    return ok(raw.trim())
  } catch {
    return err(`${label} must be a valid IANA timezone (e.g. 'Asia/Jakarta')`)
  }
}

// ─── Bulk field validator ─────────────────────────────────────────────────────

type FieldSpec =
  | { type: 'string';   label: string; opts?: { minLength?: number; maxLength?: number }; optional?: boolean }
  | { type: 'url';      label: string; optional?: boolean }
  | { type: 'phone';    label: string }
  | { type: 'phones';   label: string; opts?: { min?: number; max?: number } }
  | { type: 'enum';     label: string; allowed: readonly string[] }
  | { type: 'date';     label: string; optional?: boolean }
  | { type: 'time';     label: string; optional?: boolean }
  | { type: 'timezone'; label: string; optional?: boolean }

type FieldKey = string

/**
 * Validate a parsed JSON body against a field specification map.
 * Returns either the validated values or an array of error strings.
 *
 * @example
 * ```ts
 * const result = validateBody(body, {
 *   phone:   { type: 'phone',  label: 'phone' },
 *   message: { type: 'string', label: 'message', opts: { maxLength: 4096 } },
 *   ref_id:  { type: 'string', label: 'ref_id', optional: true },
 * })
 * ```
 */
export function validateBody(
  body: Record<string, unknown>,
  spec: Record<FieldKey, FieldSpec>
): { ok: true; values: Record<FieldKey, unknown> } | { ok: false; errors: string[] } {
  const values: Record<FieldKey, unknown> = {}
  const errors: string[] = []

  for (const [key, field] of Object.entries(spec)) {
    const raw = body[key]

    let result: Result<unknown>

    switch (field.type) {
      case 'string':
        result = field.optional
          ? validateOptionalString(raw, field.label, field.opts)
          : validateString(raw, field.label, field.opts)
        break
      case 'url':
        result = field.optional && (raw === undefined || raw === null || raw === '')
          ? ok(undefined)
          : validateUrl(raw, field.label)
        break
      case 'phone':
        result = validatePhone(raw, field.label)
        break
      case 'phones':
        result = validatePhoneArray(raw, field.label, field.opts)
        break
      case 'enum':
        result = validateEnum(raw, field.allowed, field.label)
        break
      case 'date':
        result = field.optional && (raw === undefined || raw === null || raw === '')
          ? ok(undefined)
          : validateDate(raw, field.label)
        break
      case 'time':
        result = field.optional && (raw === undefined || raw === null || raw === '')
          ? ok(undefined)
          : validateTime(raw, field.label)
        break
      case 'timezone':
        result = field.optional && (raw === undefined || raw === null || raw === '')
          ? ok(undefined)
          : validateTimezone(raw, field.label)
        break
    }

    if (result.ok) {
      values[key] = result.value
    } else {
      errors.push(result.error)
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, values }
}

// ─── Throw-based validators ───────────────────────────────────────────────────
// These complement the Result-style validators above.  They are designed for
// use in route handlers where you want to throw immediately on the first
// invalid field rather than collect all errors.

/**
 * Validate and normalise an Indonesian phone number.
 * Accepts 08xx or 628xx format; returns the 628xx normalised form.
 * Throws `ValidationError` on failure.
 */
export function validatePhoneNumber(phone: string): string {
  const result = validatePhone(phone, 'phone')
  if (!result.ok) {
    throw new ValidationError(result.error, { received: phone })
  }
  return result.value
}

/**
 * Validate a WhatsApp message body.
 * Enforces character length limits and rejects null bytes.
 * Throws `ValidationError` on failure.
 */
export function validateMessage(
  message: string,
  opts: { maxLength?: number } = {}
): string {
  const max = opts.maxLength ?? MESSAGE_CONSTRAINTS.MAX_TEXT_LENGTH
  const min = MESSAGE_CONSTRAINTS.MIN_TEXT_LENGTH

  if (typeof message !== 'string' || !message.trim()) {
    throw new ValidationError('message is required and must be a non-empty string')
  }
  const trimmed = message.trim()
  if (trimmed.length < min) {
    throw new ValidationError(`message must be at least ${min} character(s)`)
  }
  if (trimmed.length > max) {
    throw new ValidationError(
      `message must not exceed ${max} characters (received ${trimmed.length})`
    )
  }
  // Reject null bytes — they can cause issues in downstream systems
  if (trimmed.includes('\0')) {
    throw new ValidationError('message must not contain null bytes')
  }
  return trimmed
}

/**
 * Validate date, time, and timezone for a scheduled message.
 * Accepts YYYY-MM-DD dates, HH:mm or HH:mm:ss times, and any timezone from
 * the TIMEZONES constant list.
 * Throws `ValidationError` on the first failing field.
 */
export function validateDateTime(
  date: string,
  time: string,
  timezone: string
): { date: string; time: string; timezone: string } {
  // Date
  const dateResult = validateDate(date, 'date')
  if (!dateResult.ok) throw new ValidationError(dateResult.error, { received: date })

  // Time
  const timeResult = validateTime(time, 'time')
  if (!timeResult.ok) throw new ValidationError(timeResult.error, { received: time })

  // Timezone — check against our curated list first, then fall back to Intl
  const normalTz = timezone?.trim()
  if (!normalTz) throw new ValidationError('timezone is required')

  const inAllowList = (TIMEZONES as readonly string[]).includes(normalTz)
  if (!inAllowList) {
    // Accept any Intl-valid timezone even if not in our curated list,
    // but emit a warning so operators notice unusual values
    const tzResult = validateTimezone(normalTz, 'timezone')
    if (!tzResult.ok) {
      throw new ValidationError(
        `timezone "${normalTz}" is not a valid IANA timezone. ` +
        `Common options: ${TIMEZONES.slice(0, 5).join(', ')}, ...`
      )
    }
  }

  return { date: dateResult.value, time: timeResult.value, timezone: normalTz }
}

/**
 * Validate a media URL for use with Wablas media-message endpoints.
 * Enforces https:// scheme and checks the file extension against supported types.
 * Note: actual file-size and accessibility checks happen server-side at Wablas.
 * Throws `ValidationError` on failure.
 */
export function validateMediaUrl(url: string): string {
  if (typeof url !== 'string' || !url.trim()) {
    throw new ValidationError('media_url is required')
  }

  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    throw new ValidationError('media_url must be a valid URL', { received: url })
  }

  if (parsed.protocol !== 'https:') {
    throw new ValidationError(
      'media_url must use https:// — Wablas only fetches media over a secure connection',
      { received: url }
    )
  }

  const pathname  = parsed.pathname.toLowerCase()
  const allExts   = [
    '.jpg', '.jpeg', '.png', '.webp', '.gif',               // image
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', // document
    '.mp4', '.3gp', '.avi',                                  // video
    '.mp3', '.ogg', '.m4a', '.wav', '.aac',                  // audio
  ]
  const hasKnownExt = allExts.some((ext) => pathname.endsWith(ext))
  if (!hasKnownExt) {
    throw new ValidationError(
      'media_url must point to a supported media file ' +
      '(image: jpg/png/webp, document: pdf/doc/xlsx, video: mp4, audio: mp3/ogg)',
      { received: url }
    )
  }

  return url.trim()
}
