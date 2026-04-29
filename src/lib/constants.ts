// ─── Message types ────────────────────────────────────────────────────────────

export const MESSAGE_TYPES = [
  'text',
  'image',
  'document',
  'video',
  'audio',
  'location',
  'list',
] as const

export type MessageType = typeof MESSAGE_TYPES[number]

// ─── Message statuses ─────────────────────────────────────────────────────────

export const MESSAGE_STATUSES = [
  'pending',
  'sent',
  'delivered',
  'read',
  'failed',
] as const

export type MessageStatus = typeof MESSAGE_STATUSES[number]

// ─── Schedule statuses ────────────────────────────────────────────────────────

export const SCHEDULE_STATUSES = [
  'new',
  'sent',
  'canceled',
  'failed',
] as const

export type ScheduleStatus = typeof SCHEDULE_STATUSES[number]

// ─── Contact statuses ─────────────────────────────────────────────────────────

export const CONTACT_STATUSES = [
  'new',
  'active',
  'inactive',
  'blacklisted',
] as const

export type ContactStatus = typeof CONTACT_STATUSES[number]

// ─── HTTP error codes ─────────────────────────────────────────────────────────

export const ERROR_CODES = {
  BAD_REQUEST:         400,
  UNAUTHORIZED:        401,
  FORBIDDEN:           403,
  NOT_FOUND:           404,
  METHOD_NOT_ALLOWED:  405,
  CONFLICT:            409,
  UNPROCESSABLE:       422,
  TOO_MANY_REQUESTS:   429,
  SERVER_ERROR:        500,
  BAD_GATEWAY:         502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT:     504,
} as const

export type ErrorCode = typeof ERROR_CODES[keyof typeof ERROR_CODES]

// ─── Timeout values (milliseconds) ───────────────────────────────────────────

export const TIMEOUT_VALUES = {
  /** Default HTTP timeout for single Wablas API requests. */
  WABLAS_REQUEST_MS:     15_000,
  /** Maximum time allowed for the webhook handler to respond (Wablas SLA). */
  WEBHOOK_HANDLER_MS:     5_000,
  /** Supabase DB query timeout. */
  DB_QUERY_MS:           10_000,
  /** Total timeout budget for a bulk-send job. */
  BULK_SEND_TIMEOUT_MS:  60_000,
  /** Base delay for the first retry backoff interval. */
  RETRY_BACKOFF_BASE_MS:  1_000,
  /** Maximum backoff delay before giving up. */
  RETRY_MAX_DELAY_MS:    10_000,
} as const

export type TimeoutKey = keyof typeof TIMEOUT_VALUES

// ─── Media constraints ────────────────────────────────────────────────────────

export const MEDIA_CONSTRAINTS = {
  /** Maximum media file size Wablas accepts (bytes). */
  MAX_FILE_SIZE_BYTES: 16 * 1024 * 1024,   // 16 MB
  ALLOWED_IMAGE_EXTS:  ['.jpg', '.jpeg', '.png', '.webp', '.gif'] as const,
  ALLOWED_DOC_EXTS:    ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'] as const,
  ALLOWED_VIDEO_EXTS:  ['.mp4', '.3gp', '.avi'] as const,
  ALLOWED_AUDIO_EXTS:  ['.mp3', '.ogg', '.m4a', '.wav', '.aac'] as const,
} as const

// ─── Message constraints ──────────────────────────────────────────────────────

export const MESSAGE_CONSTRAINTS = {
  /** Wablas enforces a 4096-character limit on text messages. */
  MAX_TEXT_LENGTH:    4096,
  MIN_TEXT_LENGTH:    1,
  /** Maximum caption length for media messages. */
  MAX_CAPTION_LENGTH: 1024,
} as const

// ─── Valid IANA timezones ─────────────────────────────────────────────────────
// Ordered: Indonesian first (primary use-case), then regional, then global.

export const TIMEZONES = [
  // Indonesia
  'Asia/Jakarta',    // WIB  UTC+7 — West Indonesia (Java, Sumatra, Kalimantan West/Central)
  'Asia/Makassar',   // WITA UTC+8 — Central Indonesia (Bali, NTB, NTT, Kalimantan East/South)
  'Asia/Jayapura',   // WIT  UTC+9 — East Indonesia (Maluku, Papua)
  // Southeast Asia
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Bangkok',
  'Asia/Manila',
  'Asia/Ho_Chi_Minh',
  'Asia/Phnom_Penh',
  'Asia/Yangon',
  'Asia/Dhaka',
  // East Asia
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Seoul',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  // South Asia
  'Asia/Kolkata',
  'Asia/Karachi',
  'Asia/Colombo',
  // Middle East
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Kuwait',
  'Asia/Baghdad',
  // Africa
  'Africa/Cairo',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  // Europe
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Rome',
  'Europe/Madrid',
  'Europe/Moscow',
  'Europe/Istanbul',
  // Americas
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires',
  'America/Mexico_City',
  'America/Toronto',
  // Oceania
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Perth',
  'Pacific/Auckland',
  'Pacific/Auckland',
  // UTC
  'UTC',
] as const

export type Timezone = typeof TIMEZONES[number]
