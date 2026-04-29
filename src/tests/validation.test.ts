/**
 * Tests for src/lib/validation.ts
 *
 * Covers both the Result-based validators (used internally by validateBody)
 * and the throw-based validators (used in route handlers).
 */

import {
  // Result-based
  validatePhone,
  validateString,
  validateUrl,
  validateEnum,
  validateDate,
  validateTime,
  validateTimezone,
  validatePhoneArray,
  validateOptionalString,
  validateBody,
  // Throw-based
  validatePhoneNumber,
  validateMessage,
  validateDateTime,
  validateMediaUrl,
} from '@/lib/validation'
import { ValidationError } from '@/lib/error'

// ─── validatePhone (Result) ───────────────────────────────────────────────────

describe('validatePhone', () => {
  it('accepts 62xxx format', () => {
    const r = validatePhone('6281234567890')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('6281234567890')
  })

  it('normalises 0xxx → 62xxx', () => {
    const r = validatePhone('081234567890')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('6281234567890')
  })

  it('strips formatting characters', () => {
    const r = validatePhone('+62 812-3456-7890')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('6281234567890')
  })

  it('rejects empty string', () => {
    expect(validatePhone('').ok).toBe(false)
  })

  it('rejects non-Indonesian prefix', () => {
    expect(validatePhone('14155552671').ok).toBe(false)
  })

  it('rejects too-short number', () => {
    expect(validatePhone('62812').ok).toBe(false)
  })

  it('rejects non-string', () => {
    expect(validatePhone(null).ok).toBe(false)
    expect(validatePhone(undefined).ok).toBe(false)
    expect(validatePhone(123).ok).toBe(false)
  })

  it('uses custom label in error messages', () => {
    const r = validatePhone('', 'recipient')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('recipient')
  })
})

// ─── validateString (Result) ──────────────────────────────────────────────────

