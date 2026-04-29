import type { User } from '@supabase/supabase-js'
import { createAnonymousClient } from '@/lib/supabase/server'
import { unauthorized } from '@/lib/response'
import type { NextResponse } from 'next/server'
import type { ApiError } from '@/lib/response'

export type AuthSuccess = { ok: true;  user: User }
export type AuthFailure = { ok: false; response: NextResponse<ApiError> }
export type AuthResult  = AuthSuccess | AuthFailure

/**
 * Verify the caller is an authenticated Supabase user via their session cookie.
 *
 * Usage in a route handler:
 * ```ts
 * const auth = await requireAuth()
 * if (!auth.ok) return auth.response
 * const { user } = auth
 * ```
 */
export async function requireAuth(): Promise<AuthResult> {
  try {
    const supabase = await createAnonymousClient()
    const { data: { user }, error } = await supabase.auth.getUser()

    if (error || !user) {
      return { ok: false, response: unauthorized() }
    }

    return { ok: true, user }
  } catch {
    return { ok: false, response: unauthorized('Session verification failed') }
  }
}
