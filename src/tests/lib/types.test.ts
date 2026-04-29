import {
  isWablasError,
  isValidationError,
  isWebhookVerificationError,
  isSuccessResponse,
  type WablasResponse,
  type ParsedWebhookEvent,
  type SendMessageRequest,
  type BulkSendRequest,
  type ScheduleMessageRequest,
} from '@/lib/types'

// ─── Type guards ──────────────────────────────────────────────────────────────

describe('isWablasError', () => {
  it('returns true for a WablasError-shaped object', () => {
    expect(isWablasError({ code: 'AUTH_ERROR', message: 'Unauthorized' })).toBe(true)
  })

  it('returns false for a plain Error', () => {
    expect(isWablasError(new Error('oops'))).toBe(false)
  })

  it('returns false for null', () => {
    expect(isWablasError(null)).toBe(false)
  })

  it('returns false for a string', () => {
    expect(isWablasError('AUTH_ERROR')).toBe(false)
  })
})

describe('isValidationError', () => {
  it('returns true for VALIDATION_ERROR code', () => {
    expect(isValidationError({ code: 'VALIDATION_ERROR', message: 'bad phone' })).toBe(true)
  })

  it('returns false for other codes', () => {
    expect(isValidationError({ code: 'AUTH_ERROR', message: 'bad token' })).toBe(false)
  })
})

describe('isWebhookVerificationError', () => {
  it('returns true for WEBHOOK_INVALID_SIG code', () => {
    expect(isWebhookVerificationError({ code: 'WEBHOOK_INVALID_SIG', message: 'bad sig' })).toBe(true)
  })

  it('returns false for other codes', () => {
    expect(isWebhookVerificationError({ code: 'AUTH_ERROR', message: 'bad token' })).toBe(false)
  })
})

describe('isSuccessResponse', () => {
  it('narrows success branch', () => {
    const res: WablasResponse<{ id: string }> = {
      success: true,
      data: { id: 'msg-1' },
      message: 'ok',
    }
    expect(isSuccessResponse(res)).toBe(true)
    if (isSuccessResponse(res)) {
      expect(res.data.id).toBe('msg-1')
    }
  })

  it('returns false for failure branch', () => {
    const res: WablasResponse<{ id: string }> = {
      success: false,
      error: { code: 'API_ERROR', message: 'Something went wrong' },
      message: 'Something went wrong',
    }
    expect(isSuccessResponse(res)).toBe(false)
  })
})

// ─── Discriminated union narrowing ────────────────────────────────────────────

describe('ParsedWebhookEvent discriminant', () => {
  function handle(event: ParsedWebhookEvent): string {
    switch (event.type) {
      case 'incoming_message': return `msg:${event.messageId}`
      case 'message_status':   return `status:${event.status}`
      case 'device_status':    return `device:${event.status}`
    }
  }

  it('routes incoming_message', () => {
    const event: ParsedWebhookEvent = {
      type: 'incoming_message',
      messageId: 'abc',
      phone: '6281234567890',
      message: 'Hello',
      messageType: 'text',
      owner: '628owner',
      status: 'received',
      isGroup: false,
      direction: 'inbound',
      timestamp: new Date(),
    }
    expect(handle(event)).toBe('msg:abc')
  })

  it('routes message_status', () => {
    const event: ParsedWebhookEvent = {
      type: 'message_status',
      messageId: 'abc',
      phone: '6281234567890',
      status: 'delivered',
      owner: '628owner',
      isGroup: false,
      timestamp: new Date(),
    }
    expect(handle(event)).toBe('status:delivered')
  })

  it('routes device_status', () => {
    const event: ParsedWebhookEvent = {
      type: 'device_status',
      deviceId: 'dev-1',
      phone: '628owner',
      status: 'disconnected',
      timestamp: new Date(),
    }
    expect(handle(event)).toBe('device:disconnected')
  })
})

// ─── Request type shapes (compile-time checks exercised at runtime) ────────────

describe('SendMessageRequest', () => {
  it('accepts valid minimal shape', () => {
    const req: SendMessageRequest = { phone: '6281234567890', message: 'Hello' }
    expect(req.phone).toBeDefined()
    expect(req.message).toBeDefined()
  })

  it('accepts all SendOptions', () => {
    const req: SendMessageRequest = {
      phone: '6281234567890',
      message: '{Hello|Hi}!',
      isSpintax: true,
      priority: true,
      secret: false,
      isRandomDevice: true,
      retryCount: 2,
      isGroup: false,
    }
    expect(req.retryCount).toBe(2)
  })
})

describe('BulkSendRequest', () => {
  it('enforces at least one recipient (tuple type)', () => {
    const req: BulkSendRequest = {
      recipients: [{ phone: '6281234567890' }],
      message: 'Hello',
    }
    expect(req.recipients).toHaveLength(1)
  })
})

describe('ScheduleMessageRequest', () => {
  it('accepts valid schedule', () => {
    const req: ScheduleMessageRequest = {
      phone: '6281234567890',
      message: 'Reminder!',
      scheduledDate: '2025-06-01',
      scheduledTime: '08:00',
      timezone: 'Asia/Jakarta',
    }
    expect(req.scheduledDate).toBe('2025-06-01')
  })
})
