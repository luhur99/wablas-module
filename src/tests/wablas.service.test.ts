/**
 * Tests for src/lib/wablas.service.ts
 *
 * Covers: constructor, input validation, HTTP success paths, error
 * transformation (401/429/4xx/5xx), retry logic, webhook signature
 * verification, and webhook payload parsing.
 */

import axios, { AxiosError } from 'axios'
import crypto from 'crypto'
import {
  WablasService,
  WablasError,
  WablasValidationError,
  WablasAuthError,
  WablasRateLimitError,
} from '@/lib/wablas.service'

// Keep the real AxiosError class so instanceof checks in the service work.
jest.mock('axios', () => ({
  ...jest.requireActual('axios'),
  create: jest.fn(),
}))

const mockedCreate = axios.create as jest.Mock

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SUCCESS_RESPONSE = { status: true, message: 'ok', data: {} }

interface MockInstance {
  post:   jest.Mock
  get:    jest.Mock
  put:    jest.Mock
  delete: jest.Mock
  interceptors: { request: { use: jest.Mock }; response: { use: jest.Mock } }
}

function makeMockInstance(defaultData: unknown = SUCCESS_RESPONSE): MockInstance {
  return {
    post:   jest.fn().mockResolvedValue({ data: defaultData, status: 200 }),
    get:    jest.fn().mockResolvedValue({ data: defaultData, status: 200 }),
    put:    jest.fn().mockResolvedValue({ data: defaultData, status: 200 }),
    delete: jest.fn().mockResolvedValue({ data: defaultData, status: 200 }),
    interceptors: {
      request:  { use: jest.fn() },
      response: { use: jest.fn() },
    },
  }
}

/**
 * Creates a service backed by a single shared mock axios instance.
 * Uses mockReturnValue (not Once) so the queue never gets polluted
 * by tests that throw before axios.create is called.
 */
function makeService(
  opts: { maxRetries?: number } = {},
  secret = 'test-secret'
): { service: WablasService; httpMock: MockInstance } {
  const httpMock = makeMockInstance()
  mockedCreate.mockReturnValue(httpMock as unknown as ReturnType<typeof axios.create>)
  const service = new WablasService('test-token', secret, {
    maxRetries: opts.maxRetries ?? 0,
    silent: true,
  })
  return { service, httpMock }
}

function makeAxiosError(
  status: number,
  message = `HTTP ${status}`,
  headers: Record<string, string> = {}
): AxiosError {
  const err = new AxiosError(message)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(err as any).response = { status, data: { status: false, message }, headers, config: {}, statusText: String(status) }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(err as any).config = {}
  return err
}

function makeNetworkError(): AxiosError {
  const err = new AxiosError('Network Error')
  err.code = 'ECONNRESET'
  return err
}

// ─── constructor ──────────────────────────────────────────────────────────────

describe('WablasService — constructor', () => {
  it('throws WablasError when token is empty', () => {
    // Throws before axios.create — no mock needed
    expect(() => new WablasService('', 'secret')).toThrow(WablasError)
  })

  it('throws WablasError when secretKey is empty', () => {
    // Throws before axios.create — no mock needed
    expect(() => new WablasService('token', '')).toThrow(WablasError)
  })

  it('constructs without error with valid credentials', () => {
    const h = makeMockInstance()
    mockedCreate.mockReturnValue(h as unknown as ReturnType<typeof axios.create>)
    expect(() => new WablasService('token', 'secret', { silent: true })).not.toThrow()
  })
})

// ─── sendMessage ──────────────────────────────────────────────────────────────

