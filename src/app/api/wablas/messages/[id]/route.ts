import { NextRequest } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { ok, notFound, badRequest, fromCaughtError } from '@/lib/response'
import {
  getWablasMessageById,
  softDeleteWablasMessage,
} from '@/db/queries/wablas-messages'
import type { Database } from '@/types/database'

type MessageRow = Database['public']['Tables']['wablas_messages']['Row']

// ─── Shared param type ────────────────────────────────────────────────────────

interface RouteContext {
  params: Promise<{ id: string }>
}

// ─── GET /api/wablas/messages/[id] ───────────────────────────────────────────

/**
 * Retrieve full details of a single `wablas_messages` row owned by the caller.
 *
 * Path param:
 *   id — UUID of the wablas_messages record
 *
 * Response 200:
 *   { success: true, data: MessageRow }
 *
 * Response 404:
 *   When the message does not exist, belongs to another user, or has been
 *   soft-deleted.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  // ── 1. Auth ────────────────────────────────────────────────────────────────
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  // ── 2. Resolve route param ─────────────────────────────────────────────────
  const { id } = await context.params
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return badRequest('id must be a valid UUID')
  }

  // ── 3. Fetch from DB ───────────────────────────────────────────────────────
  try {
    const message = await getWablasMessageById(id, auth.user.id)
    if (!message) return notFound('Message not found')

    return ok<MessageRow>(message)
  } catch (err) {
    return fromCaughtError(err, 'GET /api/wablas/messages/[id]')
  }
}

// ─── DELETE /api/wablas/messages/[id] ────────────────────────────────────────

/**
 * Soft-delete a `wablas_messages` record owned by the caller.
 *
 * The row is not physically removed from the database.  Instead, a sentinel
 * value is written to `error_message` so that all read paths treat the record
 * as gone.  A future migration should add a `deleted_at TIMESTAMPTZ` column
 * for cleaner semantics.
 *
 * Path param:
 *   id — UUID of the wablas_messages record
 *
 * Response 200:
 *   { success: true, data: { id, deletedAt } }
 *
 * Response 404:
 *   When the message does not exist or belongs to another user.
 */
export async function DELETE(request: NextRequest, context: RouteContext) {
  // ── 1. Auth ────────────────────────────────────────────────────────────────
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  // ── 2. Resolve route param ─────────────────────────────────────────────────
  const { id } = await context.params
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return badRequest('id must be a valid UUID')
  }

  // ── 3. Verify ownership before deleting ────────────────────────────────────
  try {
    const existing = await getWablasMessageById(id, auth.user.id)
    if (!existing) return notFound('Message not found')

    await softDeleteWablasMessage(id, auth.user.id)

    console.info('[wablas/messages] soft-deleted', { userId: auth.user.id, messageId: id })

    return ok(
      { id, deletedAt: new Date().toISOString() },
      'Message deleted'
    )
  } catch (err) {
    return fromCaughtError(err, 'DELETE /api/wablas/messages/[id]')
  }
}
