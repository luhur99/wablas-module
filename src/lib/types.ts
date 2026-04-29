/**
 * @file src/lib/types.ts
 *
 * Application-layer TypeScript types for the Wablas integration module.
 *
 * Design principle
 * ────────────────
 * These types describe what the *application* passes to the service layer and
 * what it receives back.  They are intentionally distinct from the raw Wablas
 * wire types in `src/types/wablas.ts`:
 *   - No `any`.
 *   - Every status / event is a literal-union constant — no magic strings.
 *   - Response wrappers use a discriminated union so callers can narrow with a
 *     simple `if (res.success)` check.
 *   - Webhook events are a tagged discriminated union, safe for exhaustive
 *     `switch` statements.
 *
 * Import pattern
 * ──────────────
 * ```ts
 * import type { SendMessageRequest, WablasResponse, ParsedWebhookEvent } from '@/lib/types'
 * ```
 */

import type {
  WablasListSection,
  WablasAgent,
  WablasDevice,
  WablasServer,
  WablasPhoneCheckResult,
  WablasContactGroup,
  WablasScheduleRecord,
  WablasMessageRecord,
  WablasRealtimeReport,
  WablasSentMessageData,
} from '@/types/wablas'

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 1 — DATA TYPES  (primitive status / kind constants)
// ─────────────────────────────────────────────────────────────────────────────

/** Lifecycle status of a message tracked in the local database. */
export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed'

/**
 * Media / content type of a WhatsApp message.
 * `list` refers to interactive list messages (menu-style).
 */
export type MessageType =
  | 'text'
  | 'image'
  | 'document'
  | 'video'
  | 'audio'
  | 'location'
  | 'list'
  | 'contact'
  | 'sticker'
  | 'list_reply'
  | 'button_reply'

/** Whether a message was sent by us or received from a contact. */
export type MessageDirection = 'inbound' | 'outbound'

/**
 * Lifecycle status of a scheduled message as returned by the Wablas API.
 * Note: Wablas uses `new` (not `pending`) and `canceled` (single l) internally.
 */
export type ScheduleStatus = 'new' | 'sent' | 'canceled' | 'failed'

/** Availability status of a helpdesk agent. */
export type AgentStatus = 'active' | 'inactive'

/** Connection status of the WhatsApp device. */
export type DeviceStatus = 'connected' | 'disconnected' | 'pending'

/** Health status of a Wablas server. */
export type ServerStatus = 'online' | 'offline' | 'maintenance'

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 2 — CONFIG TYPES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Immutable configuration passed to `WablasService` at construction time.
 *
 * @example
 * ```ts
 * const config: WablasConfig = {
 *   token: process.env.WABLAS_TOKEN!,
 *   secretKey: process.env.WABLAS_SECRET_KEY!,
 *   baseURL: 'https://console.wablas.com',
 * }
 * const service = new WablasService(config.token, config.secretKey, config)
 * ```
 */
export interface WablasConfig {
  /** Wablas API token (Authorization header value). */
  readonly token: string
  /** HMAC-SHA256 secret for webhook signature verification. */
  readonly secretKey: string
  /** Base URL of the Wablas API. Defaults to `https://console.wablas.com`. */
  readonly baseURL?: string
  /** Request timeout in milliseconds. Defaults to `30 000`. */
  readonly timeout?: number
  /** Maximum number of automatic retries on transient failures. Defaults to `3`. */
  readonly maxRetries?: number
  /** Suppress all request/response console logs. Defaults to `false`. */
  readonly silent?: boolean
}

/**
 * Runtime options that adjust service behaviour after construction.
 * All fields are optional overrides of `WablasConfig`.
 */
export interface WablasOptions {
  /** Override the request timeout for a single call (milliseconds). */
  timeout?: number
  /** Override the maximum retries for a single call. */
  maxRetries?: number
}

/**
 * Per-request send options applied to most messaging operations.
 *
 * @example
 * ```ts
 * const opts: SendOptions = { isSpintax: true, priority: true, retryCount: 2 }
 * await service.sendMessage('6281234567890', '{Hello|Hi}!', opts)
 * ```
 */