describe('WablasService — sendMessage', () => {
  it('posts to /send-message and returns the API response', async () => {
    const { service, httpMock } = makeService()
    const mockResp = { status: true, message: 'sent', data: { id: 'msg-1' } }
    httpMock.post.mockResolvedValueOnce({ data: mockResp, status: 200 })

    const result = await service.sendMessage('6281234567890', 'Hello')
    expect(result).toEqual(mockResp)
    expect(httpMock.post).toHaveBeenCalledWith(
      '/send-message',
      expect.objectContaining({ phone: '6281234567890', message: 'Hello' })
    )
  })

  it('throws WablasValidationError for non-Indonesian phone', async () => {
    const { service } = makeService()
    await expect(service.sendMessage('14155552671', 'hi')).rejects.toThrow(WablasValidationError)
  })

  it('throws WablasValidationError for whitespace-only message', async () => {
    const { service } = makeService()
    await expect(service.sendMessage('6281234567890', '   ')).rejects.toThrow(WablasValidationError)
  })

  it('throws WablasValidationError for empty message', async () => {
    const { service } = makeService()
    await expect(service.sendMessage('6281234567890', '')).rejects.toThrow(WablasValidationError)
  })

  it('throws WablasError when API body has status: false', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockResolvedValueOnce({ data: { status: false, message: 'Invalid token' }, status: 200 })
    await expect(service.sendMessage('6281234567890', 'hi')).rejects.toThrow(/Invalid token/)
  })

  it('forwards send options to the request payload', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockResolvedValueOnce({ data: SUCCESS_RESPONSE, status: 200 })
    await service.sendMessage('6281234567890', 'hi', { isSpintax: true, priority: true })
    expect(httpMock.post).toHaveBeenCalledWith(
      '/send-message',
      expect.objectContaining({ isSpintax: true, priority: true })
    )
  })
})

// ─── sendImage ────────────────────────────────────────────────────────────────

describe('WablasService — sendImage', () => {
  it('posts to /send-image with phone, image URL, and caption', async () => {
    const { service, httpMock } = makeService()
    const mockResp = { status: true, message: 'ok', data: {} }
    httpMock.post.mockResolvedValueOnce({ data: mockResp, status: 200 })

    const result = await service.sendImage('6281234567890', 'https://example.com/img.jpg', 'Caption')
    expect(result).toEqual(mockResp)
    expect(httpMock.post).toHaveBeenCalledWith(
      '/send-image',
      expect.objectContaining({
        phone:   '6281234567890',
        image:   'https://example.com/img.jpg',
        caption: 'Caption',
      })
    )
  })

  it('throws WablasValidationError for an invalid image URL', async () => {
    const { service } = makeService()
    await expect(service.sendImage('6281234567890', 'not-a-url')).rejects.toThrow(WablasValidationError)
  })

  it('throws WablasValidationError for an invalid phone', async () => {
    const { service } = makeService()
    await expect(
      service.sendImage('badphone', 'https://example.com/img.jpg')
    ).rejects.toThrow(WablasValidationError)
  })
})

// ─── sendBulkMessage (V2) ─────────────────────────────────────────────────────

describe('WablasService — sendBulkMessage', () => {
  it('posts to /send-bulk-message endpoint', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockResolvedValueOnce({ data: { status: true, data: [] }, status: 200 })

    await service.sendBulkMessage(['6281234567890', '6289876543210'], 'Broadcast!')
    expect(httpMock.post).toHaveBeenCalledWith(
      '/send-bulk-message',
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ phone: '6281234567890', message: 'Broadcast!' }),
          expect.objectContaining({ phone: '6289876543210', message: 'Broadcast!' }),
        ]),
      })
    )
  })

  it('does not use the V1 /send-message endpoint for bulk sends', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockResolvedValueOnce({ data: { status: true, data: [] }, status: 200 })

    await service.sendBulkMessage(['6281234567890'], 'Hi')
    const calledWith = httpMock.post.mock.calls[0][0] as string
    expect(calledWith).toBe('/send-bulk-message')
    expect(calledWith).not.toBe('/send-message')
  })

  it('throws WablasValidationError for an empty phones array', async () => {
    const { service } = makeService()
    await expect(service.sendBulkMessage([], 'hi')).rejects.toThrow(WablasValidationError)
  })

  it('throws WablasValidationError for an invalid phone inside the array', async () => {
    const { service } = makeService()
    await expect(
      service.sendBulkMessage(['6281234567890', 'bad-number'], 'hi')
    ).rejects.toThrow(WablasValidationError)
  })

  it('throws WablasValidationError for an empty message', async () => {
    const { service } = makeService()
    await expect(service.sendBulkMessage(['6281234567890'], '')).rejects.toThrow(WablasValidationError)
  })
})

// ─── scheduleMessage ──────────────────────────────────────────────────────────

