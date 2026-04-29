import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'
import type { PaginationParams, PaginatedResponse } from '@/types'

type WablasMessage = Database['public']['Tables']['wablas_messages']['Row']
type WablasMessageInsert = Database['public']['Tables']['wablas_messages']['Insert']
type WablasMessageUpdate = Database['public']['Tables']['wablas_messages']['Update']
type MessagesRow = Database['public']['Tables']['messages']['Row']
type MessagesInsert = Database['public']['Tables']['messages']['Insert']
type MessagesUpdate = Database['public']['Tables']['messages']['Update']

type LegacyMessageInsert = {
  user_id?: string
  phone: string
  message: string
  status?: WablasMessage['status']
  direction?: WablasMessage['direction']
  wablas_id?: string | null
  ref_id?: string | null
  media_url?: string | null
  caption?: string | null
  message_type?: WablasMessage['message_type']
}

type LegacyMessageUpdate = {
  status?: WablasMessage['status']
  wablas_id?: string | null
  error_message?: string | null
}

function isMissingWablasMessagesTable(error: { message?: string } | null): boolean {
  if (!error?.message) return false
  return error.message.includes("public.wablas_messages")
}

async function resolveUserId(explicitUserId?: string): Promise<string> {
  if (explicitUserId) return explicitUserId

  if (process.env.DEFAULT_WABLAS_USER_ID) {
    return process.env.DEFAULT_WABLAS_USER_ID
  }

  const supabase = createServiceClient()
  const { data: activeData } = await supabase
    .from('wablas_config')
    .select('user_id')
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  if (activeData?.user_id) {
    return activeData.user_id
  }

  const { data: fallbackData, error: fallbackError } = await supabase
    .from('wablas_config')
    .select('user_id')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (fallbackError || !fallbackData?.user_id) {
    throw new Error(
      'Unable to resolve user_id for legacy messages endpoint. Set DEFAULT_WABLAS_USER_ID or create an active wablas_config row.'
    )
  }

  return fallbackData.user_id
}

function mapLegacyInsertToWablas(payload: LegacyMessageInsert, userId: string): WablasMessageInsert {
  return {
    user_id: userId,
    phone: payload.phone,
    direction: payload.direction ?? 'outbound',
    message_text: payload.message,
    message_type: payload.message_type ?? 'text',
    media_url: payload.media_url ?? null,
    caption: payload.caption ?? null,
    status: payload.status ?? 'pending',
    wablas_message_id: payload.wablas_id ?? null,
    ref_id: payload.ref_id ?? null,
  }
}

export async function insertMessage(payload: LegacyMessageInsert): Promise<WablasMessage> {
  const supabase = createServiceClient()
  const userId = await resolveUserId(payload.user_id)
  const mappedPayload = mapLegacyInsertToWablas(payload, userId)

  const { data, error } = await supabase
    .from('wablas_messages')
    .insert(mappedPayload)
    .select()
    .single()

  if (error && isMissingWablasMessagesTable(error)) {
    const legacyPayload: MessagesInsert = {
      phone: payload.phone,
      message: payload.message,
      status: payload.status ?? 'pending',
      direction: payload.direction ?? 'outbound',
      wablas_id: payload.wablas_id ?? null,
      metadata: null,
    }

    const legacyResult = await supabase
      .from('messages')
      .insert(legacyPayload)
      .select()
      .single()

    if (legacyResult.error) throw new Error(legacyResult.error.message)

    const mappedLegacy: WablasMessage = {
      id: legacyResult.data.id,
      user_id: userId,
      contact_id: null,
      phone: legacyResult.data.phone,
      direction: legacyResult.data.direction,
      message_text: legacyResult.data.message,
      message_type: payload.message_type ?? 'text',
      media_url: payload.media_url ?? null,
      media_id: null,
      caption: payload.caption ?? null,
      status: legacyResult.data.status,
      wablas_message_id: legacyResult.data.wablas_id,
      ref_id: payload.ref_id ?? null,
      error_message: null,
      created_at: legacyResult.data.created_at,
      updated_at: legacyResult.data.updated_at,
    }

    return mappedLegacy
  }

  if (error) throw new Error(error.message)
  return data
}

export async function updateMessageStatus(
  id: string,
  update: LegacyMessageUpdate
): Promise<WablasMessage> {
  const supabase = createServiceClient()
  const mappedUpdate: WablasMessageUpdate = {
    status: update.status,
    wablas_message_id: update.wablas_id ?? undefined,
    error_message: update.error_message ?? undefined,
  }

  const { data, error } = await supabase
    .from('wablas_messages')
    .update(mappedUpdate)
    .eq('id', id)
    .select()
    .single()

  if (error && isMissingWablasMessagesTable(error)) {
    const legacyUpdate: MessagesUpdate = {
      status: update.status,
      wablas_id: update.wablas_id ?? undefined,
    }

    const legacyResult = await supabase
      .from('messages')
      .update(legacyUpdate)
      .eq('id', id)
      .select()
      .single()

    if (legacyResult.error) throw new Error(legacyResult.error.message)

    const mappedLegacy: WablasMessage = {
      id: legacyResult.data.id,
      user_id: process.env.DEFAULT_WABLAS_USER_ID ?? '',
      contact_id: null,
      phone: legacyResult.data.phone,
      direction: legacyResult.data.direction,
      message_text: legacyResult.data.message,
      message_type: 'text',
      media_url: null,
      media_id: null,
      caption: null,
      status: legacyResult.data.status,
      wablas_message_id: legacyResult.data.wablas_id,
      ref_id: null,
      error_message: update.error_message ?? null,
      created_at: legacyResult.data.created_at,
      updated_at: legacyResult.data.updated_at,
    }

    return mappedLegacy
  }

  if (error) throw new Error(error.message)
  return data
}

export async function getMessages(
  params: PaginationParams & { phone?: string; status?: string }
): Promise<PaginatedResponse<WablasMessage>> {
  const supabase = createServiceClient()
  const { page = 1, pageSize = 20, phone, status } = params

  let query = supabase
    .from('wablas_messages')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1)

  if (phone) query = query.eq('phone', phone)
  if (status) query = query.eq('status', status as WablasMessage['status'])

  const { data, error, count } = await query

  if (error && isMissingWablasMessagesTable(error)) {
    let legacyQuery = supabase
      .from('messages')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1)

    if (phone) legacyQuery = legacyQuery.eq('phone', phone)
    if (status) legacyQuery = legacyQuery.eq('status', status as MessagesRow['status'])

    const legacyResult = await legacyQuery
    if (legacyResult.error) throw new Error(legacyResult.error.message)

    const mappedRows: WablasMessage[] = (legacyResult.data ?? []).map((row) => ({
      id: row.id,
      user_id: process.env.DEFAULT_WABLAS_USER_ID ?? '',
      contact_id: null,
      phone: row.phone,
      direction: row.direction,
      message_text: row.message,
      message_type: 'text',
      media_url: null,
      media_id: null,
      caption: null,
      status: row.status,
      wablas_message_id: row.wablas_id,
      ref_id: null,
      error_message: null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }))

    return {
      data: mappedRows,
      total: legacyResult.count ?? 0,
      page,
      pageSize,
      totalPages: Math.ceil((legacyResult.count ?? 0) / pageSize),
    }
  }

  if (error) throw new Error(error.message)

  return {
    data: data ?? [],
    total: count ?? 0,
    page,
    pageSize,
    totalPages: Math.ceil((count ?? 0) / pageSize),
  }
}
