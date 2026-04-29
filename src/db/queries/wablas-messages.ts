import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'

type Row    = Database['public']['Tables']['wablas_messages']['Row']
type Insert = Database['public']['Tables']['wablas_messages']['Insert']
type Update = Database['public']['Tables']['wablas_messages']['Update']

// ─── Write operations ─────────────────────────────────────────────────────────

export async function insertWablasMessage(payload: Insert): Promise<Row> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_messages')
    .insert(payload)
    .select()
    .single()

  if (error) throw new Error(`insertWablasMessage: ${error.message}`)
  return data
}

export async function updateWablasMessage(
  id: string,
  userId: string,
  patch: Update
): Promise<Row> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_messages')
    .update(patch)
    .eq('id', id)
    .eq('user_id', userId)   // enforce ownership even through service role
    .select()
    .single()

  if (error) throw new Error(`updateWablasMessage: ${error.message}`)
  return data
}

/** Mark a message as sent, storing the Wablas-assigned message ID. */
export async function markMessageSent(
  id: string,
  userId: string,
  wablasMessageId: string | null
): Promise<Row> {
  return updateWablasMessage(id, userId, {
    status: 'sent',
    wablas_message_id: wablasMessageId,
    error_message: null,
  })
}

/** Mark a message as failed, recording the error description. */
export async function markMessageFailed(
  id: string,
  userId: string,
  reason: string
): Promise<Row> {
  return updateWablasMessage(id, userId, {
    status: 'failed',
    error_message: reason,
  })
}

// ─── Read operations ──────────────────────────────────────────────────────────

export async function getWablasMessageById(
  id: string,
  userId: string
): Promise<Row | null> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_messages')
    .select('*')
    .eq('id', id)
    .eq('user_id', userId)
    // Treat rows marked as deleted by our sentinel as gone
    .neq('error_message', '__deleted__')
    .single()

  if (error?.code === 'PGRST116') return null   // not found
  if (error) throw new Error(`getWablasMessageById: ${error.message}`)
  return data
}

export interface ListMessagesParams {
  userId: string
  phone?: string
  status?: Row['status']
  messageType?: Row['message_type']
  page?: number
  pageSize?: number
}

export async function listWablasMessages(params: ListMessagesParams): Promise<{
  rows: Row[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}> {
  const db = createServiceClient()
  const { userId, phone, status, messageType, page = 1, pageSize = 20 } = params
  const from = (page - 1) * pageSize
  const to   = from + pageSize - 1

  let q = db
    .from('wablas_messages')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .neq('error_message', '__deleted__')
    .order('created_at', { ascending: false })
    .range(from, to)

  if (phone)       q = q.eq('phone', phone)
  if (status)      q = q.eq('status', status)
  if (messageType) q = q.eq('message_type', messageType)

  const { data, error, count } = await q
  if (error) throw new Error(`listWablasMessages: ${error.message}`)

  const total = count ?? 0
  return { rows: data ?? [], total, page, pageSize, totalPages: Math.ceil(total / pageSize) }
}

/**
 * Find the newest outbound message for a phone that has not yet been linked
 * to a Wablas message ID. Used as a fallback when webhook status payloads are
 * missing/late for the initial send response ID.
 */
export async function findLatestOutboundWithoutWablasId(
  userId: string,
  phone: string
): Promise<Row | null> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_messages')
    .select('*')
    .eq('user_id', userId)
    .eq('phone', phone)
    .eq('direction', 'outbound')
    .is('wablas_message_id', null)
    .in('status', ['pending', 'sent'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(`findLatestOutboundWithoutWablasId: ${error.message}`)
  return data
}

// ─── Soft-delete ──────────────────────────────────────────────────────────────

/**
 * Soft-delete a message by writing a sentinel to `error_message`.
 * The CHECK constraint on `status` does not allow a 'deleted' literal, so we
 * use this sentinel and filter it out in all read paths.
 *
 * A future migration should add `deleted_at TIMESTAMPTZ` for cleaner semantics.
 */
export async function softDeleteWablasMessage(
  id: string,
  userId: string
): Promise<Row> {
  return updateWablasMessage(id, userId, {
    error_message: '__deleted__',
  })
}
