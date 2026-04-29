import { NextRequest, NextResponse } from 'next/server'
import { insertMessage } from '@/db/queries/messages'
import type { WablasWebhookPayload } from '@/types/wablas'
import type { ApiResponse } from '@/types'

function mapWebhookMessageType(messageType?: WablasWebhookPayload['messageType']) {
  switch (messageType) {
    case 'image':
    case 'document':
    case 'video':
    case 'audio':
    case 'location':
      return messageType
    default:
      return 'text'
  }
}

export async function POST(request: NextRequest) {
  try {
    const payload = await request.json() as WablasWebhookPayload

    if (!payload.phone || !payload.message) {
      return NextResponse.json<ApiResponse>(
        { success: false, error: 'Invalid webhook payload' },
        { status: 400 }
      )
    }

    await insertMessage({
      phone: payload.phone,
      message: payload.message,
      status: 'delivered',
      direction: payload.isFromMe ? 'outbound' : 'inbound',
      wablas_id: payload.id,
      ref_id: payload.id,
      message_type: mapWebhookMessageType(payload.messageType),
    })

    return NextResponse.json<ApiResponse>({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Webhook processing error'
    return NextResponse.json<ApiResponse>(
      { success: false, error: message },
      { status: 500 }
    )
  }
}
