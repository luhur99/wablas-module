import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { ok, fromCaughtError } from '@/lib/response'
import { getWablasService, WablasError } from '@/lib/wablas.service'
import { queryTodayMessages } from '@/db/queries/wablas-reports'
import type { WablasRealtimeReport } from '@/types/wablas'

/**
 * GET /api/wablas/reports/realtime
 *
 * Returns today's local messages combined with live Wablas realtime stats.
 *
 * Query params:
 *   page       — page number for today's messages (default: 1)
 *   limit      — page size, max 100 (default: 20)
 *   messageIds — comma-separated local message UUIDs to narrow the results
 *
 * Response 200:
 *   {
 *     data:       Message[],
 *     total:      number,
 *     page:       number,
 *     todayOnly:  true,
 *     wablasStats: WablasRealtimeReport | null
 *   }
 */
export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const sp = new URL(request.url).searchParams

  const page  = parseInt(sp.get('page')  ?? '1',  10)
  const limit = parseInt(sp.get('limit') ?? '20', 10)

  // Parse optional comma-separated message IDs
  const rawIds   = sp.get('messageIds') ?? ''
  const messageIds = rawIds
    ? rawIds.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined

  try {
    // Fetch today's local messages and live Wablas stats in parallel
    const [localResult, wablasStats] = await Promise.all([
      queryTodayMessages(auth.user.id, {
        messageIds,
        page:  isNaN(page)  ? 1  : Math.max(1, page),
        limit: isNaN(limit) ? 20 : Math.min(100, Math.max(1, limit)),
      }),
      fetchWablasStats(),
    ])

    return ok({
      data:        localResult.data,
      total:       localResult.total,
      page:        localResult.page,
      todayOnly:   true,
      wablasStats,
    })
  } catch (err) {
    return fromCaughtError(err, 'GET /api/wablas/reports/realtime')
  }
}

/** Fetch live stats from Wablas API, returning null on any failure. */
async function fetchWablasStats(): Promise<WablasRealtimeReport | null> {
  try {
    const wablas = getWablasService()
    return await wablas.getRealtimeReport()
  } catch (err) {
    const reason = err instanceof WablasError ? err.message : String(err)
    console.warn('[wablas/reports/realtime] Wablas API unreachable, returning null stats', { reason })
    return null
  }
}
