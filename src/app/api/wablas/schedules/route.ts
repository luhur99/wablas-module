import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { validateBody } from '@/lib/validation'
import { ok, created, badRequest, serverError } from '@/lib/response'
import { getWablasService, WablasError } from '@/lib/wablas.service'
import { sanitizeMessage, localToUtc } from '@/lib/utils'
import { insertSchedule, listSchedules } from '@/db/queries/wablas-schedules'
import type { Database } from '@/types/database'

type ScheduleRow  = Database['public']['Tables']['wablas_schedules']['Row']
type MessageType  = ScheduleRow['message_type']

const VALID_STATUSES = ['new', 'sent', 'canceled', 'failed'] as const
type ScheduleStatus = typeof VALID_STATUSES[number]

// ─── POST /api/wablas/schedules ───────────────────────────────────────────────

/**
 * Create a scheduled WhatsApp message.
 *
 * Body:
 *   phone        — destination phone number
 *   message      — text body
 *   date         — YYYY-MM-DD (in the given timezone)
 *   time         — HH:mm or HH:mm:ss (in the given timezone)
 *   timezone     — IANA timezone identifier (e.g. 'Asia/Jakarta')
 *   message_type — optional, defaults to 'text'
 *   media_url    — optional media URL for non-text types
 *   caption      — optional caption for media messages
 *
 * Response 201:
 *   { success: true, data: { scheduleId, scheduledAt, phone, status } }
 */
export async function POST(request: NextRequest) {
  // ── 1. Auth ──────────────────────────────────────────────────────────────────
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  // ── 2. Parse body ────────────────────────────────────────────────────────────
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return badRequest('Request body must be valid JSON')
  }

  // ── 3. Validate ──────────────────────────────────────────────────────────────
  const v = validateBody(body, {
    phone:     { type: 'phone',    label: 'phone' },
    message:   { type: 'string',   label: 'message',   opts: { maxLength: 4096 } },
    date:      { type: 'date',     label: 'date' },
    time:      { type: 'time',     label: 'time' },
    timezone:  { type: 'timezone', label: 'timezone' },
    media_url: { type: 'url',      label: 'media_url', optional: true },
    caption:   { type: 'string',   label: 'caption',   optional: true, opts: { maxLength: 1024 } },
  })
  if (!v.ok) return badRequest(v.errors)

  const { phone, message, date, time, timezone } = v.values as {
    phone: string; message: string; date: string; time: string; timezone: string
  }
  const media_url    = v.values.media_url as string | undefined
  const caption      = v.values.caption   as string | undefined
  const message_type = (
    typeof body.message_type === 'string' ? body.message_type : 'text'
  ) as MessageType
  const cleanMsg = sanitizeMessage(message)

  // ── 4. Convert local time to UTC for DB storage ───────────────────────────────
  const scheduledAt = localToUtc(date, time, timezone)

  // ── 5. Call Wablas schedule API ──────────────────────────────────────────────
  let wablasScheduleId: string | null = null
  try {
    const wablas = getWablasService()
    const result = await wablas.scheduleMessage(phone, cleanMsg, date, time, timezone)
    wablasScheduleId = result.data?.id ?? null
  } catch (err) {
    const reason = err instanceof WablasError ? err.message : 'Wablas schedule API call failed'
    console.error('[wablas/schedules] failed to create schedule', { userId: auth.user.id, reason })
    return serverError(reason)
  }

  // ── 6. Persist to DB ─────────────────────────────────────────────────────────
  const row = await insertSchedule({
    user_id:            auth.user.id,
    phone,
    message_text:       cleanMsg,
    message_type,
    media_url:          media_url ?? null,
    caption:            caption   ?? null,
    scheduled_at:       scheduledAt,
    timezone,
    status:             'new',
    wablas_schedule_id: wablasScheduleId,
  })

  return created(
    {
      scheduleId:  row.id,
      scheduledAt: row.scheduled_at,
      phone:       row.phone,
      status:      row.status,
    },
    'Schedule created successfully'
  )
}

// ─── GET /api/wablas/schedules ────────────────────────────────────────────────

/**
 * List scheduled messages for the authenticated user.
 *
 * Query params:
 *   status — filter by schedule status (new | sent | canceled | failed)
 *   phone  — filter by recipient phone number
 *   page   — page number (default: 1)
 *   limit  — page size, max 100 (default: 20)
 *
 * Response 200:
 *   { success: true, data: { schedules: ScheduleRow[], pagination: { total, page, limit, pages } } }
 */
export async function GET(request: NextRequest) {
  // ── 1. Auth ──────────────────────────────────────────────────────────────────
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  // ── 2. Parse query params ────────────────────────────────────────────────────
  const { searchParams } = new URL(request.url)
  const rawStatus = searchParams.get('status') ?? undefined
  const phone     = searchParams.get('phone')  ?? undefined
  const page      = parseInt(searchParams.get('page')  ?? '1',  10)
  const limit     = parseInt(searchParams.get('limit') ?? '20', 10)

  if (rawStatus && !(VALID_STATUSES as readonly string[]).includes(rawStatus)) {
    return badRequest(`status must be one of: ${VALID_STATUSES.join(', ')}`)
  }

  const status = rawStatus as ScheduleStatus | undefined

  // ── 3. Fetch from DB ─────────────────────────────────────────────────────────
  const result = await listSchedules(auth.user.id, {
    status,
    phone,
    page:  isNaN(page)  ? 1  : Math.max(1, page),
    limit: isNaN(limit) ? 20 : Math.min(100, Math.max(1, limit)),
  })

  return ok({
    schedules:  result.data,
    pagination: {
      total: result.total,
      page:  result.page,
      limit: result.limit,
      pages: Math.ceil(result.total / result.limit),
    },
  })
}
