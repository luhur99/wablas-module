import axios, {
  AxiosError,
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios'
import crypto from 'crypto'
import type {
  WablasSendOptions,
  WablasTextPayload,
  WablasImagePayload,
  WablasDocumentPayload,
  WablasVideoPayload,
  WablasAudioPayload,
  WablasLocationPayload,
  WablasListMessagePayload,
  WablasListSection,
  WablasBulkItem,
  WablasSchedulePayload,
  WablasScheduleUpdatePayload,
  WablasScheduleFilters,
  WablasScheduleRecord,
  WablasAgentData,
  WablasAgent,
  WablasPhoneCheckResult,
  WablasContactGroup,
  WablasDevice,
  WablasServer,
  WablasReportFilters,
  WablasMessageRecord,
  WablasRealtimeReport,
  WablasWebhookPayload,
  WablasParsedWebhook,
  WablasWebhookEvent,
  WablasBaseResponse,
  WablasDataResponse,
  WablasPaginatedResponse,
  WablasSentMessageData,
  WablasSendResponse,
  WablasBulkResponse,
} from '@/types/wablas'

// ─── Custom Error Classes ─────────────────────────────────────────────────────

export class WablasError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode?: number,
    public readonly raw?: unknown
  ) {
    super(message)
    this.name = 'WablasError'
  }
}

export class WablasValidationError extends WablasError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR')
    this.name = 'WablasValidationError'
  }
}

export class WablasRateLimitError extends WablasError {
  constructor(public readonly retryAfterSeconds: number) {
    super(`Rate limit exceeded. Retry after ${retryAfterSeconds}s`, 'RATE_LIMIT', 429)
    this.name = 'WablasRateLimitError'
  }
}

export class WablasAuthError extends WablasError {
  constructor() {
    super('Invalid or expired Wablas token', 'AUTH_ERROR', 401)
    this.name = 'WablasAuthError'
  }
}

// ─── Logger Interface ─────────────────────────────────────────────────────────

export interface WablasLogger {
  info(msg: string, meta?: Record<string, unknown>): void
  warn(msg: string, meta?: Record<string, unknown>): void
  error(msg: string, meta?: Record<string, unknown>): void
}

const defaultLogger: WablasLogger = {
  info: (msg, meta) => console.info(`[Wablas] ${msg}`, meta ?? ''),
  warn: (msg, meta) => console.warn(`[Wablas] ${msg}`, meta ?? ''),
  error: (msg, meta) => console.error(`[Wablas] ${msg}`, meta ?? ''),
}

// ─── Service Options ──────────────────────────────────────────────────────────

export interface WablasServiceOptions {
  /** Base API URL — defaults to https://console.wablas.com/api */
  baseURL?: string
  /** Request timeout in ms — defaults to 30 000 */
  timeout?: number
  /** Maximum automatic retries on transient failures — defaults to 3 */
  maxRetries?: number
  /** Custom logger implementation */
  logger?: WablasLogger
  /** Disable all request/response logging */
  silent?: boolean
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Exponential back-off: 1 s, 2 s, 4 s … */
function backoff(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 30_000)
}

const INDONESIAN_PHONE_RE = /^62[0-9]{9,13}$/

function assertPhone(phone: string, label = 'phone'): void {
  if (!phone || typeof phone !== 'string') {
    throw new WablasValidationError(`${label} must be a non-empty string`)
  }
  const digits = phone.replace(/\D/g, '')
  if (!INDONESIAN_PHONE_RE.test(digits)) {
    throw new WablasValidationError(
      `${label} "${phone}" is not a valid Indonesian number (expected format: 628xxxxxxxxxx)`
    )
  }
}

function assertUrl(url: string, label = 'url'): void {
  if (!url || typeof url !== 'string') {
    throw new WablasValidationError(`${label} must be a non-empty string`)
  }
  try {
    new URL(url)
  } catch {
    throw new WablasValidationError(`${label} "${url}" is not a valid URL`)
  }
}

function assertNonEmpty<T>(arr: T[], label = 'array'): void {
  if (!Array.isArray(arr) || arr.length === 0) {
    throw new WablasValidationError(`${label} must be a non-empty array`)
  }
}

