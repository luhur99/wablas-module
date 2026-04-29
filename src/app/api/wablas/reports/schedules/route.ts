import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { ok, badRequest, fromCaughtError } from '@/lib/response'
import { querySchedulesReport } from '@/db/queries/wablas-reports'
import type { Database } from '@/types/database'

type SchedStatus = Database['public']['Tables']['wablas_schedules']['Row']['status']

const VALID_STATUSES: readonly SchedStatus[] = ['new', 'sent', 'canceled', 'failed']

/**
 * GET /api/wablas/reports/schedules
 *
 * Paginated schedule list with optional filters.
 *
 * Query params:
 *   status — new | sent | canceled | failed
 *   date   — YYYY-MM-DD, filter by scheduled_at calendar day (UTC)
 *   phone  — filter by recipient phone
 *   page   — page number (default: 1)
 *   limit  — page size, max 100 (default: 20)
 *
 * Response 200:
 *   { data: ScheduleRow[], total, page, totalPages, metadata: { statusBreakdown } }
 */
export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const sp = new URL(request.url).searchParams

  const rawStatus = sp.get('status') ?? undefined
  const date      = sp.get('date')   ?? undefined
  const phone     = sp.get('phone')  ?? undefined
  const page      = parseInt(sp.get('page')  ?? '1',  10)
  const limit     = parseInt(sp.get('limit') ?? '20', 10)

  if (rawStatus && !(VALID_STATUSES as readonly string[]).includes(rawStatus)) {
    return badRequest(`status must be one of: ${VALID_STATUSES.join(', ')}`)
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return badRequest('date must be in YYYY-MM-DD format')
  }

  try {
    const result = await querySchedulesReport(auth.user.id, {
      status: rawStatus as SchedStatus | undefined,
      date,
      phone,
      page:  isNaN(page)  ? 1  : Math.max(1, page),
      limit: isNaN(limit) ? 20 : Math.min(100, Math.max(1, limit)),
    })

    return ok({
      data:       result.data,
      total:      result.total,
      page:       result.page,
      totalPages: result.totalPages,
      metadata: {
        filters: { status: rawStatus, date, phone },
      },
    })
  } catch (err) {
    return fromCaughtError(err, 'GET /api/wablas/reports/schedules')
  }
}
