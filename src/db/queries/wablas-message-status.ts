import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'

type StatusRow    = Database['public']['Tables']['wablas_message_status']['Row']
type StatusInsert = Database['public']['Tables']['wablas_message_status']['Insert']
type MsgRow       = Database['public']['Tables']['wablas_messages']['Row']

/** Append one status-change event to the audit log. */
export async function insertMessageStatus(payload: StatusInsert): Promise<StatusRow> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_message_status')
    .insert(payload)
    .select()
    .single()

  if (error) throw new Error(`insertMessageStatus: ${error.message}`)
  return data
}

/**
 * Look up a local wablas_messages row by the Wablas-assigned message ID.
 * Returns null when no matching row exists (e.g. status update for a message
 * sent from another session before this module was active).
 */
export async function findMessageByWablasId(
  wablasMessageId: string
): Promise<MsgRow | null> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_messages')
    .select('*')
    .eq('wablas_message_id', wablasMessageId)
    .single()

  if (error?.code === 'PGRST116') return null
  if (error) throw new Error(`findMessageByWablasId: ${error.message}`)
  return data
}

/**
 * Update a message's delivery status and record the status-change event.
 * Both writes are performed sequentially; if the status record insert fails the
 * message row is still updated (the audit log is best-effort).
 */
export async function applyMessageStatusUpdate(
  messageId: string,
  newStatus: StatusInsert['status'],
  statusTimestamp: string,
  errorMsg?: string
): Promise<void> {
  const db = createServiceClient()

  // 1. Update the canonical status on the message row
  const { error: msgErr } = await db
    .from('wablas_messages')
    .update({
      status: newStatus,
      ...(errorMsg ? { error_message: errorMsg } : {}),
    })
    .eq('id', messageId)

  if (msgErr) throw new Error(`applyMessageStatusUpdate (message): ${msgErr.message}`)

  // 2. Append to the immutable audit log
  await insertMessageStatus({
    message_id:       messageId,
    status:           newStatus,
    status_timestamp: statusTimestamp,
    error_message:    errorMsg ?? null,
  })
}
