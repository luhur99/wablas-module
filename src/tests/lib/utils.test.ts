import { formatPhone, isValidIndonesianPhone, chunkArray, sanitizeMessage, sleep, localToUtc } from '@/lib/utils'

describe('formatPhone', () => {
  it('converts 08xx to 628xx', () => {
    expect(formatPhone('081234567890')).toBe('6281234567890')
  })

  it('keeps 62xx unchanged', () => {
    expect(formatPhone('6281234567890')).toBe('6281234567890')
  })

  it('strips non-digit characters', () => {
    expect(formatPhone('+62 812-3456-7890')).toBe('6281234567890')
  })
})

describe('isValidIndonesianPhone', () => {
  it('validates correct number', () => {
    expect(isValidIndonesianPhone('6281234567890')).toBe(true)
  })

  it('rejects too-short number', () => {
    expect(isValidIndonesianPhone('62812')).toBe(false)
  })

  it('rejects non-Indonesian prefix', () => {
    expect(isValidIndonesianPhone('14155552671')).toBe(false)
  })
})

describe('chunkArray', () => {
  it('splits array into equal chunks', () => {
    expect(chunkArray([1, 2, 3, 4], 2)).toEqual([[1, 2], [3, 4]])
  })

  it('handles remainder', () => {
    expect(chunkArray([1, 2, 3], 2)).toEqual([[1, 2], [3]])
  })
})

describe('sanitizeMessage', () => {
  it('trims whitespace', () => {
    expect(sanitizeMessage('  hello  ')).toBe('hello')
  })

  it('normalizes CRLF to LF', () => {
    expect(sanitizeMessage('line1\r\nline2')).toBe('line1\nline2')
  })
})

describe('sleep', () => {
  beforeEach(() => { jest.useFakeTimers() })
  afterEach(()  => { jest.useRealTimers() })

  it('resolves after the specified delay', async () => {
    const promise = sleep(1000)
    jest.advanceTimersByTime(1000)
    await expect(promise).resolves.toBeUndefined()
  })
})

describe('localToUtc', () => {
  it('converts Asia/Jakarta (UTC+7) to UTC correctly', () => {
    // 09:00 WIB = 02:00 UTC
    const result = localToUtc('2025-05-01', '09:00', 'Asia/Jakarta')
    expect(result).toBe('2025-05-01T02:00:00.000Z')
  })

  it('accepts HH:mm:ss time format', () => {
    const result = localToUtc('2025-05-01', '09:00:00', 'Asia/Jakarta')
    expect(result).toBe('2025-05-01T02:00:00.000Z')
  })

  it('converts UTC timezone (no offset)', () => {
    const result = localToUtc('2025-12-31', '23:59:00', 'UTC')
    expect(result).toBe('2025-12-31T23:59:00.000Z')
  })
})
