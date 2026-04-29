import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { validateBody } from '@/lib/validation'
import { ok, badRequest, fromCaughtError } from '@/lib/response'
import { getWablasService, WablasError } from '@/lib/wablas.service'
import { sanitizeMessage, chunkArray } from '@/lib/utils'
import { insertWablasMessage, markMessageSent, markMessageFailed } from '@/db/queries/wablas-messages'

// ─── Types ────────────────────────────────────────────────────────────────────

interface BulkSendBody {
  phones: string[]
  message: string
  ref_id?: string
}

interface BulkSendResult {
  total: number
  sent: number
  failed: number
  messages: Array<{
    messageId: string
    phone: string
    wablasMessageId: string | null
    status: 'sent' | 'failed'
  }>
}

// Wablas V2 bulk API max per call
const CHUNK_SIZE = 100

// ─── Route ────────────────────────────────────────────────────────────────────

/**
 * POST /api/wablas/messages/bulk-send
 *
 * Send the same text message to multiple recipients via the Wablas V2 bulk API.
 * Each recipient is saved as an individual `wablas_messages` row.
 *
 * Request body:
 *   phones  — array of destination numbers (max 500)
 *   message — text body (Spintax supported)
 *   ref_id  — optional external reference applied to every message row
 *
 * Response 200:
 *   { success: true, data: { total, sent, failed, messages[] } }
 *
 * Note: the response is always 200 even if some (or all) individual sends fail.
 * Callers should inspect `failed` and the per-message `status` to detect partial
 * failures without treating the overall batch as an error.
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
    phones:  { type: 'phones', label: 'phones', opts: { min: 1, max: 500 } },
    message: { type: 'string', label: 'message', opts: { maxLength: 4096 } },
    ref_id:  { type: 'string', label: 'ref_id',  optional: true, opts: { maxLength: 255 } },
  })
  if (!validation.ok) return badRequest(validation.errors)

  const { phones, message, ref_id } = validation.values as {
    phones:  string[]
    message: string
    ref_id:  string | undefined
  }
  const cleanMsg = sanitizeMessage(message)

  // ── 3. Insert all as pending before calling Wablas ────────────────────────
  const pendingRecords = await Promise.all(
    phones.map((phone) =>
      insertWablasMessage({
        user_id:      auth.user.id,
        phone,
        direction:    'outbound',
        message_text: cleanMsg,
        message_type: 'text',
        status:       'pending',
        ref_id:       ref_id ?? null,
      })
    )
  )

  // ── 4. Send in chunks via Wablas API V2 ───────────────────────────────────
  const wablas = getWablasService()

  // Map phone → { record id, wablasId, status }
  const resultMap = new Map<string, { id: string; wablasId: string | null; status: 'sent' | 'failed' }>(
    pendingRecords.map((r) => [r.phone, { id: r.id, wablasId: null, status: 'failed' as const }])
  )

  const chunks = chunkArray(phones, CHUNK_SIZE)
  for (const chunk of chunks) {
    try {
      const res = await wablas.sendBulkMessage(chunk, cleanMsg)

      // Mark each phone in this chunk as sent
      const wablasItems = Array.isArray(res.data) ? res.data : []
      for (const item of wablasItems) {
        const entry = resultMap.get(item.phone)
        if (entry) {
          entry.wablasId = item.id ?? null
          entry.status   = 'sent'
        }
      }

      // Any phone in chunk not mentioned in wablasItems stays 'failed'
    } catch (err) {
      const reason = err instanceof WablasError ? err.message : 'Bulk API call failed'
      console.error('[wablas/bulk-send] chunk failed', { userId: auth.user.id, chunkSize: chunk.length, reason })
      // All phones in this chunk remain 'failed' — no DB update needed yet
    }
  }

  // ── 5. Persist final statuses in parallel ─────────────────────────────────
  await Promise.all(
    Array.from(resultMap.values()).map(({ id, wablasId, status }) => {
      if (status === 'sent') return markMessageSent(id, auth.user.id, wablasId ?? '')
      return markMessageFailed(id, auth.user.id, 'Bulk send failed')
    })
  )

  // ── 6. Build result summary ────────────────────────────────────────────────
  const messages = pendingRecords.map((record) => {
    const entry = resultMap.get(record.phone)!
    return {
      messageId:       record.id,
      phone:           record.phone,
      wablasMessageId: entry.wablasId,
      status:          entry.status,
    }
  })

  const sent   = messages.filter((m) => m.status === 'sent').length
  const failed = messages.length - sent

  console.info('[wablas/bulk-send] complete', {
    userId: auth.user.id,
    total: messages.length,
    sent,
    failed,
  })

  const result: BulkSendResult = { total: messages.length, sent, failed, messages }
  return ok(result, `Bulk send complete: ${sent}/${messages.length} delivered`)
}