export interface SendOptions {
  /**
   * When multiple devices are connected, route the message through a randomly
   * selected one (useful for load balancing).
   */
  isRandomDevice?: boolean
  /**
   * Treat the message body as Spintax — e.g. `{Hello|Hi} {there|buddy}!`
   * Wablas resolves the spins server-side before delivery.
   */
  isSpintax?: boolean
  /**
   * Elevate the message to the high-priority queue so it bypasses the normal
   * send queue and is delivered sooner.
   */
  priority?: boolean
  /**
   * Hide this message record from the Wablas dashboard (stealth mode).
   * Useful for automated / system messages you don't want operators to see.
   */
  secret?: boolean
  /**
   * Number of automatic re-send attempts when the initial delivery fails.
   * Accepted range: 1–3. Wablas ignores values outside this range.
   */
  retryCount?: 1 | 2 | 3
  /**
   * Send to a WhatsApp group rather than a personal number.
   * When `true`, `phone` must be a group JID (e.g. `628xxx-1234567890@g.us`).
   */
  isGroup?: boolean
}

/**
 * Additional options specific to bulk (API V2) broadcast operations.
 * Extends `SendOptions` with per-recipient override capability.
 */
export interface BulkOptions extends SendOptions {
  /**
   * Delay between individual sends in milliseconds.
   * Helps avoid triggering Wablas rate-limit guards on very large batches.
   * Note: enforced client-side, not by the API.
   */
  delayBetweenMs?: number
  /**
   * Maximum recipients per API call.  The service will automatically chunk the
   * list if it exceeds this limit.  Defaults to `100`.
   */
  chunkSize?: number
}

/**
 * Additional options specific to scheduled message operations.
 */
