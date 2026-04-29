import { requireAuth } from '@/lib/auth'
import { ok, fromCaughtError } from '@/lib/response'
import { queryContactStats } from '@/db/queries/wablas-reports'

/**
 * GET /api/wablas/reports/contacts
 *
 * Contact statistics for the authenticated user.
 *
 * Response 200:
 *   {
 *     totalContacts:       number,
 *     activeContacts:      number,
 *     newContacts:         number,
 *     inactiveContacts:    number,
 *     blacklistedContacts: number
 *   }
 */
export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const stats = await queryContactStats(auth.user.id)
    return ok(stats)
  } catch (err) {
    return fromCaughtError(err, 'GET /api/wablas/reports/contacts')
  }
}
