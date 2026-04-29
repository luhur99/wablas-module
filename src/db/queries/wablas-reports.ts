import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'

type MsgRow     = Database['public']['Tables']['wablas_messages']['Row']
type ContactRow = Database['public']['Tables']['wablas_contacts']['Row']
type SchedRow   = Database['public']['Tables']['wablas_schedules']['Row']

// ─── Messages report ──────────────────────────────────────────────────────────

export interface MessagesReportOpts {
  phone?:       string
  date?:        string               // YYYY-MM-DD — filter by created_at calendar day (UTC)
  status?:      MsgRow['status']
  messageType?: MsgRow['message_type']
  direction?:   MsgRow['direction']
  messageIds?:  string[]             // filter by specific local UUIDs
  page?:        number
  limit?:       number
}

export interface MessagesReportResult {
  data:       MsgRow[]
  total:      number
  page:       number
  limit:      number
  totalPages: number
}

export async function queryMessagesReport(
  userId: string,
  opts: MessagesReportOpts = {}
): Promise<MessagesReportResult> {
  const db    = createServiceClient()
  const page  = Math.max(1, opts.page  ?? 1)
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20))
  const from  = (page - 1) * limit
  const to    = from + limit - 1

  let q = db
    .from('wablas_messages')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .neq('error_message', '__deleted__')
    .order('created_at', { ascending: false })
    .range(from, to)

  if (opts.phone)       q = q.eq('phone',        opts.phone)
  if (opts.status)      q = q.eq('status',        opts.status)
  if (opts.messageType) q = q.eq('message_type',  opts.messageType)
  if (opts.direction)   q = q.eq('direction',     opts.direction)

  if (opts.date) {
    // Filter by a single calendar day — convert YYYY-MM-DD to [start, end) UTC range
    const start = `${opts.date}T00:00:00.000Z`
    const end   = `${opts.date}T23:59:59.999Z`
    q = q.gte('created_at', start).lte('created_at', end)
  }

  if (opts.messageIds?.length) {
    q = q.in('id', opts.messageIds)
  }

  const { data, error, count } = await q
  if (error) throw new Error(`queryMessagesReport: ${error.message}`)

  const total = count ?? 0
  return { data: data ?? [], total, page, limit, totalPages: Math.ceil(total / limit) }
}

// ─── Today's messages (realtime) ──────────────────────────────────────────────

export interface TodayMessagesResult {
  data:  MsgRow[]
  total: number
  page:  number
  limit: number
}

export async function queryTodayMessages(
  userId: string,
  opts: Pick<MessagesReportOpts, 'messageIds' | 'page' | 'limit'> = {}
): Promise<TodayMessagesResult> {
  const db    = createServiceClient()
  const page  = Math.max(1, opts.page  ?? 1)
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20))
  const from  = (page - 1) * limit
  const to    = from + limit - 1

  const todayStart = new Date()
  todayStart.setUTCHours(0, 0, 0, 0)

  let q = db
    .from('wablas_messages')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .neq('error_message', '__deleted__')
    .gte('created_at', todayStart.toISOString())
    .order('created_at', { ascending: false })
    .range(from, to)

  if (opts.messageIds?.length) {
    q = q.in('id', opts.messageIds)
  }

  const { data, error, count } = await q
  if (error) throw new Error(`queryTodayMessages: ${error.message}`)

  return { data: data ?? [], total: count ?? 0, page, limit }
}

// ─── Schedules report ─────────────────────────────────────────────────────────

export interface SchedulesReportOpts {
  status?: SchedRow['status']
  date?:   string               // YYYY-MM-DD — filter by scheduled_at calendar day
  phone?:  string
  page?:   number
  limit?:  number
}

export interface SchedulesReportResult {
  data:       SchedRow[]
  total:      number
  page:       number
  limit:      number
  totalPages: number
}

