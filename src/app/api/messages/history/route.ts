import { createServiceClient } from '@/lib/supabase/server'
import { createAnonymousClient } from '@/lib/supabase/server'
import { unauthorized } from '@/lib/response'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const limit = parseInt(searchParams.get('limit') || '10')

  try {
    // Get authenticated user from session
    const authClient = await createAnonymousClient()
    const {
      data: { user },
      error: userErr,
    } = await authClient.auth.getUser()

    if (userErr || !user) {
      return NextResponse.json(unauthorized().json())
    }

    // Use service client for database queries
    const supabase = createServiceClient()

    // Fetch messages with their latest status and status history
    const { data: messages, error: msgErr } = await supabase
      .from('wablas_messages')
      .select(
        `
        id,
        phone,
        message_text,
        message_type,
        status,
        direction,
        error_message,
        created_at,
        updated_at
      `
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (msgErr) {
      console.error('Error fetching messages:', msgErr)
      return NextResponse.json(
        { error: 'Failed to fetch messages', details: msgErr.message },
        { status: 500 }
      )
    }

    // For each message, fetch its status history
    const messagesWithHistory = await Promise.all(
      (messages || []).map(async (msg) => {
        const { data: statusHistory, error: statusErr } = await supabase
          .from('wablas_message_status')
          .select('status, status_timestamp, error_message')
          .eq('message_id', msg.id)
          .order('created_at', { ascending: true })

        if (statusErr) {
          console.error(`Error fetching status for message ${msg.id}:`, statusErr)
        }

        return {
          ...msg,
          status_history: statusHistory || [],
        }
      })
    )

    return NextResponse.json({
      success: true,
      messages: messagesWithHistory,
      count: messagesWithHistory.length,
    })
  } catch (error) {
    console.error('Messages history error:', error)
    return NextResponse.json(
      { error: 'Internal server error', details: String(error) },
      { status: 500 }
    )
  }
}
