import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { validateBody } from '@/lib/validation'
import { ok, badRequest, notFound, serverError } from '@/lib/response'
import { getWablasService, WablasError } from '@/lib/wablas.service'
import { sanitizeMessage, localToUtc } from '@/lib/utils'
import {
  getScheduleById,
  updateScheduleRow,
  cancelScheduleRow,
} from '@/db/queries/wablas-schedules'
import type { WablasScheduleUpdatePayload } from '@/types/wablas'

// ─── Route context ────────────────────────────────────────────────────────────

interface RouteContext {
  params: Promise<{ id: string }>
}

// ─── GET /api/wablas/schedules/[id] ──────────────────────────────────────────

/**
 * Fetch a single scheduled message owned by the authenticated user.
 *
 * Response 200: full schedule row
 * Response 404: not found or not owned by caller
 */
export async function GET(_req: NextRequest, context: RouteContext) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const { id } = await context.params
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return badRequest('id must be a valid UUID')
  }

  const schedule = await getScheduleById(id, auth.user.id)
  if (!schedule) return notFound('Schedule not found')

  return ok(schedule)
}

// ─── PUT /api/wablas/schedules/[id] ──────────────────────────────────────────

/**
 * Update a pending scheduled message.
 *
 * Only schedules with status 'new' may be modified.
 *
 * Body (all fields optional; at least one required):
 *   message  — new message text
 *   date     — new date YYYY-MM-DD (in the schedule's timezone)
 *   time     — new time HH:mm or HH:mm:ss (in the schedule's timezone)
 *   timezone — new IANA timezone
 *
 * Response 200: updated schedule row
 * Response 400: no editable fields supplied, or schedule is not 'new'
 * Response 404: not found
 */
export async function PUT(request: NextRequest, context: RouteContext) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const { id } = await context.params
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return badRequest('id must be a valid UUID')
  }

  const schedule = await getScheduleById(id, auth.user.id)
  if (!schedule) return notFound('Schedule not found')

  if (schedule.status !== 'new') {
    return badRequest(
      `Only 'new' schedules can be updated (current status: ${schedule.status})`
    )
  }

  // ── Parse body ───────────────────────────────────────────────────────────────
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return badRequest('Request body must be valid JSON')
  }

  const v = validateBody(body, {
    message:  { type: 'string',   label: 'message',  optional: true, opts: { maxLength: 4096 } },
    date:     { type: 'date',     label: 'date',     optional: true },
    time:     { type: 'time',     label: 'time',     optional: true },
    timezone: { type: 'timezone', label: 'timezone', optional: true },
  })
  if (!v.ok) return badRequest(v.errors)

  const { message, date, time, timezone } = v.values as {
    message?: string; date?: string; time?: string; timezone?: string
  }

  if (!message && !date && !time && !timezone) {
    return badRequest('At least one field (message, date, time, timezone) must be provided')
  }

  // ── Build Wablas payload ──────────────────────────────────────────────────────
  const wablasUpdate: WablasScheduleUpdatePayload = {}
  if (message)  wablasUpdate.message       = sanitizeMessage(message)
  if (date)     wablasUpdate.scheduledDate = date
  if (time)     wablasUpdate.scheduledTime = time
  if (timezone) wablasUpdate.timezone      = timezone as WablasScheduleUpdatePayload['timezone']

  // ── Recompute UTC scheduledAt ─────────────────────────────────────────────────
  const resolvedDate = date     ?? schedule.scheduled_at.slice(0, 10)
  const resolvedTime = time     ?? schedule.scheduled_at.slice(11, 19)
  const resolvedTz   = timezone ?? schedule.timezone
  const scheduledAt  = localToUtc(resolvedDate, resolvedTime, resolvedTz)

  // ── Call Wablas ───────────────────────────────────────────────────────────────
  if (schedule.wablas_schedule_id) {
    try {
      const wablas = getWablasService()
      await wablas.updateSchedule(schedule.wablas_schedule_id, wablasUpdate)
    } catch (err) {
      const reason = err instanceof WablasError ? err.message : 'Wablas update failed'
      return serverError(reason)
    }
  }

  // ── Persist to DB ─────────────────────────────────────────────────────────────
  const patch: Record<string, unknown> = { scheduled_at: scheduledAt }
  if (message)  patch.message_text = sanitizeMessage(message)
  if (timezone) patch.timezone     = timezone

  const updated = await updateScheduleRow(id, auth.user.id, patch)
  return ok(updated, 'Schedule updated successfully')
}

// ─── DELETE /api/wablas/schedules/[id] ───────────────────────────────────────

/**
 * Cancel a scheduled message.
 *
 * Calls the Wablas cancel API (best-effort) then marks the local record
 * as 'canceled'.  Already-sent or already-canceled schedules are rejected.
 *
 * Response 200: { scheduleId, status: 'canceled' }
 * Response 400: schedule already sent or canceled
 * Response 404: not found
 */
export async function DELETE(_req: NextRequest, context: RouteContext) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const { id } = await context.params
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return badRequest('id must be a valid UUID')
  }

  const schedule = await getScheduleById(id, auth.user.id)
  if (!schedule) return notFound('Schedule not found')

  if (schedule.status === 'canceled') {
    return badRequest('Schedule is already canceled')
  }
  if (schedule.status === 'sent') {
    return badRequest('Cannot cancel a schedule that has already been sent')
  }

  // ── Call Wablas cancel (best-effort) ──────────────────────────────────────────
  if (schedule.wablas_schedule_id) {
    try {
      const wablas = getWablasService()
      await wablas.cancelSchedule(schedule.wablas_schedule_id)
    } catch (err) {
      const reason = err instanceof WablasError ? err.message : 'Wablas cancel call failed'
      console.error('[wablas/schedules] Wablas cancel failed — still marking canceled in DB', {
        scheduleId: id,
        reason,
      })
      // Intentional fall-through: cancel in DB regardless of Wablas result
    }
  }

  // ── Mark canceled in DB ───────────────────────────────────────────────────────
  const canceled = await cancelScheduleRow(id, auth.user.id)

  return ok(
    { scheduleId: canceled.id, status: canceled.status },
    'Schedule canceled successfully'
  )
}
