import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'

type ScheduleRow    = Database['public']['Tables']['wablas_schedules']['Row']
type ScheduleInsert = Database['public']['Tables']['wablas_schedules']['Insert']
type ScheduleUpdate = Database['public']['Tables']['wablas_schedules']['Update']

/** Insert a new schedule record. */
export async function insertSchedule(payload: ScheduleInsert): Promise<ScheduleRow> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_schedules')
    .insert(payload)
    .select()
    .single()

  if (error) throw new Error(`insertSchedule: ${error.message}`)
  return data
}

/** Fetch a single schedule by id + user_id.  Returns null if not found. */
export async function getScheduleById(
  id: string,
  userId: string
): Promise<ScheduleRow | null> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_schedules')
    .select('*')
    .eq('id', id)
    .eq('user_id', userId)
    .single()

  if (error?.code === 'PGRST116') return null
  if (error) throw new Error(`getScheduleById: ${error.message}`)
  return data
}

export interface ListSchedulesOpts {
  status?: ScheduleRow['status']
  phone?:  string
  page?:   number
  limit?:  number
}

export interface SchedulesPage {
  data:  ScheduleRow[]
  total: number
  page:  number
  limit: number
}

/** List schedules for a user with optional status/phone filters and pagination. */
export async function listSchedules(
  userId: string,
  opts: ListSchedulesOpts = {}
): Promise<SchedulesPage> {
  const db    = createServiceClient()
  const page  = Math.max(1, opts.page  ?? 1)
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20))
  const from  = (page - 1) * limit
  const to    = from + limit - 1

  let query = db
    .from('wablas_schedules')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .order('scheduled_at', { ascending: true })
    .range(from, to)

  if (opts.status) query = query.eq('status', opts.status)
  if (opts.phone)  query = query.eq('phone',  opts.phone)

  const { data, error, count } = await query

  if (error) throw new Error(`listSchedules: ${error.message}`)
  return { data: data ?? [], total: count ?? 0, page, limit }
}

/** Update an existing schedule row (ownership-gated by user_id). */
export async function updateScheduleRow(
  id: string,
  userId: string,
  patch: ScheduleUpdate
): Promise<ScheduleRow> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_schedules')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .single()

  if (error) throw new Error(`updateScheduleRow: ${error.message}`)
  return data
}

/** Set a schedule's status to 'canceled'. */
export async function cancelScheduleRow(
  id: string,
  userId: string
): Promise<ScheduleRow> {
  return updateScheduleRow(id, userId, { status: 'canceled' })
}
