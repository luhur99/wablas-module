import { requireAuth } from '@/lib/auth'
import { ok, fromCaughtError } from '@/lib/response'
import { queryDashboardMetrics } from '@/db/queries/wablas-reports'

/**
 * GET /api/wablas/reports/dashboard
 *
 * Summary metrics for the authenticated user's WhatsApp activity.
 * All counts are pulled in a single parallel query fan-out for low latency.
 *
 * Response 200:
 *   {
 *     totalMessages:   number   — all-time messages (excluding soft-deleted)
 *     todaysMessages:  number   — messages created today (UTC)
 *     pendingMessages: number   — status = pending
 *     sentMessages:    number   — status = sent
 *     failedMessages:  number   — status = failed
 *     scheduledCount:  number   — upcoming schedules (status = new)
 *     activeContacts:  number   — contacts with status = active
 *     agents:          number   — always 0 (no agent list endpoint available)
 *   }
 */
export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const metrics = await queryDashboardMetrics(auth.user.id)

    return ok({
      ...metrics,
      // agents requires a Wablas API endpoint not yet implemented
      agents: 0,
    })
  } catch (err) {
    return fromCaughtError(err, 'GET /api/wablas/reports/dashboard')
  }
}