export async function querySchedulesReport(
  userId: string,
  opts: SchedulesReportOpts = {}
): Promise<SchedulesReportResult> {
  const db    = createServiceClient()
  const page  = Math.max(1, opts.page  ?? 1)
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20))
  const from  = (page - 1) * limit
  const to    = from + limit - 1

  let q = db
    .from('wablas_schedules')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .order('scheduled_at', { ascending: true })
    .range(from, to)

  if (opts.status) q = q.eq('status', opts.status)
  if (opts.phone)  q = q.eq('phone',  opts.phone)

  if (opts.date) {
    const start = `${opts.date}T00:00:00.000Z`
    const end   = `${opts.date}T23:59:59.999Z`
    q = q.gte('scheduled_at', start).lte('scheduled_at', end)
  }

  const { data, error, count } = await q
  if (error) throw new Error(`querySchedulesReport: ${error.message}`)

  const total = count ?? 0
  return { data: data ?? [], total, page, limit, totalPages: Math.ceil(total / limit) }
}

// ─── Contact statistics ───────────────────────────────────────────────────────

export interface ContactStats {
  totalContacts:       number
  activeContacts:      number
  newContacts:         number
  inactiveContacts:    number
  blacklistedContacts: number
}

export async function queryContactStats(userId: string): Promise<ContactStats> {
  const db = createServiceClient()

  // Run four count queries in parallel — one per status value
  const [allRes, activeRes, newRes, inactiveRes, blacklistedRes] = await Promise.all([
    db.from('wablas_contacts').select('*', { count: 'exact', head: true }).eq('user_id', userId),
    db.from('wablas_contacts').select('*', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'active'),
    db.from('wablas_contacts').select('*', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'new'),
    db.from('wablas_contacts').select('*', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'inactive'),
    db.from('wablas_contacts').select('*', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'blacklisted'),
  ])

  for (const res of [allRes, activeRes, newRes, inactiveRes, blacklistedRes]) {
    if (res.error) throw new Error(`queryContactStats: ${res.error.message}`)
  }

  return {
    totalContacts:       allRes.count         ?? 0,
    activeContacts:      activeRes.count      ?? 0,
    newContacts:         newRes.count         ?? 0,
    inactiveContacts:    inactiveRes.count    ?? 0,
    blacklistedContacts: blacklistedRes.count ?? 0,
  }
}

// ─── Dashboard metrics ────────────────────────────────────────────────────────

export interface DashboardMetrics {
  totalMessages:   number
  todaysMessages:  number
  pendingMessages: number
  sentMessages:    number
  failedMessages:  number
  scheduledCount:  number
  activeContacts:  number
}

export async function queryDashboardMetrics(userId: string): Promise<DashboardMetrics> {
  const db = createServiceClient()

  const todayStart = new Date()
  todayStart.setUTCHours(0, 0, 0, 0)

  const base = db.from('wablas_messages').select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
    .neq('error_message', '__deleted__')

  const [
    totalRes,
    todayRes,
    pendingRes,
    sentRes,
    failedRes,
    scheduledRes,
    activeContactsRes,
  ] = await Promise.all([
    base,
    db.from('wablas_messages').select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .neq('error_message', '__deleted__')
      .gte('created_at', todayStart.toISOString()),
    db.from('wablas_messages').select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'pending'),
    db.from('wablas_messages').select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'sent'),
    db.from('wablas_messages').select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'failed'),
    db.from('wablas_schedules').select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'new'),
    db.from('wablas_contacts').select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'active'),
  ])

  for (const res of [totalRes, todayRes, pendingRes, sentRes, failedRes, scheduledRes, activeContactsRes]) {
    if (res.error) throw new Error(`queryDashboardMetrics: ${res.error.message}`)
  }

  return {
    totalMessages:   totalRes.count         ?? 0,
    todaysMessages:  todayRes.count         ?? 0,
    pendingMessages: pendingRes.count       ?? 0,
    sentMessages:    sentRes.count          ?? 0,
    failedMessages:  failedRes.count        ?? 0,
    scheduledCount:  scheduledRes.count     ?? 0,
    activeContacts:  activeContactsRes.count ?? 0,
  }
}