describe('WablasService — scheduleMessage', () => {
  it('posts to /schedule with the correct payload', async () => {
    const { service, httpMock } = makeService()
    const mockResp = { status: true, message: 'ok', data: { id: 'sched-1' } }
    httpMock.post.mockResolvedValueOnce({ data: mockResp, status: 200 })

    const result = await service.scheduleMessage(
      '6281234567890', 'Reminder!', '2025-12-31', '09:00', 'Asia/Jakarta'
    )
    expect(result).toEqual(mockResp)
    expect(httpMock.post).toHaveBeenCalledWith(
      '/schedule',
      expect.objectContaining({
        phone:         '6281234567890',
        message:       'Reminder!',
        scheduledDate: '2025-12-31',
        scheduledTime: '09:00',
        timezone:      'Asia/Jakarta',
      })
    )
  })

  it('throws WablasValidationError when date is missing', async () => {
    const { service } = makeService()
    await expect(
      service.scheduleMessage('6281234567890', 'hi', '', '09:00')
    ).rejects.toThrow(WablasValidationError)
  })

  it('throws WablasValidationError when time is missing', async () => {
    const { service } = makeService()
    await expect(
      service.scheduleMessage('6281234567890', 'hi', '2025-12-31', '')
    ).rejects.toThrow(WablasValidationError)
  })
})

// ─── Error transformation ─────────────────────────────────────────────────────

describe('WablasService — error transformation', () => {
  it('converts HTTP 401 → WablasAuthError', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockRejectedValueOnce(makeAxiosError(401))
    await expect(service.sendMessage('6281234567890', 'hi')).rejects.toThrow(WablasAuthError)
  })

  it('converts HTTP 429 → WablasRateLimitError', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockRejectedValueOnce(makeAxiosError(429, 'Rate limit', { 'retry-after': '30' }))
    await expect(service.sendMessage('6281234567890', 'hi')).rejects.toThrow(WablasRateLimitError)
  })

  it('WablasRateLimitError carries retryAfterSeconds from the response header', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockRejectedValueOnce(makeAxiosError(429, 'Rate limit', { 'retry-after': '45' }))
    await expect(service.sendMessage('6281234567890', 'hi')).rejects.toMatchObject({
      retryAfterSeconds: 45,
    })
  })

  it('converts HTTP 400 → WablasError (client error, not retried)', async () => {
    const { service, httpMock } = makeService()
    httpMock.post.mockRejectedValueOnce(makeAxiosError(400, 'Bad request'))
    await expect(service.sendMessage('6281234567890', 'hi')).rejects.toThrow(WablasError)
  })

  it('does not retry 401 errors — exactly one HTTP call is made', async () => {
    const { service, httpMock } = makeService({ maxRetries: 3 })
    httpMock.post.mockRejectedValue(makeAxiosError(401))
    await expect(service.sendMessage('6281234567890', 'hi')).rejects.toThrow(WablasAuthError)
    expect(httpMock.post).toHaveBeenCalledTimes(1)
  })
})

// ─── Retry logic ──────────────────────────────────────────────────────────────

describe('WablasService — retry logic', () => {
  beforeEach(() => { jest.useFakeTimers() })
  afterEach(()  => { jest.useRealTimers() })

  it('retries on network error and succeeds on the second attempt', async () => {
    const httpMock = makeMockInstance()
    mockedCreate.mockReturnValue(httpMock as unknown as ReturnType<typeof axios.create>)
    const service = new WablasService('tok', 'sec', { maxRetries: 1, silent: true })

    const successData = { status: true, message: 'ok', data: {} }
    httpMock.post
      .mockRejectedValueOnce(makeNetworkError())
      .mockResolvedValueOnce({ data: successData, status: 200 })

    const promise = service.sendMessage('6281234567890', 'hi')
    await jest.runAllTimersAsync()

    await expect(promise).resolves.toEqual(successData)
    expect(httpMock.post).toHaveBeenCalledTimes(2)
  })

  it('throws MAX_RETRIES_EXCEEDED after exhausting all retries', async () => {
    const httpMock = makeMockInstance()
    mockedCreate.mockReturnValue(httpMock as unknown as ReturnType<typeof axios.create>)
    const service = new WablasService('tok', 'sec', { maxRetries: 2, silent: true })

    httpMock.post.mockRejectedValue(makeNetworkError())

    const promise = service.sendMessage('6281234567890', 'hi')
    // Attach rejection handler immediately to prevent unhandled-rejection warning,
    // then advance fake timers so the retry back-offs complete.
    const assertion = expect(promise).rejects.toThrow(/failed after 2 retries/)
    await jest.runAllTimersAsync()
    await assertion

    expect(httpMock.post).toHaveBeenCalledTimes(3) // initial + 2 retries
  })
})

