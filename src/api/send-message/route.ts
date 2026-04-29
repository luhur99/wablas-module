import { NextRequest, NextResponse } from 'next/server'
import { getWablasClient } from '@/lib/wablas'
import { insertMessage, updateMessageStatus } from '@/db/queries/messages'
import { formatPhone, isValidIndonesianPhone, sanitizeMessage } from '@/lib/utils'
import type { ApiResponse } from '@/types'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { phone, message } = body as { phone?: string; message?: string }

    if (!phone || !message) {
      return NextResponse.json<ApiResponse>(
        { success: false, error: 'phone and message are required' },
        { status: 400 }
      )
    }

    const formattedPhone = formatPhone(phone)
    if (!isValidIndonesianPhone(formattedPhone)) {
      return NextResponse.json<ApiResponse>(
        { success: false, error: 'Invalid Indonesian phone number' },
        { status: 400 }
      )
    }

    const sanitized = sanitizeMessage(message)

    const record = await insertMessage({
      phone: formattedPhone,
      message: sanitized,
      status: 'pending',
      direction: 'outbound',
    })

    const wablas = getWablasClient()
    const result = await wablas.sendMessage({ phone: formattedPhone, message: sanitized })

    const updated = await updateMessageStatus(record.id, {
      status: result.status ? 'sent' : 'failed',
      wablas_id: result.data?.id ?? null,
    })

    return NextResponse.json<ApiResponse>({
      success: true,
      data: updated,
      message: 'Message sent successfully',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal server error'
    return NextResponse.json<ApiResponse>(
      { success: false, error: message },
      { status: 500 }
    )
  }
}