export interface ScheduleOptions extends SendOptions {
  /**
   * IANA timezone identifier for the scheduled date/time.
   * Defaults to `'Asia/Jakarta'` (WIB).
   *
   * @example 'Asia/Makassar' | 'Asia/Jayapura' | 'Asia/Singapore' | 'UTC'
   */
  timezone?: string
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 3 — REQUEST TYPES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Request to send a plain-text WhatsApp message.
 *
 * @example
 * ```ts
 * const req: SendMessageRequest = {
 *   phone: '6281234567890',
 *   message: 'Hello World!',
 *   priority: true,
 * }
 * ```
 */
export interface SendMessageRequest extends SendOptions {
  /** Destination phone number in E.164-like format without `+` (e.g. `6281234567890`). */
  phone: string
  /** Plain text or Spintax message body. */
  message: string
}

/**
 * Request to send an image message.
 *
 * @example
 * ```ts
 * const req: SendImageRequest = {
 *   phone: '6281234567890',
 *   imageUrl: 'https://example.com/promo.jpg',
 *   caption: 'Check out our latest promo!',
 * }
 * ```
 */
export interface SendImageRequest extends SendOptions {
  phone: string
  /** Publicly accessible URL of the image (JPEG, PNG, WEBP). */
  imageUrl: string
  /** Optional caption displayed below the image. */
  caption?: string
}

/**
 * Request to send a document (PDF, DOCX, XLSX, etc.).
 *
 * @example
 * ```ts
 * const req: SendDocumentRequest = {
 *   phone: '6281234567890',
 *   documentUrl: 'https://cdn.example.com/invoice.pdf',
 *   caption: 'Your invoice for April 2025',
 *   fileName: 'invoice-april-2025.pdf',
 * }
 * ```
 */
export interface SendDocumentRequest extends SendOptions {
  phone: string
  /** Publicly accessible URL of the document. */
  documentUrl: string
  /** Short description displayed with the document. */
  caption?: string
  /**
   * File name shown to the recipient.  Defaults to the last path segment of
   * `documentUrl` when omitted.
   */
  fileName?: string
}

/**
 * Request to send a video.
 *
 * @example
 * ```ts
 * const req: SendVideoRequest = {
 *   phone: '6281234567890',
 *   videoUrl: 'https://cdn.example.com/intro.mp4',
 *   caption: 'Watch our product intro',
 * }
 * ```
 */
export interface SendVideoRequest extends SendOptions {
  phone: string
  /** Publicly accessible URL of the video (MP4 recommended). */
  videoUrl: string
  /** Optional caption displayed below the video. */
  caption?: string
}

/**
 * Request to send an audio / voice message.
 *
 * @example
 * ```ts
 * const req: SendAudioRequest = {
 *   phone: '6281234567890',
 *   audioUrl: 'https://cdn.example.com/voice-note.ogg',
 * }
 * ```
 */
export interface SendAudioRequest extends SendOptions {
  phone: string
  /** Publicly accessible URL of the audio file (OGG/Opus recommended for voice notes). */
  audioUrl: string
}

/**
 * Request to send a live location pin.
 *
 * @example
 * ```ts
 * const req: SendLocationRequest = {
 *   phone: '6281234567890',
 *   latitude: -6.2088,
 *   longitude: 106.8456,
 *   address: 'Monas, Jakarta Pusat',
 * }
 * ```
 */
export interface SendLocationRequest {
  phone: string
  /** Decimal latitude (negative = south of equator). */
  latitude: number
  /** Decimal longitude (positive = east of prime meridian). */
  longitude: number
  /** Human-readable address or place name shown under the pin. */
  address?: string
  isGroup?: boolean
}

/**
 * One selectable row inside a list-message section.
 */
export interface ListRow {
  /** Unique identifier returned in the reply webhook when the user selects this row. */
  id: string
  /** Primary label shown to the user. */
  title: string
  /** Optional secondary text shown below `title`. */
  description?: string
}

/**
 * A named group of rows inside an interactive list message.
 */
export interface ListSection {
  /** Header label for this group of options. */
  title: string
  rows: ListRow[]
}

/**
 * Request to send an interactive list message (WhatsApp menu-style UI).
 *
 * @example
 * ```ts
 * const req: SendListRequest = {
 *   phone: '6281234567890',
 *   message: 'Please select a support category:',
 *   buttonText: 'Open Menu',
 *   sections: [
 *     {
 *       title: 'Technical Support',
 *       rows: [
 *         { id: 'billing', title: 'Billing Issue' },
 *         { id: 'connect', title: 'Connection Problem' },
 *       ],
 *     },
 *   ],
 * }
 * ```
 */
export interface SendListRequest extends SendOptions {
  phone: string
  /** Introductory text shown above the list button. */
  message: string
  /** Text on the button that opens the list. Defaults to `'Select'`. */
  buttonText?: string
  /** Optional footer text displayed below the list. */
  footer?: string
  /** One or more sections, each containing selectable rows. At least one required. */
  sections: [ListSection, ...ListSection[]]
}

/**
 * One recipient entry inside a bulk send request.
 * All fields except `phone` are optional — they override the shared payload for
 * that specific recipient when provided.
 */
export interface BulkRecipient {
  /** Destination phone in E.164-like format (e.g. `6281234567890`). */
  phone: string
  /**
   * Per-recipient message override.  When omitted, the shared `message` from
   * `BulkSendRequest` is used.
   */
  message?: string
  isGroup?: boolean
  isRandomDevice?: boolean
  isSpintax?: boolean
  priority?: boolean
  secret?: boolean
  retryCount?: 1 | 2 | 3
}

/**
 * Request for a bulk (API V2) broadcast to multiple recipients.
 *
 * @example
 * ```ts
 * const req: BulkSendRequest = {
 *   recipients: [
 *     { phone: '6281234567890' },
 *     { phone: '6289876543210', message: 'Custom override for this person' },
 *   ],
 *   message: '{Hello|Hi} {there|friend}!',
 *   isSpintax: true,
 * }
 * ```
 */
export interface BulkSendRequest extends BulkOptions {
  /**
   * List of recipients.  Each entry must have at least `phone`.
   * Use `message` to personalise per recipient.
   */
  recipients: [BulkRecipient, ...BulkRecipient[]]
  /** Shared message body used for recipients that don't provide their own. */
  message?: string
  /** Shared image URL for bulk-image sends. */
  imageUrl?: string
  /** Shared document URL for bulk-document sends. */
  documentUrl?: string
  /** Shared video URL for bulk-video sends. */
  videoUrl?: string
  /** Shared audio URL for bulk-audio sends. */
  audioUrl?: string
  /** Optional caption for media sends. */
  caption?: string
}

/**
 * Request to schedule a text message for future delivery.
 *
 * @example
 * ```ts
 * const req: ScheduleMessageRequest = {
 *   phone: '6281234567890',
 *   message: 'Good morning!',
 *   scheduledDate: '2025-06-01',
 *   scheduledTime: '08:00',
 *   timezone: 'Asia/Jakarta',
 * }
 * ```
 */
export interface ScheduleMessageRequest extends ScheduleOptions {
  phone: string
  message: string
  /**
   * Delivery date in `YYYY-MM-DD` format (interpreted in `timezone`).
   */
  scheduledDate: string
  /**
   * Delivery time in `HH:mm` 24-hour format (interpreted in `timezone`).
   */
  scheduledTime: string
}

/**
 * Fields that can be updated on a pending scheduled message.
 * All fields are optional — only provided fields are changed.
 */
export interface UpdateScheduleRequest {
  /** New message body. */
  message?: string
  /** New delivery date `YYYY-MM-DD`. */
  scheduledDate?: string
  /** New delivery time `HH:mm`. */
  scheduledTime?: string
  /** New timezone. */
  timezone?: string
}

/**
 * Request to create a new helpdesk agent.
 *
 * @example
 * ```ts
 * const req: CreateAgentRequest = {
 *   name: 'Alice',
 *   email: 'alice@company.com',
 *   role: 'agent',
 * }
 * ```
 */
export interface CreateAgentRequest {
  /** Display name of the agent. */
  name: string
  /** Unique email address used to identify and log in the agent. */
  email: string
  /** WhatsApp phone number of the agent (optional, for notifications). */
  phone?: string
  /** Permission level. Defaults to `'agent'`. */
  role?: 'agent' | 'supervisor' | 'admin'
}

/**
 * Request to create a named contact group pre-populated with phone numbers.
 *
 * @example
 * ```ts
 * const req: CreateContactGroupRequest = {
 *   name: 'VIP Customers',
 *   phones: ['6281234567890', '6289876543210'],
 * }
 * ```
 */
export interface CreateContactGroupRequest {
  /** Human-readable group name. Must be unique within your account. */
  name: string
  /**
   * Initial list of phone numbers to add to the group.
   * At least one number is required.
   */
  phones: [string, ...string[]]
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 4 — RESPONSE TYPES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generic discriminated-union wrapper for all Wablas service responses.
 *
 * Use the `success` discriminant to narrow the type in application code:
 *
 * @example
 * ```ts
 * const res: WablasResponse<SendMessageData> = await sendMessage(req)
 *
 * if (res.success) {
 *   console.log('Sent!', res.data.id)
 * } else {
 *   console.error(res.error.message, res.error.code)
 * }
 * ```
 */
export type WablasResponse<T> =
  | {
      /** `true` — the request succeeded and `data` is populated. */
      success: true
      data: T
      /** Human-readable status message from the Wablas API. */
      message: string
    }
  | {
      /** `false` — the request failed and `error` describes the reason. */
      success: false
      error: WablasErrorDetail
      /** Human-readable error message (mirrors `error.message`). */
      message: string
    }

/**
 * Data returned for a successfully sent single message.
 */
export interface SendMessageData {
  /** Wablas internal message ID. */
  id: string
  /** Delivery status at the time of the API response (usually `'sent'`). */
  status: MessageStatus
  phone: string
  message: string
  createdAt: string
}

/**
 * Response type for all single-message send operations
 * (`sendMessage`, `sendImage`, `sendDocument`, `sendVideo`, `sendAudio`, `sendLocation`).
 */
export type SendMessageResponse = WablasResponse<SendMessageData>

/**
 * Response type for all media send operations (same shape as `SendMessageResponse`).
 * Aliased for semantic clarity in call sites.
 */
export type SendMediaResponse = WablasResponse<SendMessageData>

/**
 * Response type for bulk send operations.
 * `data` is an array — one entry per recipient.
 */
export type BulkSendResponse = WablasResponse<SendMessageData[]>

/**
 * Response type for schedule creation and update operations.
 */
export type ScheduleResponse = WablasResponse<ScheduleRecord>

/**
 * Response type for paginated message report queries.
 */
export type ReportResponse = WablasResponse<PaginatedResult<MessageRecord>>

/**
 * Response type for the real-time message-count summary.
 */
export type RealtimeReportResponse = WablasResponse<WablasRealtimeReport>

/**
 * Response type for agent creation.
 */
export type AgentResponse = WablasResponse<WablasAgent>

/**
 * Response type for contact-group creation.
 */
export type ContactResponse = WablasResponse<WablasContactGroup>

/**
 * Response type for device info queries.
 */
export type DeviceResponse = WablasResponse<WablasDevice>

/**
 * Response type for bulk phone-number active-status checks.
 */
export type CheckPhoneResponse = WablasResponse<WablasPhoneCheckResult[]>

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 5 — WEBHOOK TYPES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Raw payload shape for an inbound or outbound WhatsApp message delivered to
 * your webhook URL by Wablas.
 *
 * Use `parseWebhookPayload` on `WablasService` to convert this to a
 * `ParsedWebhookEvent`.
 */
export interface IncomingMessageWebhook {
  /** Wablas internal message ID. */
  id: string
  /** The WhatsApp number that sent or received the message. */
  phone: string
  /** Text content (empty string for non-text types). */
  message: string
  /** Media / interaction content type. */
  messageType: MessageType
  /** Your device's phone number (the "owner" of the Wablas session). */
  owner: string
  /** ISO-8601 timestamp of the message event. */
  moment: string
  /** Current delivery status of the message. */
  status: 'received' | 'read' | 'delivered' | 'failed'
  /** `true` when the message was sent to a group JID. */
  isGroup: boolean
  /** `true` when the message was sent *by* your device, not received. */
  isFromMe: boolean
  /** Sender identity (populated for inbound messages). */
  sender?: {
    name: string
    phone: string
    /** WhatsApp display name (may differ from contact `name`). */
    pushname?: string
  }
  /** Present when `messageType` is `'image'`, `'document'`, `'video'`, or `'audio'`. */
  file?: {
    url: string
    mimeType: string
    fileName?: string
    /** File size in bytes. */
    size?: number
  }
  /** Present when `messageType` is `'location'`. */
  location?: {
    latitude: string
    longitude: string
    address?: string
  }
}

/**
 * Delivery-status update payload received when a previously sent message
 * changes state (e.g. delivered → read).
 */
export interface MessageStatusWebhook {
  /** Wablas internal message ID that changed state. */
  id: string
  phone: string
  /** New delivery status. */
  status: 'sent' | 'delivered' | 'read' | 'failed'
  owner: string
  moment: string
  isFromMe: true
  isGroup: boolean
}

/**
 * Device-health event payload sent when your WhatsApp session connects,
 * disconnects, or the battery level changes significantly.
 */
export interface DeviceStatusWebhook {
  /** Device identifier within your Wablas account. */
  deviceId: string
  phone: string
  status: DeviceStatus
  battery?: number
  plugged?: boolean
  moment: string
}

/**
 * Tagged discriminated union of all recognised webhook event shapes.
 *
 * The `type` field is the discriminant — use a `switch` or `if` to narrow:
 *
 * @example
 * ```ts
 * function handle(event: ParsedWebhookEvent) {
 *   switch (event.type) {
 *     case 'incoming_message':
 *       autoReply(event.phone, event.message)
 *       break
 *     case 'message_status':
 *       updateDeliveryStatus(event.messageId, event.status)
 *       break
 *     case 'device_status':
 *       alertOps(event.deviceId, event.status)
 *       break
 *   }
 * }
 * ```
 */
export type ParsedWebhookEvent =
  | ({
      /** Discriminant — a new inbound or outbound message arrived. */
      type: 'incoming_message'
      messageId: string
      direction: MessageDirection
      timestamp: Date
    } & Omit<IncomingMessageWebhook, 'id' | 'moment' | 'isFromMe'>)
  | {
      /** Discriminant — an existing message changed delivery state. */
      type: 'message_status'
      messageId: string
      phone: string
      status: MessageStatusWebhook['status']
      owner: string
      timestamp: Date
      isGroup: boolean
    }
  | {
      /** Discriminant — a device connected, disconnected, or changed battery. */
      type: 'device_status'
      deviceId: string
      phone: string
      status: DeviceStatus
      battery?: number
      plugged?: boolean
      timestamp: Date
    }

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 6 — FILTER TYPES
// ─────────────────────────────────────────────────────────────────────────────

/** Shared pagination fields used across all list/report queries. */
export interface PaginationOptions {
  /** 1-indexed page number. Defaults to `1`. */
  page?: number
  /** Number of results per page. Defaults to `20`, max `100`. */
  limit?: number
}

/**
 * Filters for the message report endpoint (`getMessageReport`).
 *
 * @example
 * ```ts
 * const filters: ReportFilters = {
 *   startDate: '2025-01-01',
 *   endDate: '2025-01-31',
 *   status: 'delivered',
 *   page: 1,
 *   limit: 50,
 * }
 * ```
 */
export interface ReportFilters extends PaginationOptions {
  /** Inclusive start date in `YYYY-MM-DD` format. */
  startDate?: string
  /** Inclusive end date in `YYYY-MM-DD` format. */
  endDate?: string
  /** Narrow results to a specific phone number. */
  phone?: string
  /** Narrow results to a specific delivery status. */
  status?: Exclude<MessageStatus, 'pending'>
  /** Narrow by message direction. */
  direction?: MessageDirection
}

/**
 * Filters for the real-time stats summary endpoint (`getRealtimeReport`).
 * Omitting both dates returns stats for the current day.
 */
export interface RealtimeReportFilters {
  /** Start of the aggregation window (`YYYY-MM-DD`). Defaults to today. */
  startDate?: string
  /** End of the aggregation window (`YYYY-MM-DD`). Defaults to today. */
  endDate?: string
}

/**
 * Filters for the schedule list endpoint (`listSchedules`).
 *
 * @example
 * ```ts
 * const filters: ScheduleFilters = { status: 'new', phone: '6281234567890' }
 * ```
 */
export interface ScheduleFilters extends PaginationOptions {
  /** Narrow results to schedules with this status. */
  status?: ScheduleStatus
  /** Narrow results to schedules targeting this phone number. */
  phone?: string
  /** Only return schedules with `scheduledDate` ≥ this value (`YYYY-MM-DD`). */
  startDate?: string
  /** Only return schedules with `scheduledDate` ≤ this value (`YYYY-MM-DD`). */
  endDate?: string
}

/**
 * Options for the `getScheduleList` convenience method.
 * A narrower alias of `ScheduleFilters` exposing only pagination.
 */
export interface ListSchedulesOptions extends PaginationOptions {}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 7 — ERROR TYPES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Structured error detail embedded in the `failure` branch of `WablasResponse`.
 *
 * @example
 * ```ts
 * if (!res.success) {
 *   const err = res.error
 *   if (err.code === 'VALIDATION_ERROR') {
 *     showFormError(err.message)
 *   }
 * }
 * ```
 */
export interface WablasErrorDetail {
  /**
   * Machine-readable error code.
   *
   * | Code                    | Meaning                                      |
   * |-------------------------|----------------------------------------------|
   * | `VALIDATION_ERROR`      | Client-side input failed validation          |
   * | `AUTH_ERROR`            | Token is missing, invalid, or expired        |
   * | `RATE_LIMIT`            | Too many requests — respect `retryAfter`     |
   * | `CLIENT_ERROR`          | 4xx error returned by the Wablas API         |
   * | `API_ERROR`             | Wablas returned `status: false`              |
   * | `MAX_RETRIES_EXCEEDED`  | All retry attempts were exhausted            |
   * | `WEBHOOK_INVALID_SIG`   | Webhook HMAC signature did not match         |
   * | `UNKNOWN_ERROR`         | Unexpected error — inspect `raw`             |
   */
  code:
    | 'VALIDATION_ERROR'
    | 'AUTH_ERROR'
    | 'RATE_LIMIT'
    | 'CLIENT_ERROR'
    | 'API_ERROR'
    | 'MAX_RETRIES_EXCEEDED'
    | 'WEBHOOK_INVALID_SIG'
    | 'UNKNOWN_ERROR'
  /** Human-readable description of the error. */
  message: string
  /** HTTP status code from the Wablas API response (if available). */
  statusCode?: number
  /**
   * Seconds to wait before retrying (only populated for `'RATE_LIMIT'` errors).
   * Honour this to avoid being blocked.
   */
  retryAfter?: number
}

/**
 * Interface that all thrown Wablas error classes conform to.
 * Use this as the catch type when you need to inspect error codes without
 * importing the concrete class.
 *
 * @example
 * ```ts
 * try {
 *   await service.sendMessage(phone, msg)
 * } catch (err) {
 *   if (isWablasError(err)) {
 *     console.error(err.code, err.statusCode)
 *   }
 * }
 * ```
 */
export interface WablasError {
  readonly name: string
  readonly message: string
  readonly code: WablasErrorDetail['code']
  readonly statusCode?: number
  readonly raw?: unknown
}

/**
 * Thrown when a request parameter fails client-side validation before it is
 * sent to the Wablas API (e.g. invalid phone number format, empty message).
 *
 * `code` is always `'VALIDATION_ERROR'`.
 */
export interface ValidationError extends WablasError {
  readonly code: 'VALIDATION_ERROR'
}

/**
 * Thrown when the HMAC-SHA256 signature of an incoming webhook request cannot
 * be verified against the configured `secretKey`.
 *
 * Handle this by returning HTTP 401 from your webhook handler:
 *
 * @example
 * ```ts
 * if (isWebhookVerificationError(err)) {
 *   return NextResponse.json({ error: 'Forbidden' }, { status: 401 })
 * }
 * ```
 */
export interface WebhookVerificationError extends WablasError {
  readonly code: 'WEBHOOK_INVALID_SIG'
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 8 — SHARED DATA SHAPES  (reusable across response + DB types)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A single message record as returned by the report endpoint.
 * Re-exported from the wire type for use in application code.
 */
export type MessageRecord = WablasMessageRecord

/**
 * A scheduled message record.
 * Re-exported from the wire type for use in application code.
 */
export type ScheduleRecord = WablasScheduleRecord

/**
 * Generic paginated result wrapper used in list responses.
 */
export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  limit: number
  /** Derived: `Math.ceil(total / limit)` */
  totalPages: number
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 9 — TYPE GUARDS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Narrow an unknown caught value to `WablasError`.
 *
 * @example
 * ```ts
 * catch (err) {
 *   if (isWablasError(err)) console.error(err.code)
 * }
 * ```
 */
export function isWablasError(value: unknown): value is WablasError {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    'message' in value &&
    typeof (value as WablasError).code === 'string'
  )
}

/**
 * Narrow an unknown caught value to `ValidationError`.
 */
export function isValidationError(value: unknown): value is ValidationError {
  return isWablasError(value) && value.code === 'VALIDATION_ERROR'
}

/**
 * Narrow an unknown caught value to `WebhookVerificationError`.
 */
export function isWebhookVerificationError(value: unknown): value is WebhookVerificationError {
  return isWablasError(value) && value.code === 'WEBHOOK_INVALID_SIG'
}

/**
 * Narrow a `WablasResponse<T>` to the success branch.
 *
 * @example
 * ```ts
 * const res = await sendMessage(req)
 * if (isSuccessResponse(res)) {
 *   console.log(res.data.id)
 * }
 * ```
 */
export function isSuccessResponse<T>(
  res: WablasResponse<T>
): res is Extract<WablasResponse<T>, { success: true }> {
  return res.success === true
}