// ─── verifyWebhookSignature ───────────────────────────────────────────────────

describe('WablasService — verifyWebhookSignature', () => {
  const SECRET = 'webhook-secret-xyz'
  let service: WablasService

  beforeEach(() => {
    ;({ service } = makeService({}, SECRET))
  })

  it('returns true for a correctly signed payload', () => {
    const body = JSON.stringify({ id: 'msg-1', phone: '6281234567890' })
    const sig  = crypto.createHmac('sha256', SECRET).update(body, 'utf8').digest('hex')
    expect(service.verifyWebhookSignature(body, sig)).toBe(true)
  })

  it('returns false for a wrong signature', () => {
    expect(service.verifyWebhookSignature('{"x":1}', 'deadbeef')).toBe(false)
  })

  it('returns false for a signature with the wrong length', () => {
    expect(service.verifyWebhookSignature('{"x":1}', 'tooshort')).toBe(false)
  })

  it('returns false for an empty payload', () => {
    expect(service.verifyWebhookSignature('', 'anysig')).toBe(false)
  })

  it('returns false for an empty signature', () => {
    expect(service.verifyWebhookSignature('{"x":1}', '')).toBe(false)
  })
})

// ─── parseWebhookPayload ──────────────────────────────────────────────────────

describe('WablasService — parseWebhookPayload', () => {
  let service: WablasService

  beforeEach(() => {
    ;({ service } = makeService())
  })

  const baseRaw = {
    id:          'msg-abc',
    phone:       '6281234567890',
    message:     'Hello there',
    messageType: 'text'      as const,
    owner:       '628owner',
    moment:      '2025-06-01T10:00:00.000Z',
    status:      'received'  as const,
    isGroup:     false,
    isFromMe:    false,
    sender:      { name: 'Bob', phone: '6281234567890' },
  }

  it('sets event to "message" for received status', () => {
    expect(service.parseWebhookPayload(baseRaw).event).toBe('message')
  })

  it('sets event to "message" for read status', () => {
    expect(service.parseWebhookPayload({ ...baseRaw, status: 'read' as const }).event).toBe('message')
  })

  it('sets event to "message_status" for delivered status', () => {
    expect(
      service.parseWebhookPayload({ ...baseRaw, status: 'delivered' as const }).event
    ).toBe('message_status')
  })

  it('sets event to "message_status" for sent status', () => {
    expect(service.parseWebhookPayload({ ...baseRaw, status: 'sent' as const }).event).toBe('message_status')
  })

  it('sets direction to inbound when isFromMe is false', () => {
    expect(service.parseWebhookPayload(baseRaw).direction).toBe('inbound')
  })

  it('sets direction to outbound when isFromMe is true', () => {
    expect(service.parseWebhookPayload({ ...baseRaw, isFromMe: true }).direction).toBe('outbound')
  })

  it('parses moment as a Date instance', () => {
    const parsed = service.parseWebhookPayload(baseRaw)
    expect(parsed.timestamp).toBeInstanceOf(Date)
    expect(parsed.timestamp.toISOString()).toBe('2025-06-01T10:00:00.000Z')
  })

  it('populates media when file is present', () => {
    const raw = {
      ...baseRaw,
      messageType: 'image' as const,
      file: { url: 'https://cdn.example.com/img.jpg', mimeType: 'image/jpeg', fileName: 'img.jpg' },
    }
    const parsed = service.parseWebhookPayload(raw)
    expect(parsed.media).toBeDefined()
    expect(parsed.media?.url).toBe('https://cdn.example.com/img.jpg')
    expect(parsed.media?.mimeType).toBe('image/jpeg')
  })

  it('leaves media undefined when no file is attached', () => {
    expect(service.parseWebhookPayload(baseRaw).media).toBeUndefined()
  })

  it('maps messageId from payload.id', () => {
    expect(service.parseWebhookPayload(baseRaw).messageId).toBe('msg-abc')
  })

  it('attaches the raw payload', () => {
    expect(service.parseWebhookPayload(baseRaw).raw).toBe(baseRaw)
  })
})
