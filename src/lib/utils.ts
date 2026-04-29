export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('0')) {
    return '62' + digits.slice(1)
  }
  if (digits.startsWith('62')) {
    return digits
  }
  return digits
}

export function isValidIndonesianPhone(phone: string): boolean {
  const formatted = formatPhone(phone)
  return /^62[0-9]{9,13}$/.test(formatted)
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

export function sanitizeMessage(message: string): string {
  return message.trim().replace(/\r\n/g, '\n')
}

/**
 * Convert a local date + time in the given IANA timezone to a UTC ISO string.
 * Uses the Intl locale-string offset trick — no external date library needed.
 *
 * @param date - YYYY-MM-DD
 * @param time - HH:mm or HH:mm:ss
 * @param timezone - IANA timezone identifier (e.g. 'Asia/Jakarta')
 */
export function localToUtc(date: string, time: string, timezone: string): string {
  const normalTime = time.length === 5 ? `${time}:00` : time
  // Force 'Z' so the anchor timestamp is UTC-based, making the offset
  // calculation independent of the machine's local timezone.
  const anchor  = new Date(`${date}T${normalTime}Z`)
  const inTZ    = new Date(anchor.toLocaleString('en-US', { timeZone: timezone }))
  const inUTC   = new Date(anchor.toLocaleString('en-US', { timeZone: 'UTC' }))
  const offsetMs = inTZ.getTime() - inUTC.getTime()
  return new Date(anchor.getTime() - offsetMs).toISOString()
}
