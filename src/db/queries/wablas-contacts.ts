import { createServiceClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'

type ContactRow    = Database['public']['Tables']['wablas_contacts']['Row']
type ContactInsert = Database['public']['Tables']['wablas_contacts']['Insert']
type ContactUpdate = Database['public']['Tables']['wablas_contacts']['Update']

/** Find a contact by (user_id, phone). Returns null if not found. */
export async function findContact(
  userId: string,
  phone: string
): Promise<ContactRow | null> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_contacts')
    .select('*')
    .eq('user_id', userId)
    .eq('phone', phone)
    .single()

  if (error?.code === 'PGRST116') return null
  if (error) throw new Error(`findContact: ${error.message}`)
  return data
}

/** Create a new contact record. */
export async function createContact(payload: ContactInsert): Promise<ContactRow> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_contacts')
    .insert(payload)
    .select()
    .single()

  if (error) throw new Error(`createContact: ${error.message}`)
  return data
}

/** Update an existing contact record by id. */
export async function updateContact(
  id: string,
  userId: string,
  patch: ContactUpdate
): Promise<ContactRow> {
  const db = createServiceClient()
  const { data, error } = await db
    .from('wablas_contacts')
    .update(patch)
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .single()

  if (error) throw new Error(`updateContact: ${error.message}`)
  return data
}

/**
 * Find an existing contact by phone or create a new one.
 * If the contact is found and its status is 'new', it is promoted to 'active'.
 * Returns the final contact row and whether it was just created.
 */
export async function findOrCreateContact(
  userId: string,
  phone: string,
  name?: string
): Promise<{ contact: ContactRow; created: boolean }> {
  const existing = await findContact(userId, phone)

  if (existing) {
    // Promote 'new' contacts to 'active' on first message interaction
    if (existing.status === 'new') {
      const updated = await updateContact(existing.id, userId, { status: 'active' })
      return { contact: updated, created: false }
    }
    return { contact: existing, created: false }
  }

  const contact = await createContact({
    user_id: userId,
    phone,
    name: name ?? null,
    status: 'new',
  })
  return { contact, created: true }
}

/**
 * Stamp the contact's last-message metadata after any message interaction.
 */
export async function touchContactLastMessage(
  contactId: string,
  userId: string,
  direction: 'inbound' | 'outbound'
): Promise<void> {
  const db = createServiceClient()
  await db
    .from('wablas_contacts')
    .update({
      last_message_at: new Date().toISOString(),
      last_message_direction: direction,
      status: 'active',
    })
    .eq('id', contactId)
    .eq('user_id', userId)
}
