/**
 * Tests for POST /api/wablas/webhooks route handler
 * (src/app/api/wablas/webhooks/route.ts)
 *
 * Contracts verified:
 * • Always responds HTTP 200 — Wablas retries on any non-200.
 * • HMAC-SHA256 signature check (x-reply-signature header).
 * • message.incoming  — contact resolution + message insert.
 * • message.status    — status update + audit log.
 * • device.status     — logged only; no DB write beyond webhook row.
 * • DB errors are absorbed — response is still 200.
 */

import crypto from 'crypto'
import { NextRequest } from 'next/server'

// ── Mock all DB modules before any route import ───────────────────────────────
jest.mock('@/db/queries/wablas-config')
jest.mock('@/db/queries/wablas-contacts')
jest.mock('@/db/queries/wablas-messages')
jest.mock('@/db/queries/wablas-webhooks')
jest.mock('@/db/queries/wablas-message-status')

import { POST } from '@/app/api/wablas/webhooks/route'
import { fetchActiveConfig }                             from '@/db/queries/wablas-config'
import { findOrCreateContact, touchContactLastMessage }  from '@/db/queries/wablas-contacts'
import { insertWablasMessage }                           from '@/db/queries/wablas-messages'
import {
  insertWebhookEvent,
  markWebhookProcessed,
  markWebhookFailed,
}                                                        from '@/db/queries/wablas-webhooks'
import {
  findMessageByWablasId,
  applyMessageStatusUpdate,
}                                                        from '@/db/queries/wablas-message-status'

// ── Typed mock references ─────────────────────────────────────────────────────

const mockFetchActiveConfig         = jest.mocked(fetchActiveConfig)
const mockFindOrCreateContact       = jest.mocked(findOrCreateContact)
const mockTouchContactLastMessage   = jest.mocked(touchContactLastMessage)
const mockInsertWablasMessage       = jest.mocked(insertWablasMessage)
const mockInsertWebhookEvent        = jest.mocked(insertWebhookEvent)
const mockMarkWebhookProcessed      = jest.mocked(markWebhookProcessed)
const mockMarkWebhookFailed         = jest.mocked(markWebhookFailed)
const mockFindMessageByWablasId     = jest.mocked(findMessageByWablasId)
const mockApplyMessageStatusUpdate  = jest.mocked(applyMessageStatusUpdate)

// ── Test constants ────────────────────────────────────────────────────────────

