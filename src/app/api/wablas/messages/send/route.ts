import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { validateBody } from '@/lib/validation'
import { ok, badRequest, fromCaughtError } from '@/lib/response'
import { getWablasService, WablasError } from '@/lib/wablas.service'
import { sanitizeMessage } from '@/lib/utils'
import {
  insertWablasMessage,
  markMessageSent,
  markMessageFailed,
} from '@/db/queries/wablas-messages'

// ─── Types ────────────────────────────────────────────────────────────────────

interface SendBody {
  phone: string
  message: string
  ref_id?: string
  priority?: 'high' | 'normal' | 'low'
}

interface SendResult {
  messageId: string
  wablasMessageId: string | null
  phone: string
  status: string
}

function extractWablasMessageId(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null

  const data = (result as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null

  const directId = (data as { id?: unknown }).id
  if (typeof directId === 'string' && directId.trim()) return directId

  const messages = (data as { messages?: unknown }).messages
  if (!Array.isArray(messages) || messages.length === 0) return null

  const firstId = (messages[0] as { id?: unknown } | undefined)?.id
  return typeof firstId === 'string' && firstId.trim() ? firstId : null
}

// ─── Route ────────────────────────────────────────────────────────────────────

/**
 * POST /api/wablas/messages/send
 *
 * Send a plain-text WhatsApp message to a single recipient.
 *
 * Request body:
 *   phone    — destination in E.164-like format (08xx or 628xx)
 *   message  — text body (Spintax supported)
 *   ref_id   — optional external reference for idempotency
 *   priority — 'high' | 'normal' | 'low'  (default: 'normal')
 *
 * Response 200:
 *   { success: true, data: { messageId, wablasMessageId, phone, status } }
 */
export async function POST(request: NextRequest) {
  // ── 1. Auth ────────────────────────────────────────────────────────────────
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  // ── 2. Parse & validate ────────────────────────────────────────────────────
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return badRequest('Request body must be valid JSON')
  }

  const validation = validateBody(body, {
    phone:    { type: 'phone',  label: 'phone' },
    message:  { type: 'string', label: 'message', opts: { maxLength: 4096 } },
    ref_id:   { type: 'string', label: 'ref_id',  optional: true, opts: { maxLength: 255 } },
    priority: { type: 'enum',   label: 'priority', allowed: ['high', 'normal', 'low'] as const },
  })

  // priority is optional — revalidate without it to catch only true errors
  const priorityResult = ['high', 'normal', 'low'].includes(body.priority as string)
    || body.priority == null
    ? null
    : 'priority must be one of: high, normal, low'

  const coreValidation = validateBody(body, {
    phone:   { type: 'phone',  label: 'phone' },
    message: { type: 'string', label: 'message', opts: { maxLength: 4096 } },
  })

  if (!coreValidation.ok) return badRequest(coreValidation.errors)
  if (priorityResult)      return badRequest(priorityResult)

  const { phone, message } = coreValidation.values as { phone: string; message: string }
  const ref_id   = typeof body.ref_id   === 'string' ? body.ref_id.trim()   || undefined : undefined
  const priority = typeof body.priority === 'string' ? body.priority as SendBody['priority'] : 'normal'
  const cleanMsg = sanitizeMessage(message)

  // ── 3. Persist pending record ──────────────────────────────────────────────
  let failureReason: string | null = null
  let record = await insertWablasMessage({
    user_id:      auth.user.id,
    phone,
    direction:    'outbound',
    message_text: cleanMsg,
    message_type: 'text',
    status:       'pending',
    ref_id:       ref_id ?? null,
  })

  // ── 4. Call Wablas API ─────────────────────────────────────────────────────
  try {
    const wablas = getWablasService()
    const result = await wablas.sendMessage(phone, cleanMsg, {
      priority: priority === 'high',
    })

    const wablasId = extractWablasMessageId(result)
    record = await markMessageSent(record.id, auth.user.id, wablasId)

    console.info('[wablas/send] sent', { userId: auth.user.id, phone, wablasId })
  } catch (err) {
    const reason = err instanceof WablasError
      ? err.message
      : err instanceof Error
        ? err.message
        : typeof err === 'string'
          ? err
          : 'Wablas API call failed'
    failureReason = reason
    record = await markMessageFailed(record.id, auth.user.id, reason)
    console.error('[wablas/send] failed', { userId: auth.user.id, phone, reason })
  }

  // ── 5. Respond ─────────────────────────────────────────────────────────────
  const data: SendResult = {
    messageId:      record.id,
    wablasMessageId: record.wablas_message_id,
    phone:          record.phone,
    status:         record.status,
  }

  const responseMessage = record.status === 'sent'
    ? 'Message sent successfully'
    : `Message queued but delivery failed${failureReason ? `: ${failureReason}` : ''}`

  return ok(data, responseMessage)
}