describe('validateString', () => {
  it('accepts a non-empty string', () => {
    const r = validateString('hello', 'field')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('hello')
  })

  it('trims whitespace', () => {
    const r = validateString('  hi  ', 'field')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('hi')
  })

  it('rejects empty string', () => {
    expect(validateString('', 'field').ok).toBe(false)
  })

  it('rejects whitespace-only string', () => {
    expect(validateString('   ', 'field').ok).toBe(false)
  })

  it('enforces maxLength', () => {
    const r = validateString('abcdef', 'field', { maxLength: 3 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('3')
  })

  it('enforces minLength', () => {
    const r = validateString('ab', 'field', { minLength: 5 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('5')
  })

  it('accepts string at exact maxLength', () => {
    expect(validateString('abc', 'f', { maxLength: 3 }).ok).toBe(true)
  })
})

// ─── validateUrl (Result) ─────────────────────────────────────────────────────

describe('validateUrl', () => {
  it('accepts https:// URL', () => {
    expect(validateUrl('https://example.com/img.jpg').ok).toBe(true)
  })

  it('accepts http:// URL', () => {
    expect(validateUrl('http://example.com').ok).toBe(true)
  })

  it('rejects a non-URL string', () => {
    expect(validateUrl('not a url').ok).toBe(false)
  })

  it('rejects ftp:// URL', () => {
    expect(validateUrl('ftp://example.com/file.pdf').ok).toBe(false)
  })

  it('rejects empty string', () => {
    expect(validateUrl('').ok).toBe(false)
  })
})

// ─── validateEnum (Result) ────────────────────────────────────────────────────

describe('validateEnum', () => {
  const statuses = ['pending', 'sent', 'failed'] as const

  it('accepts a valid member', () => {
    const r = validateEnum('sent', statuses, 'status')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('sent')
  })

  it('rejects a value not in the set', () => {
    const r = validateEnum('delivered', statuses, 'status')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('pending, sent, failed')
  })
})

// ─── validateDate (Result) ────────────────────────────────────────────────────

describe('validateDate', () => {
  it('accepts YYYY-MM-DD', () => {
    expect(validateDate('2025-05-01').ok).toBe(true)
  })

  it('rejects wrong format', () => {
    expect(validateDate('01/05/2025').ok).toBe(false)
    expect(validateDate('2025-5-1').ok).toBe(false)
  })

  it('rejects invalid month', () => {
    expect(validateDate('2025-13-01').ok).toBe(false)
  })

  it('rejects invalid day', () => {
    expect(validateDate('2025-01-00').ok).toBe(false)
  })

  it('rejects empty string', () => {
    expect(validateDate('').ok).toBe(false)
  })
})

// ─── validateTime (Result) ────────────────────────────────────────────────────

describe('validateTime', () => {
  it('accepts HH:mm', () => {
    expect(validateTime('09:00').ok).toBe(true)
  })

  it('accepts HH:mm:ss', () => {
    expect(validateTime('23:59:59').ok).toBe(true)
  })

  it('rejects invalid hour', () => {
    expect(validateTime('24:00').ok).toBe(false)
  })

  it('rejects invalid minute', () => {
    expect(validateTime('09:60').ok).toBe(false)
  })

  it('rejects wrong format', () => {
    expect(validateTime('9am').ok).toBe(false)
  })
})

// ─── validateTimezone (Result) ────────────────────────────────────────────────

describe('validateTimezone', () => {
  it('accepts Asia/Jakarta', () => {
    expect(validateTimezone('Asia/Jakarta').ok).toBe(true)
  })

  it('accepts UTC', () => {
    expect(validateTimezone('UTC').ok).toBe(true)
  })

  it('accepts America/New_York', () => {
    expect(validateTimezone('America/New_York').ok).toBe(true)
  })

  it('rejects a made-up timezone', () => {
    expect(validateTimezone('Mars/Olympus').ok).toBe(false)
  })

  it('rejects empty string', () => {
    expect(validateTimezone('').ok).toBe(false)
  })
})

// ─── validatePhoneArray (Result) ──────────────────────────────────────────────

describe('validatePhoneArray', () => {
  it('accepts array of valid phones', () => {
    const r = validatePhoneArray(['6281234567890', '6289876543210'])
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toHaveLength(2)
  })

  it('rejects empty array', () => {
    expect(validatePhoneArray([]).ok).toBe(false)
  })

  it('rejects array exceeding max', () => {
    const phones = Array.from({ length: 501 }, (_, i) => `628${10_000_000 + i}`)
    expect(validatePhoneArray(phones, 'phones', { max: 500 }).ok).toBe(false)
  })

  it('rejects array with an invalid phone inside', () => {
    const r = validatePhoneArray(['6281234567890', 'bad'], 'phones')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('phones[1]')
  })

  it('normalises 0xxx phones', () => {
    const r = validatePhoneArray(['081234567890'])
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value[0]).toBe('6281234567890')
  })
})

// ─── validateOptionalString (Result) ─────────────────────────────────────────

describe('validateOptionalString', () => {
  it('returns undefined for null', () => {
    const r = validateOptionalString(null, 'field')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBeUndefined()
  })

  it('returns undefined for empty string', () => {
    const r = validateOptionalString('', 'field')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBeUndefined()
  })

  it('validates a present string', () => {
    const r = validateOptionalString('hello', 'field', { maxLength: 3 })
    expect(r.ok).toBe(false)
  })

  it('accepts a valid present string', () => {
    const r = validateOptionalString('hi', 'field', { maxLength: 5 })
    expect(r.ok).toBe(true)
  })
})

// ─── validateBody (Result) ────────────────────────────────────────────────────

describe('validateBody', () => {
  it('returns ok with all validated values', () => {
    const r = validateBody(
      { phone: '6281234567890', message: 'Hello' },
      {
        phone:   { type: 'phone',  label: 'phone' },
        message: { type: 'string', label: 'message' },
      }
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.values.phone).toBe('6281234567890')
      expect(r.values.message).toBe('Hello')
    }
  })

  it('collects multiple errors', () => {
    const r = validateBody(
      { phone: 'bad', message: '' },
      {
        phone:   { type: 'phone',  label: 'phone' },
        message: { type: 'string', label: 'message' },
      }
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.length).toBe(2)
  })

  it('handles optional string absent', () => {
    const r = validateBody(
      { message: 'hi' },
      {
        message: { type: 'string', label: 'message' },
        caption: { type: 'string', label: 'caption', optional: true },
      }
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.values.caption).toBeUndefined()
  })

  it('validates date and timezone fields', () => {
    const r = validateBody(
      { date: '2025-05-01', time: '09:00', timezone: 'Asia/Jakarta' },
      {
        date:     { type: 'date',     label: 'date' },
        time:     { type: 'time',     label: 'time' },
        timezone: { type: 'timezone', label: 'timezone' },
      }
    )
    expect(r.ok).toBe(true)
  })

  it('rejects invalid enum', () => {
    const r = validateBody(
      { status: 'unknown' },
      { status: { type: 'enum', label: 'status', allowed: ['new', 'sent'] as const } }
    )
    expect(r.ok).toBe(false)
  })
})

// ─── validatePhoneNumber (throw-based) ───────────────────────────────────────

describe('validatePhoneNumber', () => {
  it('accepts and returns normalised 62xxx phone', () => {
    expect(validatePhoneNumber('6281234567890')).toBe('6281234567890')
  })

  it('normalises 0xxx and returns 62xxx', () => {
    expect(validatePhoneNumber('081234567890')).toBe('6281234567890')
  })

  it('throws ValidationError for invalid phone', () => {
    expect(() => validatePhoneNumber('abc')).toThrow(ValidationError)
    expect(() => validatePhoneNumber('abc')).toThrow(/valid Indonesian number/i)
  })

  it('throws ValidationError for empty string', () => {
    expect(() => validatePhoneNumber('')).toThrow(ValidationError)
  })
})

// ─── validateMessage (throw-based) ───────────────────────────────────────────

describe('validateMessage', () => {
  it('accepts a normal message', () => {
    expect(validateMessage('Hello!')).toBe('Hello!')
  })

  it('trims surrounding whitespace', () => {
    expect(validateMessage('  hi  ')).toBe('hi')
  })

  it('throws for empty string', () => {
    expect(() => validateMessage('')).toThrow(ValidationError)
  })

  it('throws for whitespace-only string', () => {
    expect(() => validateMessage('   ')).toThrow(ValidationError)
  })

  it('accepts message at exactly 4096 characters (default max)', () => {
    expect(() => validateMessage('a'.repeat(4096))).not.toThrow()
  })

  it('throws for message over 4096 characters', () => {
    expect(() => validateMessage('a'.repeat(4097))).toThrow(ValidationError)
    expect(() => validateMessage('a'.repeat(4097))).toThrow(/4096/)
  })

  it('respects custom maxLength', () => {
    expect(() => validateMessage('hello', { maxLength: 3 })).toThrow(ValidationError)
    expect(() => validateMessage('hi', { maxLength: 3 })).not.toThrow()
  })

  it('throws for message containing null bytes', () => {
    expect(() => validateMessage('hello\0world')).toThrow(ValidationError)
    expect(() => validateMessage('hello\0world')).toThrow(/null byte/i)
  })
})

// ─── validateDateTime (throw-based) ──────────────────────────────────────────

describe('validateDateTime', () => {
  it('returns structured object for valid inputs', () => {
    const result = validateDateTime('2025-05-01', '09:00:00', 'Asia/Jakarta')
    expect(result).toEqual({ date: '2025-05-01', time: '09:00:00', timezone: 'Asia/Jakarta' })
  })

  it('accepts HH:mm time (without seconds)', () => {
    expect(() => validateDateTime('2025-05-01', '09:00', 'UTC')).not.toThrow()
  })

  it('throws for invalid date format', () => {
    expect(() => validateDateTime('01-05-2025', '09:00', 'UTC')).toThrow(ValidationError)
  })

  it('throws for invalid time format', () => {
    expect(() => validateDateTime('2025-05-01', '9am', 'UTC')).toThrow(ValidationError)
  })

  it('throws for invalid hour', () => {
    expect(() => validateDateTime('2025-05-01', '25:00', 'UTC')).toThrow(ValidationError)
  })

  it('throws for invalid timezone', () => {
    expect(() => validateDateTime('2025-05-01', '09:00', 'Mars/Olympus')).toThrow(ValidationError)
  })

  it('throws for empty timezone', () => {
    expect(() => validateDateTime('2025-05-01', '09:00', '')).toThrow(ValidationError)
  })

  it('accepts UTC timezone', () => {
    expect(() => validateDateTime('2025-12-31', '23:59:59', 'UTC')).not.toThrow()
  })
})

// ─── validateMediaUrl (throw-based) ──────────────────────────────────────────

describe('validateMediaUrl', () => {
  it('accepts a valid https image URL', () => {
    const url = 'https://cdn.example.com/photo.jpg'
    expect(validateMediaUrl(url)).toBe(url)
  })

  it('accepts document URL', () => {
    expect(() => validateMediaUrl('https://files.example.com/report.pdf')).not.toThrow()
  })

  it('accepts video URL', () => {
    expect(() => validateMediaUrl('https://cdn.example.com/video.mp4')).not.toThrow()
  })

  it('accepts audio URL', () => {
    expect(() => validateMediaUrl('https://cdn.example.com/voice.mp3')).not.toThrow()
  })

  it('throws for empty string', () => {
    expect(() => validateMediaUrl('')).toThrow(ValidationError)
  })

  it('throws for http:// URL (not https)', () => {
    expect(() => validateMediaUrl('http://cdn.example.com/img.jpg')).toThrow(ValidationError)
    expect(() => validateMediaUrl('http://cdn.example.com/img.jpg')).toThrow(/https/i)
  })

  it('throws for malformed URL', () => {
    expect(() => validateMediaUrl('not-a-url')).toThrow(ValidationError)
  })

  it('throws for unsupported file extension', () => {
    expect(() => validateMediaUrl('https://example.com/archive.zip')).toThrow(ValidationError)
  })

  it('throws for URL with no file extension', () => {
    expect(() => validateMediaUrl('https://example.com/file')).toThrow(ValidationError)
  })
})