const TEST_USER_ID   = 'user-uuid-test-123'
const TEST_SECRET    = 'webhook-secret-test-abc'
const WEBHOOK_EVENT_ID = 'webhook-event-uuid-1'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MOCK_CONFIG: any = {
  id:             'cfg-uuid-1',
  user_id:        TEST_USER_ID,
  webhook_secret: TEST_SECRET,
  wablas_token:   'test-wablas-token',
  is_active:      true,
  created_at:     '2025-01-01T00:00:00Z',
  updated_at:     '2025-01-01T00:00:00Z',
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MOCK_CONTACT: any = {
  contact: { id: 'contact-uuid-1', user_id: TEST_USER_ID, phone: '6281234567890' },
  created: false,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MOCK_WEBHOOK_ROW: any = { id: WEBHOOK_EVENT_ID }

// ── Helpers ───────────────────────────────────────────────────────────────────

function sign(body: string, secret = TEST_SECRET): string {
  return crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

function makeRequest(opts: {
  uid?:       string | null
  body?:      string
  signature?: string | null
}): NextRequest {
  const body    = opts.body ?? ''
  const hasUid  = opts.uid !== null && opts.uid !== undefined
  const url     = hasUid
    ? `http://localhost/api/wablas/webhooks?uid=${opts.uid}`
    : `http://localhost/api/wablas/webhooks`

  const headers: Record<string, string> = {}
  if (opts.signature !== undefined && opts.signature !== null) {
    headers['x-reply-signature'] = opts.signature
  }

  return new NextRequest(url, { method: 'POST', body, headers })
}

/** Shortcut: valid uid + body + correct HMAC signature. */
function makeSignedRequest(payload: object, uid = TEST_USER_ID): NextRequest {
  const body = JSON.stringify(payload)
  return makeRequest({ uid, body, signature: sign(body) })
}

// ── Default mock setup ────────────────────────────────────────────────────────

beforeEach(() => {
  mockFetchActiveConfig.mockResolvedValue(MOCK_CONFIG)
  mockFindOrCreateContact.mockResolvedValue(MOCK_CONTACT)
  mockFindMessageByWablasId.mockResolvedValue(null)
  mockInsertWebhookEvent.mockResolvedValue(MOCK_WEBHOOK_ROW)
  mockInsertWablasMessage.mockResolvedValue({ id: 'msg-uuid-1' } as never)
  mockMarkWebhookProcessed.mockResolvedValue(undefined)
  mockMarkWebhookFailed.mockResolvedValue(undefined)
  mockTouchContactLastMessage.mockResolvedValue(undefined)
  mockApplyMessageStatusUpdate.mockResolvedValue(undefined)
})

// ─── Basic contract ───────────────────────────────────────────────────────────

describe('POST /api/wablas/webhooks — basic contract', () => {
  it('always returns HTTP 200', async () => {
    const res = await POST(makeSignedRequest({ event: 'device.status', data: { status: 'connected' } }))
    expect(res.status).toBe(200)
  })

  it('response body is { success: true }', async () => {
    const res  = await POST(makeSignedRequest({ event: 'device.status', data: { status: 'connected' } }))
    const body = await res.json()
    expect(body).toEqual({ success: true })
  })

  it('returns 200 and skips processing when ?uid is absent', async () => {
    const res = await POST(makeRequest({ uid: null, body: '{}' }))
    expect(res.status).toBe(200)
    expect(mockFetchActiveConfig).not.toHaveBeenCalled()
  })

  it('returns 200 when the request body is empty', async () => {
    const res = await POST(makeRequest({ uid: TEST_USER_ID, body: '', signature: null }))
    expect(res.status).toBe(200)
  })

  it('returns 200 when no active config exists for the user', async () => {
    mockFetchActiveConfig.mockResolvedValue(null)
    const res = await POST(makeSignedRequest({ event: 'message.incoming' }))
    expect(res.status).toBe(200)
    expect(mockInsertWebhookEvent).not.toHaveBeenCalled()
  })

  it('returns 200 when the signature is invalid (does not process the event)', async () => {
    const body = JSON.stringify({ event: 'message.incoming', data: {} })
    const res  = await POST(makeRequest({ uid: TEST_USER_ID, body, signature: 'wrong-signature' }))
    expect(res.status).toBe(200)
    expect(mockInsertWebhookEvent).not.toHaveBeenCalled()
  })

  it('returns 200 when no signature header is supplied', async () => {
    const body = JSON.stringify({ event: 'message.incoming' })
    const res  = await POST(makeRequest({ uid: TEST_USER_ID, body, signature: null }))
    expect(res.status).toBe(200)
    expect(mockInsertWebhookEvent).not.toHaveBeenCalled()
  })

  it('returns 200 when the body is not valid JSON', async () => {
    const body = 'not-json-at-all'
    const res  = await POST(makeRequest({ uid: TEST_USER_ID, body, signature: sign(body) }))
    expect(res.status).toBe(200)
  })
})

// ─── message.incoming ─────────────────────────────────────────────────────────

describe('POST /api/wablas/webhooks — message.incoming', () => {
  const INCOMING_PAYLOAD = {
    event: 'message.incoming',
    data: {
      id:          'wablas-msg-abc',
      phone:       '6281234567890',
      message:     'Hello from contact',
      messageType: 'text',
      name:        'Alice',
    },
  }

  it('finds or creates the sending contact', async () => {
    await POST(makeSignedRequest(INCOMING_PAYLOAD))
    expect(mockFindOrCreateContact).toHaveBeenCalledWith(TEST_USER_ID, '6281234567890', 'Alice')
  })

  it('inserts an inbound message record', async () => {
    await POST(makeSignedRequest(INCOMING_PAYLOAD))
    expect(mockInsertWablasMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id:       TEST_USER_ID,
        phone:         '6281234567890',
        direction:     'inbound',
        message_text:  'Hello from contact',
        message_type:  'text',
        wablas_message_id: 'wablas-msg-abc',
      })
    )
  })

  it('touches the contact last-message timestamp', async () => {
    await POST(makeSignedRequest(INCOMING_PAYLOAD))
    expect(mockTouchContactLastMessage).toHaveBeenCalledWith('contact-uuid-1', TEST_USER_ID, 'inbound')
  })

  it('skips the message insert when a duplicate wablas_message_id is detected', async () => {
    mockFindMessageByWablasId.mockResolvedValue({ id: 'existing-msg' } as never)
    await POST(makeSignedRequest(INCOMING_PAYLOAD))
    expect(mockInsertWablasMessage).not.toHaveBeenCalled()
  })

  it('marks the webhook row as processed', async () => {
    await POST(makeSignedRequest(INCOMING_PAYLOAD))
    expect(mockMarkWebhookProcessed).toHaveBeenCalledWith(WEBHOOK_EVENT_ID)
  })

  it('returns 200 and skips processing when phone field is absent', async () => {
    const payload = { event: 'message.incoming', data: { id: 'msg-1', message: 'Hi' } }
    const res     = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
    expect(mockInsertWablasMessage).not.toHaveBeenCalled()
  })

  it('uses data.from as phone fallback when data.phone is absent', async () => {
    const payload = {
      event: 'message.incoming',
      data:  { id: 'msg-2', from: '6289999999999', message: 'Hi' },
    }
    await POST(makeSignedRequest(payload))
    expect(mockFindOrCreateContact).toHaveBeenCalledWith(TEST_USER_ID, '6289999999999', undefined)
  })
})

// ─── message.status ───────────────────────────────────────────────────────────

describe('POST /api/wablas/webhooks — message.status', () => {
  const EXISTING_MSG = { id: 'local-msg-uuid-1', contact_id: 'contact-uuid-1' }

  it('applies the status update to the local message', async () => {
    mockFindMessageByWablasId.mockResolvedValue(EXISTING_MSG as never)
    const payload = {
      event: 'message.status',
      data:  { id: 'wablas-msg-abc', status: 'delivered', timestamp: '2025-06-01T10:00:00Z' },
    }
    await POST(makeSignedRequest(payload))
    expect(mockApplyMessageStatusUpdate).toHaveBeenCalledWith(
      'local-msg-uuid-1',
      'delivered',
      '2025-06-01T10:00:00Z'
    )
  })

  it('touches the contact last-message timestamp after a status update', async () => {
    mockFindMessageByWablasId.mockResolvedValue(EXISTING_MSG as never)
    const payload = { event: 'message.status', data: { id: 'wablas-msg-abc', status: 'read' } }
    await POST(makeSignedRequest(payload))
    expect(mockTouchContactLastMessage).toHaveBeenCalledWith('contact-uuid-1', TEST_USER_ID, 'outbound')
  })

  it('returns 200 and skips update when the id field is absent', async () => {
    const payload = { event: 'message.status', data: { status: 'delivered' } }
    const res     = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
    expect(mockApplyMessageStatusUpdate).not.toHaveBeenCalled()
  })

  it('returns 200 and skips update when status is an unrecognised value', async () => {
    const payload = { event: 'message.status', data: { id: 'wablas-msg-abc', status: 'unknown' } }
    const res     = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
    expect(mockApplyMessageStatusUpdate).not.toHaveBeenCalled()
  })

  it('returns 200 when no local message matches the wablas_message_id', async () => {
    mockFindMessageByWablasId.mockResolvedValue(null)
    const payload = { event: 'message.status', data: { id: 'unknown-id', status: 'delivered' } }
    const res     = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
    expect(mockApplyMessageStatusUpdate).not.toHaveBeenCalled()
  })
})

// ─── device.status ────────────────────────────────────────────────────────────

describe('POST /api/wablas/webhooks — device.status', () => {
  it('returns 200 for a connected event', async () => {
    const payload = {
      event: 'device.status',
      data:  { deviceId: 'dev-1', status: 'connected', phone: '6281234567890', battery: 95, plugged: true },
    }
    const res = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
  })

  it('returns 200 for a disconnected event', async () => {
    const payload = {
      event: 'device.status',
      data:  { deviceId: 'dev-1', status: 'disconnected', phone: '6281234567890', battery: 20 },
    }
    const res = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
  })

  it('does not insert a message row for device events', async () => {
    const payload = { event: 'device.status', data: { status: 'connected' } }
    await POST(makeSignedRequest(payload))
    expect(mockInsertWablasMessage).not.toHaveBeenCalled()
    expect(mockFindOrCreateContact).not.toHaveBeenCalled()
  })
})

// ─── DB error resilience ──────────────────────────────────────────────────────

describe('POST /api/wablas/webhooks — DB error resilience', () => {
  it('returns 200 even when insertWebhookEvent throws (non-fatal)', async () => {
    mockInsertWebhookEvent.mockRejectedValue(new Error('DB connection lost'))
    const payload = { event: 'message.incoming', data: { phone: '6281234567890' } }
    const res     = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
  })

  it('returns 200 and calls markWebhookFailed when event handler throws', async () => {
    mockFindOrCreateContact.mockRejectedValue(new Error('timeout'))
    const payload = {
      event: 'message.incoming',
      data:  { id: 'msg-1', phone: '6281234567890', message: 'hi' },
    }
    const res = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
    // The outer catch records the failure
    expect(mockMarkWebhookFailed).toHaveBeenCalledWith(
      WEBHOOK_EVENT_ID,
      expect.any(String)
    )
  })

  it('returns 200 even when markWebhookProcessed throws', async () => {
    mockMarkWebhookProcessed.mockRejectedValue(new Error('write failed'))
    const payload = { event: 'device.status', data: { status: 'connected' } }
    const res     = await POST(makeSignedRequest(payload))
    expect(res.status).toBe(200)
  })
})

// ─── Event type heuristic fallback ────────────────────────────────────────────

describe('POST /api/wablas/webhooks — event-type detection fallback', () => {
  it('infers message.incoming from payload shape when no event field is present', async () => {
    // Flat payload without an event wrapper — common in some Wablas versions
    const body    = JSON.stringify({ phone: '6281234567890', message: 'Hello', messageType: 'text' })
    const res     = await POST(makeRequest({ uid: TEST_USER_ID, body, signature: sign(body) }))
    expect(res.status).toBe(200)
    expect(mockFindOrCreateContact).toHaveBeenCalled()
  })

  it('infers device.status when deviceId is present in a flat payload', async () => {
    const body = JSON.stringify({ deviceId: 'dev-1', status: 'connected' })
    await POST(makeRequest({ uid: TEST_USER_ID, body, signature: sign(body) }))
    // Device handler runs — no contact or message DB writes
    expect(mockFindOrCreateContact).not.toHaveBeenCalled()
    expect(mockInsertWablasMessage).not.toHaveBeenCalled()
  })
})