function normalizeBaseUrl(input?: string): string {
  const fallback = 'https://console.wablas.com/api'
  const raw = (input ?? fallback).trim().replace(/\/$/, '')

  try {
    const url = new URL(raw)
    const host = url.hostname.toLowerCase()

    // console.wablas.com expects /api; many regional/custom hosts already expose
    // the API at root and should not be rewritten.
    if (host === 'console.wablas.com' && !url.pathname.endsWith('/api')) {
      return `${raw}/api`
    }
  } catch {
    // Keep raw as-is and let Axios surface a clear request error if invalid.
  }

  return raw
}

// ─── Main Service ─────────────────────────────────────────────────────────────

/**
 * WablasService — full-coverage client for the Wablas WhatsApp Business API.
 *
 * @example
 * ```ts
 * const wablas = new WablasService(
 *   process.env.WABLAS_TOKEN!,
 *   process.env.WABLAS_SECRET_KEY!
 * )
 *
 * await wablas.sendMessage('6281234567890', 'Hello!')
 * ```
 */
export class WablasService {
  private readonly http: AxiosInstance
  private readonly httpV2: AxiosInstance
  private readonly secretKey: string
  private readonly log: WablasLogger
  private readonly maxRetries: number

  constructor(token: string, secretKey: string, opts: WablasServiceOptions = {}) {
    if (!token) throw new WablasError('token is required', 'INIT_ERROR')
    if (!secretKey) throw new WablasError('secretKey is required', 'INIT_ERROR')

    this.secretKey = secretKey
    this.maxRetries = opts.maxRetries ?? 3
    this.log = opts.silent ? { info: () => {}, warn: () => {}, error: () => {} } : (opts.logger ?? defaultLogger)

    const baseURL = normalizeBaseUrl(opts.baseURL)
    const timeout = opts.timeout ?? 30_000
    const headers = { Authorization: `${token}.${secretKey}`, 'Content-Type': 'application/json' }

    this.http = axios.create({ baseURL, timeout, headers })
    this.httpV2 = axios.create({ baseURL: `${baseURL}/v2`, timeout, headers })

    this.attachInterceptors(this.http, 'v1')
    this.attachInterceptors(this.httpV2, 'v2')
  }

  // ─── Interceptors ───────────────────────────────────────────────────────────

  private attachInterceptors(instance: AxiosInstance, tag: string): void {
    instance.interceptors.request.use((config: InternalAxiosRequestConfig) => {
      this.log.info(`→ ${config.method?.toUpperCase()} ${config.url}`, { tag })
      return config
    })

    instance.interceptors.response.use(
      (res: AxiosResponse) => {
        this.log.info(`← ${res.status} ${res.config.url}`, { tag })
        return res
      },
      (err: AxiosError) => {
        this.log.error(`← ERROR ${err.response?.status ?? 'network'} ${err.config?.url}`, {
          tag,
          message: (err.response?.data as WablasBaseResponse | undefined)?.message,
        })
        return Promise.reject(err)
      }
    )
  }

  // ─── Retry executor ─────────────────────────────────────────────────────────

