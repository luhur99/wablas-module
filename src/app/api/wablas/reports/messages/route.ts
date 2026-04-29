import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { ok, badRequest, fromCaughtError } from '@/lib/response'
import { queryMessagesReport } from '@/db/queries/wablas-reports'
import type { Database } from '@/types/database'

type MsgStatus = Database['public']['Tables']['wablas_messages']['Row']['status']
type MsgType   = Database['public']['Tables']['wablas_messages']['Row']['message_type']
type Direction = Database['public']['Tables']['wablas_messages']['Row']['direction']

const VALID_STATUSES:   readonly MsgStatus[] = ['pending', 'sent', 'delivered', 'read', 'failed']
const VALID_TYPES:      readonly MsgType[]   = ['text', 'image', 'document', 'video', 'audio', 'location', 'list']
const VALID_DIRECTIONS: readonly Direction[] = ['inbound', 'outbound']

/**
 * GET /api/wablas/reports/messages
 *
 * Paginated message history with optional filters.
 *
 * Query params:
 *   phone     — filter by recipient/sender phone
 *   date      — YYYY-MM-DD, filter by created_at calendar day (UTC)
 *   status    — pending | sent | delivered | read | failed
 *   type      — text | image | document | video | audio | location | list
 *   direction — inbound | outbound
 *   page      — page number (default: 1)
 *   limit     — page size, max 100 (default: 20)
 *
 * Response 200:
 *   { data: Message[], total, page, totalPages }
 */
export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const sp = new URL(request.url).searchParams

  const phone     = sp.get('phone')  ?? undefined
  const date      = sp.get('date')   ?? undefined
  const rawStatus = sp.get('status') ?? undefined
  const rawType   = sp.get('type')   ?? undefined
  const rawDir    = sp.get('direction') ?? undefined
  const page      = parseInt(sp.get('page')  ?? '1',  10)
  const limit     = parseInt(sp.get('limit') ?? '20', 10)

  // Validate enum params
  if (rawStatus && !(VALID_STATUSES as readonly string[]).includes(rawStatus)) {
    return badRequest(`status must be one of: ${VALID_STATUSES.join(', ')}`)
  }
  if (rawType && !(VALID_TYPES as readonly string[]).includes(rawType)) {
    return badRequest(`type must be one of: ${VALID_TYPES.join(', ')}`)
  }
  if (rawDir && !(VALID_DIRECTIONS as readonly string[]).includes(rawDir)) {
    return badRequest(`direction must be one of: ${VALID_DIRECTIONS.join(', ')}`)
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return badRequest('date must be in YYYY-MM-DD format')
  }

  try {
    const result = await queryMessagesReport(auth.user.id, {
      phone,
      date,
      status:      rawStatus as MsgStatus | undefined,
      messageType: rawType   as MsgType   | undefined,
      direction:   rawDir    as Direction  | undefined,
      page:  isNaN(page)  ? 1  : Math.max(1, page),
      limit: isNaN(limit) ? 20 : Math.min(100, Math.max(1, limit)),
    })

    return ok({
      data:       result.data,
      total:      result.total,
      page:       result.page,
      totalPages: result.totalPages,
    })
  } catch (err) {
    return fromCaughtError(err, 'GET /api/wablas/reports/messages')
  }
}
