/**
 * POST /api/wablas/webhooks?uid={userId}
 *
 * Wablas webhook receiver.  Handles three event types:
 *   • message.incoming  — inbound WhatsApp message from a contact
 *   • message.status    — delivery-status update for an outbound message
 *   • device.status     — WhatsApp session connect / disconnect notification
 *
 * Contract
 * ────────
 * • Always returns HTTP 200 with body `{ success: true }`.
 *   Wablas will retry on any non-200 response, so we absorb all errors internally.
 * • Must respond within 5 seconds; heavy processing is done synchronously but
 *   every step is individually time-bounded by its DB round-trip.
 * • The caller must supply `?uid=<supabase-user-id>` in the webhook URL so we
 *   can locate the correct `wablas_config` row.
 *
 * Signature verification
 * ──────────────────────
 * Wablas signs each webhook with HMAC-SHA256(rawBody, webhookSecret) and sends
 * the hex digest in the `X-Reply-Signature` header.  We fetch `webhook_secret`
 * from `wablas_config` and verify before processing.
 */

import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { fetchActiveConfig } from '@/db/queries/wablas-config'
import { findOrCreateContact, touchContactLastMessage } from '@/db/queries/wablas-contacts'
import { insertWablasMessage, findLatestOutboundWithoutWablasId, updateWablasMessage } from '@/db/queries/wablas-messages'
import {
  insertWebhookEvent,
  markWebhookProcessed,
  markWebhookFailed,
} from '@/db/queries/wablas-webhooks'
import {
  findMessageByWablasId,
  applyMessageStatusUpdate,
} from '@/db/queries/wablas-message-status'
import type { Database } from '@/types/database'

// ─── Local types ──────────────────────────────────────────────────────────────

type EventType = Database['public']['Tables']['wablas_webhooks']['Row']['event_type']
type MsgType   = Database['public']['Tables']['wablas_messages']['Row']['message_type']
type MsgStatus = Database['public']['Tables']['wablas_message_status']['Row']['status']

/** Subset of fields we read from an incoming-message payload. */
interface IncomingData {
  id?:          string
  phone?:       string
  from?:        string
  message?:     string
  name?:        string
  messageType?: string
  file?:        string     // media URL for non-text types
  owner?:       string
}

/** Subset of fields we read from a message-status payload. */
interface StatusData {
  id?:        string
  messageId?: string
  message_id?: string
  wablas_message_id?: string
  status?:    string
  delivery_status?: string
  timestamp?: string
  moment?: string
  phone?:     string
}

/** Subset of fields we read from a device-status payload. */
interface DeviceData {
  deviceId?: string
  status?:   string
  phone?:    string
  battery?:  number
  plugged?:  boolean
}

/** Top-level webhook envelope sent by Wablas. */
interface WebhookEnvelope {
  event?:  string
  data?:   Record<string, unknown>
  // Some Wablas versions send a flat payload without event/data wrapper
  [key: string]: unknown
}

// ─── Structured logger ────────────────────────────────────────────────────────

type LogMeta = Record<string, unknown>

const log = {
  info(msg: string, meta?: LogMeta) {
    console.info(JSON.stringify({ level: 'info',  msg, ...meta, ts: new Date().toISOString() }))
  },
  warn(msg: string, meta?: LogMeta) {
    console.warn(JSON.stringify({ level: 'warn',  msg, ...meta, ts: new Date().toISOString() }))
  },
  error(msg: string, meta?: LogMeta) {
    console.error(JSON.stringify({ level: 'error', msg, ...meta, ts: new Date().toISOString() }))
  },
}

// ─── Signature verification ───────────────────────────────────────────────────

/** Wablas signature header name. */
const SIG_HEADER = 'x-reply-signature'

/**
 * Verify the Wablas HMAC-SHA256 signature.
 * Uses constant-time comparison to prevent timing attacks.
 */
function verifySignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false
  try {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(rawBody, 'utf8')
      .digest('hex')
    // Pad to same length before comparing to avoid length-leak
    const a = Buffer.from(signature.padEnd(expected.length, '\0'))
    const b = Buffer.from(expected)
    if (a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

// ─── Event type detection ─────────────────────────────────────────────────────

function detectEventType(envelope: WebhookEnvelope): EventType {
  const declared = typeof envelope.event === 'string' ? envelope.event : ''
  const declaredLower = declared.toLowerCase()

  if (declared === 'message.incoming') return 'message.incoming'
  if (declared === 'message.status')   return 'message.status'
  if (declared === 'device.status')    return 'device.status'

  // Some Wablas variants use alternate event labels for tracking callbacks.
  if (declaredLower.includes('status') || declaredLower.includes('tracking')) {
    return 'message.status'
  }

  // Heuristic fallback: infer from payload shape
  const flat = (envelope.data ?? envelope) as Record<string, unknown>
  const statusOnlyValues = ['sent', 'delivered', 'read', 'failed', 'pending', 'received', 'cancel', 'rejected']
  const statusRaw = typeof flat.status === 'string'
    ? flat.status
    : typeof flat.delivery_status === 'string'
      ? flat.delivery_status
      : ''
  const hasStatusValue = statusOnlyValues.includes(String(statusRaw).toLowerCase())
  const hasStatusIdentity =
    'id' in flat ||
    'messageId' in flat ||
    'message_id' in flat ||
    'wablas_message_id' in flat

  // Prioritise message.status when payload has explicit status + message identity.
  if (hasStatusValue && hasStatusIdentity) {
    return 'message.status'
  }

  if ('deviceId' in flat && !('message' in flat) && !('messageType' in flat) &&
      (flat.status === 'connected' || flat.status === 'disconnected' || flat.status === 'inactive')) {
    return 'device.status'
  }
  if ('messageType' in flat || 'message' in flat || 'from' in flat || 'phone' in flat) {
    // Distinguish incoming vs status for flatter callback payloads.
    const s = String(flat.status ?? flat.delivery_status ?? '').toLowerCase()
    if (statusOnlyValues.includes(s) && !('message' in flat) && !('messageType' in flat)) {
      return 'message.status'
    }
    return 'message.incoming'
  }

  // Safe fallback — still gets logged and stored
  return 'message.incoming'
}

/** Coerce any Wablas message-type string to our DB enum. */
function toMsgType(raw?: string): MsgType {
  const allowed: MsgType[] = ['text', 'image', 'document', 'video', 'audio', 'location', 'list']
  const normalised = (raw ?? 'text').toLowerCase() as MsgType
  return allowed.includes(normalised) ? normalised : 'text'
}

/** Coerce any status string to our DB enum (null if unrecognised or should be ignored). */
function toMsgStatus(raw?: string): MsgStatus | null {
  const s = (raw ?? '').toLowerCase()
  switch (s) {
    case 'sent':      return 'sent'
    case 'delivered': return 'delivered'
    case 'received':  return 'delivered'   // Wablas "received" = device received = delivered
    case 'read':      return 'read'
    case 'failed':    return 'failed'
    case 'cancel':    return 'failed'
    case 'rejected':  return 'failed'
    case 'pending':   return null          // Still queued — no transition needed
    default:          return null
  }
}

// ─── Event handlers ───────────────────────────────────────────────────────────

/**
 * Handle message.incoming
 * ────────────────────────
 * 1. Find or create the sending contact.
 * 2. Persist the message as an inbound wablas_messages row.
 * 3. Update the contact's last-message metadata.
 */
async function handleIncomingMessage(
  userId: string,
  data: IncomingData
): Promise<void> {
  const phone = data.phone ?? data.from
  if (!phone) {
    log.warn('incoming message has no phone field', { userId, data })
    return
  }

  const messageText = typeof data.message === 'string' ? data.message : ''
  const msgType     = toMsgType(data.messageType)
  const mediaUrl    = typeof data.file === 'string' && data.file ? data.file : null
  const wablasId    = typeof data.id   === 'string' ? data.id   : null

  log.info('handling incoming message', { userId, phone, msgType, wablasId })

  // 1. Resolve contact
  const { contact } = await findOrCreateContact(userId, phone, data.name)

  // 2. Persist message (idempotent: wablas_message_id is UNIQUE)
  const existingCheck = wablasId
    ? await findMessageByWablasId(wablasId)
    : null

  if (!existingCheck) {
    await insertWablasMessage({
      user_id:          userId,
      contact_id:       contact.id,
      phone,
      direction:        'inbound',
      message_text:     messageText,
      message_type:     msgType,
      media_url:        mediaUrl,
      caption:          null,
      status:           'received' as never,   // inbound — not a send-lifecycle status
      wablas_message_id: wablasId,
    })
  } else {
    log.info('duplicate incoming message ignored', { userId, wablasId })
  }

  // 3. Stamp contact activity
  await touchContactLastMessage(contact.id, userId, 'inbound')
}

/**
 * Handle message.status
 * ──────────────────────
 * 1. Locate the local message row by Wablas message ID.
 * 2. Apply the status update and append to the audit log.
 * 3. Refresh the contact's last-message timestamp.
 */
async function handleMessageStatus(
  userId: string,
  data: StatusData
): Promise<void> {
  const wablasId = data.id ?? data.messageId ?? data.message_id ?? data.wablas_message_id
  if (!wablasId) {
    log.warn('message.status event has no id field', { userId, data })
    return
  }

  const newStatus = toMsgStatus(data.status ?? data.delivery_status)
  if (!newStatus) {
    log.warn('message.status event has unrecognised status', {
      userId,
      wablasId,
      raw: data.status ?? data.delivery_status,
    })
    return
  }

  log.info('handling message status update', { userId, wablasId, newStatus })

  // 1. Find local row
  let message = await findMessageByWablasId(wablasId)

  // Fallback: when send API response had no ID, first status webhook can bind it by phone.
  if (!message && data.phone) {
    const candidate = await findLatestOutboundWithoutWablasId(userId, data.phone)
    if (candidate) {
      message = await updateWablasMessage(candidate.id, userId, { wablas_message_id: wablasId })
      log.info('linked outbound message to wablas_message_id via phone fallback', {
        userId,
        messageId: message.id,
        wablasId,
        phone: data.phone,
      })
    }
  }

  if (!message) {
    // Message was sent before this module tracked it — nothing to update
    log.warn('no local message for wablas_message_id', { userId, wablasId })
    return
  }

  const statusTs = data.timestamp ?? data.moment ?? new Date().toISOString()

  // 2. Apply status + audit log
  await applyMessageStatusUpdate(message.id, newStatus, statusTs)

  // 3. Touch contact if linked
  if (message.contact_id) {
    await touchContactLastMessage(message.contact_id, userId, 'outbound')
  }
}

/**
 * Handle device.status
 * ──────────────────────
 * Log the event.  Alert loudly if the device disconnected — this means
 * outbound sends will fail until it reconnects.
 */
async function handleDeviceStatus(
  userId: string,
  data: DeviceData
): Promise<void> {
  const { deviceId, status, phone, battery, plugged } = data

  if (status === 'disconnected') {
    log.warn('DEVICE DISCONNECTED — outbound messages will fail until reconnected', {
      userId,
      deviceId,
      phone,
      battery,
      plugged,
      action: 'Check Wablas dashboard and reconnect WhatsApp session',
    })
  } else {
    log.info('device status update', { userId, deviceId, status, phone, battery, plugged })
  }

  // wablas_config has no device_status column; connection state is ephemeral.
  // A future migration can add `last_device_status TEXT` + `last_device_ping TIMESTAMPTZ`
  // to persist this, or integrate with an alerting/monitoring system here.
}

// ─── Stable 200 response ──────────────────────────────────────────────────────

/** Always 200 — Wablas will retry on non-200. */
function ack() {
  return NextResponse.json({ success: true }, { status: 200 })
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  const startMs = Date.now()

  // We track these so the outer catch can attempt to mark the record as failed.
  let webhookId: string | null = null
  let userId:    string | null = null

  try {
    // ── 1. Identify the user ─────────────────────────────────────────────────
    const uid = new URL(request.url).searchParams.get('uid')
    if (!uid) {
      log.warn('webhook received without ?uid param — ignoring')
      return ack()
    }
    userId = uid

    // ── 2. Read raw body (must be done before any .json() call) ─────────────
    let rawBody: string
    try {
      rawBody = await request.text()
    } catch (err) {
      log.error('failed to read webhook body', { userId, err: String(err) })
      return ack()
    }

    if (!rawBody.trim()) {
      log.warn('webhook body is empty', { userId })
      return ack()
    }

    // ── 3. Load active config ────────────────────────────────────────────────
    const config = await fetchActiveConfig(userId)
    if (!config) {
      log.warn('no active wablas_config for user — webhook ignored', { userId })
      return ack()
    }

    // ── 4. Signature verification ────────────────────────────────────────────
    const signature = request.headers.get(SIG_HEADER) ?? ''
    const sigValid  = verifySignature(rawBody, signature, config.webhook_secret)

    log.info('webhook signature check', { userId, sigValid, hasHeader: !!signature })

    if (!sigValid && signature) {
      // Signature header was present but doesn't match — likely a spoofed request.
      log.warn('webhook signature INVALID — payload discarded', {
        userId,
        receivedSig: `${signature.slice(0, 8)}…`,
        hint: 'Ensure webhook_secret in wablas_config matches the secret configured in Wablas dashboard',
      })
      return ack()
    }

    if (!sigValid) {
      // No signature header — Wablas tracking/inbound webhooks don't always sign payloads.
      log.warn('webhook has no signature header — processing without verification', { userId })
    }

    // ── 5. Parse JSON envelope ────────────────────────────────────────────────
    let envelope: WebhookEnvelope
    try {
      envelope = JSON.parse(rawBody) as WebhookEnvelope
    } catch {
      log.error('webhook body is not valid JSON', { userId, snippet: rawBody.slice(0, 200) })
      return ack()
    }

    // ── 6. Detect event type ─────────────────────────────────────────────────
    const eventType = detectEventType(envelope)
    const data = (envelope.data as Record<string, unknown> | undefined) ?? envelope

    log.info('webhook received', { userId, eventType })

    // ── 7. Persist raw event (status: received) ──────────────────────────────
    try {
      const webhookRow = await insertWebhookEvent({
        user_id:    userId,
        event_type: eventType,
        payload:    envelope as unknown as Database['public']['Tables']['wablas_webhooks']['Row']['payload'],
        status:     'received',
      })
      webhookId = webhookRow.id
    } catch (dbErr) {
      // Non-fatal — if we can't write the webhook log, still attempt processing
      log.error('failed to insert webhook event row', { userId, eventType, err: String(dbErr) })
    }

    // ── 8. Dispatch to event handler ─────────────────────────────────────────
    switch (eventType) {
      case 'message.incoming':
        await handleIncomingMessage(userId, data as IncomingData)
        break

      case 'message.status':
        await handleMessageStatus(userId, data as StatusData)
        break

      case 'device.status':
        await handleDeviceStatus(userId, data as DeviceData)
        break
    }

    // ── 9. Mark processed ────────────────────────────────────────────────────
    if (webhookId) {
      await markWebhookProcessed(webhookId).catch((err) => {
        log.error('failed to mark webhook processed', { webhookId, err: String(err) })
      })
    }

    log.info('webhook handled successfully', {
      userId,
      eventType,
      webhookId,
      ms: Date.now() - startMs,
    })
  } catch (err) {
    // ── Outer catch — absorb all unhandled errors ────────────────────────────
    const reason = err instanceof Error ? err.message : String(err)
    log.error('unhandled webhook error', {
      userId,
      webhookId,
      reason,
      ms: Date.now() - startMs,
    })

    if (webhookId) {
      markWebhookFailed(webhookId, reason).catch((dbErr) => {
        log.error('failed to mark webhook failed', { webhookId, err: String(dbErr) })
      })
    }
  }

  // ── Always 200 ──────────────────────────────────────────────────────────────
  return ack()
}
