import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'

type ConfigRow = Database['public']['Tables']['wablas_config']['Row']

/**
 * Fetch the single active Wablas config for a user.
 * Returns null if the user has no active config (not yet set up).
 */
export async function fetchActiveConfig(userId: string): Promise<ConfigRow | null> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_config')
    .select('*')
    .eq('user_id', userId)
    .eq('is_active', true)
    .single()

  if (error?.code === 'PGRST116') return null   // no active config
  if (error) throw new Error(`fetchActiveConfig: ${error.message}`)
  return data
}