  private async execute<T>(
    fn: () => Promise<AxiosResponse<T>>,
    context: string
  ): Promise<T> {
    let lastError: unknown

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await fn()
        const body = res.data as WablasBaseResponse & { data?: unknown }
        if (body.status === false) {
          throw new WablasError(body.message ?? 'Wablas returned status: false', 'API_ERROR')
        }
        return res.data
      } catch (err) {
        lastError = err

        if (err instanceof WablasError) throw err // don't retry logic errors

        if (err instanceof AxiosError) {
          const status = err.response?.status

          if (status === 401) throw new WablasAuthError()

          if (status === 429) {
            const retryAfter = Number(err.response?.headers['retry-after'] ?? 60)
            throw new WablasRateLimitError(retryAfter)
          }

          // 4xx client errors — don't retry
          if (status && status >= 400 && status < 500) {
            const msg =
              (err.response?.data as WablasBaseResponse | undefined)?.message ?? err.message
            throw new WablasError(msg, 'CLIENT_ERROR', status, err.response?.data)
          }
        }

        if (attempt < this.maxRetries) {
          const delay = backoff(attempt)
          this.log.warn(`Retry ${attempt + 1}/${this.maxRetries} for ${context} in ${delay}ms`)
          await sleep(delay)
        }
      }
    }

    throw new WablasError(
      `${context} failed after ${this.maxRetries} retries`,
      'MAX_RETRIES_EXCEEDED',
      undefined,
      lastError
    )
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 1 — MESSAGING
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Send a plain-text WhatsApp message.
   *
   * @example
   * ```ts
   * await wablas.sendMessage('6281234567890', 'Hello {World|there}!', { isSpintax: true })
   * ```
   */
  async sendMessage(
    phone: string,
    message: string,
    options: WablasSendOptions & { isGroup?: boolean } = {}
  ): Promise<WablasSendResponse> {
    assertPhone(phone)
    if (!message?.trim()) throw new WablasValidationError('message must be a non-empty string')

    const payload: WablasTextPayload = { phone, message, ...options }
    return this.execute(
      () => this.http.post<WablasSendResponse>('/send-message', payload),
      'sendMessage'
    )
  }

  /**
   * Send an image via URL with an optional caption.
   *
   * @example
   * ```ts
   * await wablas.sendImage('6281234567890', 'https://example.com/img.jpg', 'Check this out!')
   * ```
   */
  async sendImage(
    phone: string,
    imageUrl: string,
    caption?: string,
    options: WablasSendOptions & { isGroup?: boolean } = {}
  ): Promise<WablasSendResponse> {
    assertPhone(phone)
    assertUrl(imageUrl, 'imageUrl')

    const payload: WablasImagePayload = { phone, image: imageUrl, caption, ...options }
    return this.execute(
      () => this.http.post<WablasSendResponse>('/send-image', payload),
      'sendImage'
    )
  }

  /**
   * Send a document (PDF, DOCX, XLSX, etc.) via URL.
   *
   * @example
   * ```ts
   * await wablas.sendDocument('6281234567890', 'https://example.com/file.pdf', 'Invoice Q1', { fileName: 'invoice-q1.pdf' })
   * ```
   */
  async sendDocument(
    phone: string,
    documentUrl: string,
    caption?: string,
    options: WablasSendOptions & { isGroup?: boolean; fileName?: string } = {}
  ): Promise<WablasSendResponse> {
    assertPhone(phone)
    assertUrl(documentUrl, 'documentUrl')

    const payload: WablasDocumentPayload = { phone, document: documentUrl, caption, ...options }
    return this.execute(
      () => this.http.post<WablasSendResponse>('/send-document', payload),
      'sendDocument'
    )
  }

  /**
   * Send a video via URL with an optional caption.
   *
   * @example
   * ```ts
   * await wablas.sendVideo('6281234567890', 'https://example.com/promo.mp4', 'Watch our promo!')
   * ```
   */
  async sendVideo(
    phone: string,
    videoUrl: string,
    caption?: string,
    options: WablasSendOptions & { isGroup?: boolean } = {}
  ): Promise<WablasSendResponse> {
    assertPhone(phone)
    assertUrl(videoUrl, 'videoUrl')

    const payload: WablasVideoPayload = { phone, video: videoUrl, caption, ...options }
    return this.execute(
      () => this.http.post<WablasSendResponse>('/send-video', payload),
      'sendVideo'
    )
  }

  /**
   * Send an audio file (OGG, MP3, etc.) via URL.
   *
   * @example
   * ```ts
   * await wablas.sendAudio('6281234567890', 'https://example.com/voice.ogg')
   * ```
   */
  async sendAudio(
    phone: string,
    audioUrl: string,
    options: WablasSendOptions & { isGroup?: boolean } = {}
  ): Promise<WablasSendResponse> {
    assertPhone(phone)
    assertUrl(audioUrl, 'audioUrl')

    const payload: WablasAudioPayload = { phone, audio: audioUrl, ...options }
    return this.execute(
      () => this.http.post<WablasSendResponse>('/send-audio', payload),
      'sendAudio'
    )
  }

  /**
   * Send a live location pin.
   *
   * @example
   * ```ts
   * await wablas.sendLocation('6281234567890', '-6.2088', '106.8456', 'Our office')
   * ```
   */
  async sendLocation(
    phone: string,
    latitude: number | string,
    longitude: number | string,
    address?: string
  ): Promise<WablasSendResponse> {
    assertPhone(phone)
    if (latitude === undefined || longitude === undefined) {
      throw new WablasValidationError('latitude and longitude are required')
    }

    const payload: WablasLocationPayload = {
      phone,
      latitude: String(latitude),
      longitude: String(longitude),
      address,
    }
    return this.execute(
      () => this.http.post<WablasSendResponse>('/send-location', payload),
      'sendLocation'
    )
  }

  /**
   * Send an interactive list message (menu-style selection).
   *
   * @example
   * ```ts
   * await wablas.sendListMessage('6281234567890', {
   *   message: 'Choose a service:',
   *   buttonText: 'Open Menu',
   *   sections: [{ title: 'Plans', rows: [{ id: 'basic', title: 'Basic Plan' }] }]
   * })
   * ```
   */
  async sendListMessage(
    phone: string,
    payload: Omit<WablasListMessagePayload, 'phone'>
  ): Promise<WablasSendResponse> {
    assertPhone(phone)
    if (!payload.sections?.length) {
      throw new WablasValidationError('sections must be a non-empty array')
    }

    return this.execute(
      () => this.http.post<WablasSendResponse>('/send-list-message', { phone, ...payload }),
      'sendListMessage'
    )
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 2 — BULK MESSAGING (API V2)
  // ──────────────────────────────────────────────────────────────────────────────

  private buildBulkItems(
    phones: string[],
    base: Omit<WablasBulkItem, 'phone'>
  ): WablasBulkItem[] {
    assertNonEmpty(phones, 'phones')
    phones.forEach((p, i) => assertPhone(p, `phones[${i}]`))
    return phones.map((phone) => ({ phone, ...base }))
  }

  /**
   * Send a text message to multiple recipients (Wablas API V2).
   *
   * @example
   * ```ts
   * await wablas.sendBulkMessage(
   *   ['6281234567890', '6289876543210'],
   *   '{Hello|Hi} {friend|buddy}!',
   *   { isSpintax: true, isRandomDevice: true }
   * )
   * ```
   */
  async sendBulkMessage(
    phones: string[],
    message: string,
    options: WablasSendOptions = {}
  ): Promise<WablasBulkResponse> {
    if (!message?.trim()) throw new WablasValidationError('message must be a non-empty string')

    const data = this.buildBulkItems(phones, { message, ...options })
    return this.execute(
      () => this.httpV2.post<WablasBulkResponse>('/send-bulk-message', { data }),
      'sendBulkMessage'
    )
  }

  /**
   * Send an image to multiple recipients (Wablas API V2).
   *
   * @example
   * ```ts
   * await wablas.sendBulkImage(phones, 'https://example.com/banner.jpg', 'Promo!')
   * ```
   */
  async sendBulkImage(
    phones: string[],
    imageUrl: string,
    caption?: string,
    options: WablasSendOptions = {}
  ): Promise<WablasBulkResponse> {
    assertUrl(imageUrl, 'imageUrl')

    const data = this.buildBulkItems(phones, { image: imageUrl, caption, ...options })
    return this.execute(
      () => this.httpV2.post<WablasBulkResponse>('/send-bulk-image', { data }),
      'sendBulkImage'
    )
  }

  /**
   * Send a document to multiple recipients (Wablas API V2).
   *
   * @example
   * ```ts
   * await wablas.sendBulkDocument(phones, 'https://example.com/catalog.pdf', 'Our Catalog')
   * ```
   */
  async sendBulkDocument(
    phones: string[],
    documentUrl: string,
    caption?: string,
    options: WablasSendOptions & { fileName?: string } = {}
  ): Promise<WablasBulkResponse> {
    assertUrl(documentUrl, 'documentUrl')

    const data = this.buildBulkItems(phones, { document: documentUrl, caption, ...options })
    return this.execute(
      () => this.httpV2.post<WablasBulkResponse>('/send-bulk-document', { data }),
      'sendBulkDocument'
    )
  }

  /**
   * Send a video to multiple recipients (Wablas API V2).
   *
   * @example
   * ```ts
   * await wablas.sendBulkVideo(phones, 'https://example.com/promo.mp4', 'Watch now!')
   * ```
   */
  async sendBulkVideo(
    phones: string[],
    videoUrl: string,
    caption?: string,
    options: WablasSendOptions = {}
  ): Promise<WablasBulkResponse> {
    assertUrl(videoUrl, 'videoUrl')

    const data = this.buildBulkItems(phones, { video: videoUrl, caption, ...options })
    return this.execute(
      () => this.httpV2.post<WablasBulkResponse>('/send-bulk-video', { data }),
      'sendBulkVideo'
    )
  }

  /**
   * Send an audio file to multiple recipients (Wablas API V2).
   *
   * @example
   * ```ts
   * await wablas.sendBulkAudio(phones, 'https://example.com/voice.ogg')
   * ```
   */
  async sendBulkAudio(
    phones: string[],
    audioUrl: string,
    options: WablasSendOptions = {}
  ): Promise<WablasBulkResponse> {
    assertUrl(audioUrl, 'audioUrl')

    const data = this.buildBulkItems(phones, { audio: audioUrl, ...options })
    return this.execute(
      () => this.httpV2.post<WablasBulkResponse>('/send-bulk-audio', { data }),
      'sendBulkAudio'
    )
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 3 — SCHEDULING
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Schedule a message for future delivery.
   *
   * @param date - ISO date string or "YYYY-MM-DD"
   * @param time - "HH:mm" 24-hour format
   * @param timezone - IANA timezone, defaults to "Asia/Jakarta"
   *
   * @example
   * ```ts
   * await wablas.scheduleMessage(
   *   '6281234567890',
   *   'Good morning!',
   *   '2025-01-15',
   *   '08:00',
   *   'Asia/Jakarta'
   * )
   * ```
   */
  async scheduleMessage(
    phone: string,
    message: string,
    date: string,
    time: string,
    timezone: string = 'Asia/Jakarta',
    options: WablasSendOptions & { isGroup?: boolean } = {}
  ): Promise<WablasDataResponse<WablasScheduleRecord>> {
    assertPhone(phone)
    if (!message?.trim()) throw new WablasValidationError('message must be a non-empty string')
    if (!date) throw new WablasValidationError('date is required (YYYY-MM-DD)')
    if (!time) throw new WablasValidationError('time is required (HH:mm)')

    const payload: WablasSchedulePayload = {
      phone,
      message,
      scheduledDate: date,
      scheduledTime: time,
      timezone,
      ...options,
    }
    return this.execute(
      () => this.http.post<WablasDataResponse<WablasScheduleRecord>>('/schedule', payload),
      'scheduleMessage'
    )
  }

  /**
   * Update a pending scheduled message.
   *
   * @example
   * ```ts
   * await wablas.updateSchedule('sched-123', { message: 'Updated message', scheduledTime: '09:00' })
   * ```
   */
  async updateSchedule(
    scheduleId: string,
    data: WablasScheduleUpdatePayload
  ): Promise<WablasDataResponse<WablasScheduleRecord>> {
    if (!scheduleId) throw new WablasValidationError('scheduleId is required')

    return this.execute(
      () => this.http.put<WablasDataResponse<WablasScheduleRecord>>(`/schedule/${scheduleId}`, data),
      'updateSchedule'
    )
  }

  /**
   * Cancel a pending scheduled message without deleting the record.
   *
   * @example
   * ```ts
   * await wablas.cancelSchedule('sched-123')
   * ```
   */
  async cancelSchedule(scheduleId: string): Promise<WablasBaseResponse> {
    if (!scheduleId) throw new WablasValidationError('scheduleId is required')

    return this.execute(
      () => this.http.delete<WablasBaseResponse>(`/schedule/${scheduleId}/cancel`),
      'cancelSchedule'
    )
  }

  /**
   * Permanently delete a scheduled message record.
   *
   * @example
   * ```ts
   * await wablas.deleteSchedule('sched-123')
   * ```
   */
  async deleteSchedule(scheduleId: string): Promise<WablasBaseResponse> {
    if (!scheduleId) throw new WablasValidationError('scheduleId is required')

    return this.execute(
      () => this.http.delete<WablasBaseResponse>(`/schedule/${scheduleId}`),
      'deleteSchedule'
    )
  }

  /**
   * List scheduled messages with optional filters.
   *
   * @example
   * ```ts
   * const schedules = await wablas.listSchedules({ status: 'pending', page: 1, limit: 20 })
   * ```
   */
  async listSchedules(
    filters: WablasScheduleFilters = {}
  ): Promise<WablasPaginatedResponse<WablasScheduleRecord>> {
    return this.execute(
      () =>
        this.http.get<WablasPaginatedResponse<WablasScheduleRecord>>('/schedule', {
          params: filters,
        }),
      'listSchedules'
    )
  }

  /**
   * Alias for listSchedules — returns same paginated schedule list.
   *
   * @example
   * ```ts
   * const result = await wablas.getScheduleList({ page: 2, limit: 50 })
   * ```
   */
  async getScheduleList(
    options: Pick<WablasScheduleFilters, 'page' | 'limit'> = {}
  ): Promise<WablasPaginatedResponse<WablasScheduleRecord>> {
    return this.listSchedules(options)
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 4 — AGENT / HELPDESK
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Create a helpdesk agent who can handle inbound chats.
   *
   * @example
   * ```ts
   * const agent = await wablas.createAgent({ name: 'Alice', email: 'alice@company.com', role: 'agent' })
   * ```
   */
  async createAgent(agentData: WablasAgentData): Promise<WablasDataResponse<WablasAgent>> {
    if (!agentData.name) throw new WablasValidationError('agent name is required')
    if (!agentData.email) throw new WablasValidationError('agent email is required')

    return this.execute(
      () => this.http.post<WablasDataResponse<WablasAgent>>('/agent', agentData),
      'createAgent'
    )
  }

  /**
   * Assign an agent to handle an inbound message / open ticket.
   *
   * @param agentEmail - Email of the agent to assign
   * @param messageId  - The inbound message ID from a webhook payload
   *
   * @example
   * ```ts
   * await wablas.assignAgentToChat('alice@company.com', 'msg-abc123')
   * ```
   */
  async assignAgentToChat(agentEmail: string, messageId: string): Promise<WablasBaseResponse> {
    if (!agentEmail) throw new WablasValidationError('agentEmail is required')
    if (!messageId) throw new WablasValidationError('messageId is required')

    return this.execute(
      () =>
        this.http.post<WablasBaseResponse>('/agent/assign', {
          agentEmail,
          messageId,
        }),
      'assignAgentToChat'
    )
  }

  /**
   * Close the helpdesk ticket / conversation for a given phone number.
   *
   * @example
   * ```ts
   * await wablas.closeTicket('6281234567890')
   * ```
   */
  async closeTicket(phone: string): Promise<WablasBaseResponse> {
    assertPhone(phone)

    return this.execute(
      () => this.http.post<WablasBaseResponse>('/agent/close-ticket', { phone }),
      'closeTicket'
    )
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 5 — CONTACTS
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Check whether one or more phone numbers are registered and active on WhatsApp.
   *
   * @example
   * ```ts
   * const results = await wablas.checkPhoneActive(['6281234567890', '6289876543210'])
   * results.forEach(r => console.log(r.phone, r.isRegistered))
   * ```
   */
  async checkPhoneActive(phones: string[]): Promise<WablasPhoneCheckResult[]> {
    assertNonEmpty(phones, 'phones')
    phones.forEach((p, i) => assertPhone(p, `phones[${i}]`))

    const res = await this.execute(
      () =>
        this.http.post<WablasDataResponse<WablasPhoneCheckResult[]>>('/check-phone', {
          phones,
        }),
      'checkPhoneActive'
    )
    return res.data
  }

  /**
   * Create a named contact group pre-populated with phone numbers.
   *
   * @example
   * ```ts
   * const group = await wablas.createContactGroup('VIP Customers', ['6281234567890'])
   * ```
   */
  async createContactGroup(
    name: string,
    phones: string[]
  ): Promise<WablasDataResponse<WablasContactGroup>> {
    if (!name?.trim()) throw new WablasValidationError('group name is required')
    assertNonEmpty(phones, 'phones')
    phones.forEach((p, i) => assertPhone(p, `phones[${i}]`))

    return this.execute(
      () => this.http.post<WablasDataResponse<WablasContactGroup>>('/contact/group', { name, phones }),
      'createContactGroup'
    )
  }

  /**
   * Remove a specific phone number from a contact group.
   *
   * @example
   * ```ts
   * await wablas.deleteContactFromGroup('group-abc', '6281234567890')
   * ```
   */
  async deleteContactFromGroup(groupId: string, phone: string): Promise<WablasBaseResponse> {
    if (!groupId) throw new WablasValidationError('groupId is required')
    assertPhone(phone)

    return this.execute(
      () =>
        this.http.delete<WablasBaseResponse>(`/contact/group/${groupId}/${phone}`),
      'deleteContactFromGroup'
    )
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 6 — DEVICE MANAGEMENT
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Retrieve current device/session information including quota and battery.
   *
   * @example
   * ```ts
   * const device = await wablas.getDeviceInfo()
   * console.log(device.status, device.battery)
   * ```
   */
  async getDeviceInfo(): Promise<WablasDevice> {
    const res = await this.execute(
      () => this.http.get<WablasDataResponse<WablasDevice>>('/device/info'),
      'getDeviceInfo'
    )
    return res.data
  }

  /**
   * Retrieve the list of available Wablas servers and their health status.
   *
   * @example
   * ```ts
   * const servers = await wablas.getAvailableServers()
   * ```
   */
  async getAvailableServers(): Promise<WablasServer[]> {
    const res = await this.execute(
      () => this.http.get<WablasDataResponse<WablasServer[]>>('/server'),
      'getAvailableServers'
    )
    return res.data
  }

  /**
   * Change the WhatsApp number linked to the Wablas device (requires re-scan QR).
   *
   * @example
   * ```ts
   * await wablas.changeDeviceNumber('6289876543210')
   * ```
   */
  async changeDeviceNumber(newPhone: string): Promise<WablasBaseResponse> {
    assertPhone(newPhone, 'newPhone')

    return this.execute(
      () => this.http.post<WablasBaseResponse>('/device/change-number', { phone: newPhone }),
      'changeDeviceNumber'
    )
  }

  /**
   * Update the webhook URL where Wablas will POST incoming message events.
   *
   * @example
   * ```ts
   * await wablas.changeWebhookUrl('https://myapp.com/api/webhook')
   * ```
   */
  async changeWebhookUrl(webhookUrl: string): Promise<WablasBaseResponse> {
    assertUrl(webhookUrl, 'webhookUrl')

    return this.execute(
      () => this.http.post<WablasBaseResponse>('/device/change-webhook', { webhookUrl }),
      'changeWebhookUrl'
    )
  }

  /**
   * Restart the WhatsApp session on the Wablas device without losing the connection.
   *
   * @example
   * ```ts
   * await wablas.restartDevice()
   * ```
   */
  async restartDevice(): Promise<WablasBaseResponse> {
    return this.execute(
      () => this.http.post<WablasBaseResponse>('/device/restart', {}),
      'restartDevice'
    )
  }

  /**
   * Force-disconnect the WhatsApp session (requires QR scan to reconnect).
   *
   * @example
   * ```ts
   * await wablas.disconnectDevice()
   * ```
   */
  async disconnectDevice(): Promise<WablasBaseResponse> {
    return this.execute(
      () => this.http.post<WablasBaseResponse>('/device/disconnect', {}),
      'disconnectDevice'
    )
  }

  /**
   * Generate a new API token for the current device.
   * Store the new token immediately — the old one is invalidated.
   *
   * @example
   * ```ts
   * const { data } = await wablas.generateToken()
   * console.log('New token:', data.token)
   * ```
   */
  async generateToken(): Promise<WablasDataResponse<{ token: string }>> {
    return this.execute(
      () => this.http.post<WablasDataResponse<{ token: string }>>('/generate-token', {}),
      'generateToken'
    )
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 7 — REPORTING
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Retrieve a paginated history of sent/received messages with optional filters.
   *
   * @example
   * ```ts
   * const report = await wablas.getMessageReport({ startDate: '2025-01-01', status: 'delivered', page: 1, limit: 50 })
   * ```
   */
  async getMessageReport(
    filters: WablasReportFilters = {}
  ): Promise<WablasPaginatedResponse<WablasMessageRecord>> {
    return this.execute(
      () =>
        this.http.get<WablasPaginatedResponse<WablasMessageRecord>>('/report', {
          params: filters,
        }),
      'getMessageReport'
    )
  }

  /**
   * Retrieve a real-time summary of message counts by status for today.
   *
   * @example
   * ```ts
   * const stats = await wablas.getRealtimeReport()
   * console.log(`Sent: ${stats.totalSent}, Failed: ${stats.totalFailed}`)
   * ```
   */
  async getRealtimeReport(
    filters: Pick<WablasReportFilters, 'startDate' | 'endDate'> = {}
  ): Promise<WablasRealtimeReport> {
    const res = await this.execute(
      () =>
        this.http.get<WablasDataResponse<WablasRealtimeReport>>('/realtime-report', {
          params: filters,
        }),
      'getRealtimeReport'
    )
    return res.data
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // SECTION 8 — UTILITIES
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Verify that an incoming webhook request was signed by Wablas using HMAC-SHA256.
   * Call this at the top of your webhook handler to reject forged payloads.
   *
   * @param payload   - Raw request body as a string (do NOT parse JSON first)
   * @param signature - Value of the `X-Wablas-Signature` header
   *
   * @example
   * ```ts
   * // In your Next.js route handler:
   * const rawBody = await request.text()
   * const sig = request.headers.get('x-wablas-signature') ?? ''
   * if (!wablas.verifyWebhookSignature(rawBody, sig)) {
   *   return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
   * }
   * ```
   */
  verifyWebhookSignature(payload: string, signature: string): boolean {
    if (!payload || !signature) return false
    const expected = crypto
      .createHmac('sha256', this.secretKey)
      .update(payload, 'utf8')
      .digest('hex')
    // Constant-time comparison to prevent timing attacks
    try {
      return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    } catch {
      return false
    }
  }

  /**
   * Normalize a raw Wablas webhook payload into a structured, app-friendly object.
   *
   * @example
   * ```ts
   * const parsed = wablas.parseWebhookPayload(raw)
   * if (parsed.type === 'image') {
   *   console.log('Image received:', parsed.media?.url)
   * }
   * ```
   */
  parseWebhookPayload(payload: WablasWebhookPayload): WablasParsedWebhook {
    const event: WablasWebhookEvent =
      payload.status === 'received' || payload.status === 'read'
        ? 'message'
        : 'message_status'

    return {
      event,
      messageId: payload.id,
      phone: payload.phone,
      message: payload.message,
      type: payload.messageType,
      direction: payload.isFromMe ? 'outbound' : 'inbound',
      isGroup: payload.isGroup,
      timestamp: new Date(payload.moment),
      sender: payload.sender,
      media: payload.file
        ? {
            url: payload.file.url,
            mimeType: payload.file.mimeType,
            fileName: payload.file.fileName,
          }
        : undefined,
      location: payload.location,
      raw: payload,
    }
  }

  /**
   * Handle a parsed webhook event by routing it to the appropriate callback.
   * Override the relevant `on*` methods or pass a handler map.
   *
   * Fires synchronously — for async processing, push to a queue inside the handler.
   *
   * @example
   * ```ts
   * wablas.handleWebhookEvent(parsed, {
   *   onMessage: async (msg) => {
   *     await saveToDatabase(msg)
   *     if (msg.message.toLowerCase() === 'halo') {
   *       await wablas.sendMessage(msg.phone, 'Halo juga!')
   *     }
   *   },
   *   onStatusUpdate: (msg) => console.log(`${msg.messageId} → ${msg.event}`)
   * })
   * ```
   */
  handleWebhookEvent(
    webhook: WablasParsedWebhook,
    handlers: {
      onMessage?: (msg: WablasParsedWebhook) => void | Promise<void>
      onStatusUpdate?: (msg: WablasParsedWebhook) => void | Promise<void>
      onDeviceStatus?: (msg: WablasParsedWebhook) => void | Promise<void>
      onUnknown?: (msg: WablasParsedWebhook) => void | Promise<void>
    } = {}
  ): void {
    switch (webhook.event) {
      case 'message':
        handlers.onMessage?.(webhook)
        break
      case 'message_status':
        handlers.onStatusUpdate?.(webhook)
        break
      case 'device_status':
        handlers.onDeviceStatus?.(webhook)
        break
      default:
        handlers.onUnknown?.(webhook)
        this.log.warn('Unknown webhook event', { event: webhook.event })
    }
  }
}

// ─── Singleton factory (env-based) ───────────────────────────────────────────

let _instance: WablasService | null = null

/**
 * Return a singleton WablasService initialized from environment variables.
 * Suitable for Next.js server components and API routes.
 *
 * Requires: `WABLAS_TOKEN` and `WABLAS_SECRET_KEY` in `.env.local`.
 *
 * @example
 * ```ts
 * import { getWablasService } from '@/lib/wablas.service'
 *
 * const wablas = getWablasService()
 * await wablas.sendMessage('6281234567890', 'Hello!')
 * ```
 */
export function getWablasService(opts?: WablasServiceOptions): WablasService {
  if (!_instance) {
    const token = process.env.WABLAS_TOKEN
    const secretKey = process.env.WABLAS_SECRET_KEY ?? process.env.WABLAS_TOKEN ?? ''
    const baseURL = process.env.WABLAS_API_URL

    if (!token) {
      throw new WablasError(
        'WABLAS_TOKEN environment variable is not set',
        'INIT_ERROR'
      )
    }

    _instance = new WablasService(token, secretKey, { baseURL, ...opts })
  }
  return _instance
}
