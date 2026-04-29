import axios from 'axios'
import {
  WablasService,
  WablasError,
  WablasValidationError,
  WablasAuthError,
  WablasRateLimitError,
} from '@/lib/wablas.service'

jest.mock('axios')
const mockedAxios = axios as jest.Mocked<typeof axios>

// Minimal axios instance mock
function mockInstance(responseData: unknown, status = 200) {
  const instance = {
    post: jest.fn().mockResolvedValue({ data: responseData, status }),
    get: jest.fn().mockResolvedValue({ data: responseData, status }),
    put: jest.fn().mockResolvedValue({ data: responseData, status }),
    delete: jest.fn().mockResolvedValue({ data: responseData, status }),
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() },
    },
  }
  return instance as unknown as ReturnType<typeof axios.create>
}

describe('WablasService — constructor', () => {
  it('throws if token is missing', () => {
    expect(() => new WablasService('', 'secret')).toThrow(WablasError)
  })

  it('throws if secretKey is missing', () => {
    expect(() => new WablasService('token', '')).toThrow(WablasError)
  })

  it('constructs without error when credentials are provided', () => {
    mockedAxios.create = jest.fn().mockReturnValue(mockInstance({ status: true, data: {} }))
    expect(() => new WablasService('tok', 'sec')).not.toThrow()
  })
})

describe('WablasService — validation', () => {
  let service: WablasService
  let httpMock: ReturnType<typeof mockInstance>

  beforeEach(() => {
    httpMock = mockInstance({ status: true, message: 'ok', data: { id: '1' } })
    mockedAxios.create = jest.fn().mockReturnValue(httpMock)
    service = new WablasService('tok', 'sec', { silent: true })
  })

  it('rejects invalid phone in sendMessage', async () => {
    await expect(service.sendMessage('123', 'hi')).rejects.toThrow(WablasValidationError)
  })

  it('rejects empty message in sendMessage', async () => {
    await expect(service.sendMessage('6281234567890', '  ')).rejects.toThrow(WablasValidationError)
  })

  it('rejects invalid URL in sendImage', async () => {
    await expect(service.sendImage('6281234567890', 'not-a-url')).rejects.toThrow(WablasValidationError)
  })

  it('rejects empty phones array in sendBulkMessage', async () => {
    await expect(service.sendBulkMessage([], 'hi')).rejects.toThrow(WablasValidationError)
  })

  it('rejects invalid phone inside phones array', async () => {
    await expect(service.sendBulkMessage(['bad'], 'hi')).rejects.toThrow(WablasValidationError)
  })

  it('rejects missing scheduleId in updateSchedule', async () => {
    await expect(service.updateSchedule('', { message: 'x' })).rejects.toThrow(WablasValidationError)
  })

  it('rejects invalid webhook URL in changeWebhookUrl', async () => {
    await expect(service.changeWebhookUrl('not-a-url')).rejects.toThrow(WablasValidationError)
  })
})

describe('WablasService — verifyWebhookSignature', () => {
  let service: WablasService

  beforeEach(() => {
    mockedAxios.create = jest.fn().mockReturnValue(mockInstance({}))
    service = new WablasService('tok', 'my-secret', { silent: true })
  })

  it('returns true for a valid signature', () => {
    const crypto = require('crypto')
    const payload = JSON.stringify({ id: '1', phone: '628123' })
    const sig = crypto.createHmac('sha256', 'my-secret').update(payload, 'utf8').digest('hex')
    expect(service.verifyWebhookSignature(payload, sig)).toBe(true)
  })

  it('returns false for an invalid signature', () => {
    expect(service.verifyWebhookSignature('{"x":1}', 'badsig')).toBe(false)
  })

  it('returns false for empty inputs', () => {
    expect(service.verifyWebhookSignature('', '')).toBe(false)
  })
})

describe('WablasService — parseWebhookPayload', () => {
  let service: WablasService

  beforeEach(() => {
    mockedAxios.create = jest.fn().mockReturnValue(mockInstance({}))
    service = new WablasService('tok', 'sec', { silent: true })
  })

  const raw = {
    id: 'msg-1',
    phone: '6281234567890',
    message: 'Hello',
    messageType: 'text' as const,
    owner: '628xxx',
    moment: '2025-01-01T08:00:00.000Z',
    status: 'received' as const,
    isGroup: false,
    isFromMe: false,
    sender: { name: 'Alice', phone: '6281234567890' },
  }

  it('sets direction to inbound when not from me', () => {
    const parsed = service.parseWebhookPayload(raw)
    expect(parsed.direction).toBe('inbound')
  })

  it('sets direction to outbound when from me', () => {
    const parsed = service.parseWebhookPayload({ ...raw, isFromMe: true })
    expect(parsed.direction).toBe('outbound')
  })

  it('maps event to "message" for received status', () => {
    const parsed = service.parseWebhookPayload(raw)
    expect(parsed.event).toBe('message')
  })

  it('maps event to "message_status" for delivered status', () => {
    const parsed = service.parseWebhookPayload({ ...raw, status: 'delivered' as const })
    expect(parsed.event).toBe('message_status')
  })

  it('parses timestamp as a Date', () => {
    const parsed = service.parseWebhookPayload(raw)
    expect(parsed.timestamp).toBeInstanceOf(Date)
  })
})
