import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'

type WebhookRow    = Database['public']['Tables']['wablas_webhooks']['Row']
type WebhookInsert = Database['public']['Tables']['wablas_webhooks']['Insert']

/** Insert a raw webhook event with initial status 'received'. */
export async function insertWebhookEvent(payload: WebhookInsert): Promise<WebhookRow> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_webhooks')
    .insert(payload)
    .select()
    .single()

  if (error) throw new Error(`insertWebhookEvent: ${error.message}`)
  return data
}

/** Mark a webhook record as successfully processed. */
export async function markWebhookProcessed(id: string): Promise<void> {
  const db = createServiceClient()
  const { error } = await db
    .from('wablas_webhooks')
    .update({ status: 'processed', processed_at: new Date().toISOString() })
    .eq('id', id)

  if (error) throw new Error(`markWebhookProcessed: ${error.message}`)
}

/** Mark a webhook record as failed, recording the error reason. */
export async function markWebhookFailed(id: string, reason: string): Promise<void> {
  const db = createServiceClient()
  const { error } = await db
    .from('wablas_webhooks')
    .update({ status: 'failed', error_message: reason.slice(0, 2000) })
    .eq('id', id)

  if (error) throw new Error(`markWebhookFailed: ${error.message}`)
}
