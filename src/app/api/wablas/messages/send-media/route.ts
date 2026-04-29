import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { validateBody } from '@/lib/validation'
import { ok, badRequest, fromCaughtError } from '@/lib/response'
import { getWablasService, WablasError } from '@/lib/wablas.service'
import {
  insertWablasMessage,
  markMessageSent,
  markMessageFailed,
} from '@/db/queries/wablas-messages'
import type { Database } from '@/types/database'

// ─── Types ────────────────────────────────────────────────────────────────────

type DbMessageType = Database['public']['Tables']['wablas_messages']['Row']['message_type']

const MEDIA_TYPES = ['image', 'document', 'video', 'audio'] as const
type MediaType = typeof MEDIA_TYPES[number]

interface SendMediaResult {
  messageId: string
  wablasMessageId: string | null
  phone: string
  mediaType: DbMessageType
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
 * POST /api/wablas/messages/send-media
 *
 * Send a media message (image, document, video, or audio) to a single recipient.
 *
 * Request body:
 *   phone     — destination (08xx or 628xx)
 *   mediaUrl  — publicly accessible URL of the media file
 *   mediaType — 'image' | 'document' | 'video' | 'audio'
 *   caption   — optional caption (not supported for audio)
 *   ref_id    — optional external reference
 *
 * Response 200:
 *   { success: true, data: { messageId, wablasMessageId, phone, mediaType, status } }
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
    phone:     { type: 'phone',  label: 'phone' },
    mediaUrl:  { type: 'url',    label: 'mediaUrl' },
    mediaType: { type: 'enum',   label: 'mediaType', allowed: MEDIA_TYPES },
    caption:   { type: 'string', label: 'caption',   optional: true, opts: { maxLength: 1024 } },
    ref_id:    { type: 'string', label: 'ref_id',    optional: true, opts: { maxLength: 255 } },
  })
  if (!validation.ok) return badRequest(validation.errors)

  const { phone, mediaUrl, mediaType, caption, ref_id } = validation.values as {
    phone:     string
    mediaUrl:  string
    mediaType: MediaType
    caption:   string | undefined
    ref_id:    string | undefined
  }

  // ── 3. Persist pending record ──────────────────────────────────────────────
  let record = await insertWablasMessage({
    user_id:      auth.user.id,
    phone,
    direction:    'outbound',
    message_text: caption ?? '',
    message_type: mediaType as DbMessageType,
    media_url:    mediaUrl,
    caption:      caption ?? null,
    status:       'pending',
    ref_id:       ref_id ?? null,
  })

  // ── 4. Call the appropriate Wablas API method ──────────────────────────────
  try {
    const wablas = getWablasService()
    let wablasId: string | null = null

    switch (mediaType) {
      case 'image': {
        const res = await wablas.sendImage(phone, mediaUrl, caption)
        wablasId = extractWablasMessageId(res)
        break
      }
      case 'document': {
        const res = await wablas.sendDocument(phone, mediaUrl, caption)
        wablasId = extractWablasMessageId(res)
        break
      }
      case 'video': {
        const res = await wablas.sendVideo(phone, mediaUrl, caption)
        wablasId = extractWablasMessageId(res)
        break
      }
      case 'audio': {
        const res = await wablas.sendAudio(phone, mediaUrl)
        wablasId = extractWablasMessageId(res)
        break
      }
    }

    record = await markMessageSent(record.id, auth.user.id, wablasId)
    console.info('[wablas/send-media] sent', { userId: auth.user.id, phone, mediaType, wablasId })
  } catch (err) {
    const reason = err instanceof WablasError
      ? err.message
      : err instanceof Error
        ? err.message
        : typeof err === 'string'
          ? err
          : 'Wablas API call failed'
    record = await markMessageFailed(record.id, auth.user.id, reason)
    console.error('[wablas/send-media] failed', { userId: auth.user.id, phone, mediaType, reason })
  }

  // ── 5. Respond ─────────────────────────────────────────────────────────────
  const data: SendMediaResult = {
    messageId:       record.id,
    wablasMessageId: record.wablas_message_id,
    phone:           record.phone,
    mediaType:       record.message_type,
    status:          record.status,
  }

  return ok(
    data,
    record.status === 'sent' ? 'Media sent successfully' : 'Media queued but delivery failed'
  )
}
