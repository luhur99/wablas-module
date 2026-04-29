// ─── Common Options ───────────────────────────────────────────────────────────

/** Options shared across most send operations */
export interface WablasSendOptions {
  /** Use a random device when multiple devices are connected */
  isRandomDevice?: boolean
  /** Use Spintax syntax in the message body e.g. {Hello|Hi} {there|buddy} */
  isSpintax?: boolean
  /** Mark as high-priority — delivered before normal queue */
  priority?: boolean
  /** Hide message from Wablas dashboard */
  secret?: boolean
  /** Number of automatic retry attempts on failure (1–3) */
  retryCount?: number
}

// ─── Messaging Payloads ───────────────────────────────────────────────────────

export interface WablasTextPayload extends WablasSendOptions {
  phone: string
  message: string
  isGroup?: boolean
}

export interface WablasImagePayload extends WablasSendOptions {
  phone: string
  image: string
  caption?: string
  isGroup?: boolean
}

export interface WablasDocumentPayload extends WablasSendOptions {
  phone: string
  document: string
  caption?: string
  fileName?: string
  isGroup?: boolean
}

export interface WablasVideoPayload extends WablasSendOptions {
  phone: string
  video: string
  caption?: string
  isGroup?: boolean
}

export interface WablasAudioPayload extends WablasSendOptions {
  phone: string
  audio: string
  isGroup?: boolean
}

export interface WablasLocationPayload {
  phone: string
  latitude: string
  longitude: string
  address?: string
  isGroup?: boolean
}

export interface WablasListSection {
  title: string
  rows: Array<{
    id: string
    title: string
    description?: string
  }>
}

export interface WablasListMessagePayload extends WablasSendOptions {
  phone: string
  message: string
  footer?: string
  buttonText?: string
  sections: WablasListSection[]
  isGroup?: boolean
}

// ─── Bulk (API V2) Payloads ───────────────────────────────────────────────────

export interface WablasBulkItem {
  phone: string
  message?: string
  image?: string
  document?: string
  video?: string
  audio?: string
  caption?: string
  fileName?: string
  isGroup?: boolean
  isRandomDevice?: boolean
  isSpintax?: boolean
  priority?: boolean
  secret?: boolean
  retryCount?: number
}

export interface WablasBulkPayload {
  data: WablasBulkItem[]
}

// ─── Schedule ─────────────────────────────────────────────────────────────────

export type WablasTimezone =
  | 'Asia/Jakarta'
  | 'Asia/Makassar'
  | 'Asia/Jayapura'
  | 'Asia/Singapore'
  | 'UTC'
  | string

export interface WablasSchedulePayload extends WablasSendOptions {
  phone: string
  message: string
  scheduledDate: string
  scheduledTime: string
  timezone?: WablasTimezone
  isGroup?: boolean
}

export interface WablasScheduleUpdatePayload {
  message?: string
  scheduledDate?: string
  scheduledTime?: string
  timezone?: WablasTimezone
}

export interface WablasScheduleFilters {
  status?: 'pending' | 'sent' | 'failed' | 'cancelled'
  phone?: string
  startDate?: string
  endDate?: string
  page?: number
  limit?: number
}

export interface WablasScheduleRecord {
  id: string
  phone: string
  message: string
  scheduledDate: string
  scheduledTime: string
  timezone: string
  status: 'pending' | 'sent' | 'failed' | 'cancelled'
  createdAt: string
  updatedAt: string
}

// ─── Agent / Helpdesk ─────────────────────────────────────────────────────────

export interface WablasAgentData {
  name: string
  email: string
  phone?: string
  role?: 'agent' | 'supervisor' | 'admin'
}

export interface WablasAgent extends WablasAgentData {
  id: string
  createdAt: string
}

// ─── Contacts ─────────────────────────────────────────────────────────────────

export interface WablasPhoneCheckResult {
  phone: string
  isRegistered: boolean
  isActive: boolean
  name?: string
}

export interface WablasContactGroup {
  id: string
  name: string
  phones: string[]
  createdAt: string
}

// ─── Device ───────────────────────────────────────────────────────────────────

export interface WablasDevice {
  id: string
  name: string
  phone: string
  status: 'connected' | 'disconnected' | 'pending'
  battery?: number
  plugged?: boolean
  lastActive?: string
  webhookUrl?: string
  quota?: number
  quotaUsed?: number
}

export interface WablasServer {
  id: string
  name: string
  host: string
  region: string
  status: 'online' | 'offline' | 'maintenance'
}

// ─── Reporting ────────────────────────────────────────────────────────────────

export interface WablasReportFilters {
  startDate?: string
  endDate?: string
  phone?: string
  status?: 'sent' | 'delivered' | 'read' | 'failed'
  page?: number
  limit?: number
}

export interface WablasMessageRecord {
  id: string
  phone: string
  message: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  direction: 'outbound' | 'inbound'
  messageType: WablasMessageType
  createdAt: string
  updatedAt: string
}

export interface WablasRealtimeReport {
  totalMessages: number
  totalSent: number
  totalDelivered: number
  totalRead: number
  totalFailed: number
  totalInbound: number
  updatedAt: string
}

// ─── Webhook ──────────────────────────────────────────────────────────────────

export type WablasMessageType =
  | 'text'
  | 'image'
  | 'document'
  | 'audio'
  | 'video'
  | 'location'
  | 'contact'
  | 'sticker'
  | 'list_reply'
  | 'button_reply'

export type WablasWebhookEvent =
  | 'message'
  | 'message_status'
  | 'device_status'
  | 'agent_assigned'
  | 'ticket_closed'

export interface WablasWebhookPayload {
  id: string
  phone: string
  message: string
  messageType: WablasMessageType
  owner: string
  moment: string
  status: 'received' | 'read' | 'delivered' | 'failed'
  isGroup: boolean
  isFromMe: boolean
  sender?: {
    name: string
    phone: string
    pushname?: string
  }
  location?: {
    latitude: string
    longitude: string
    address?: string
  }
  file?: {
    url: string
    mimeType: string
    fileName?: string
    size?: number
  }
}

export interface WablasParsedWebhook {
  event: WablasWebhookEvent
  messageId: string
  phone: string
  message: string
  type: WablasMessageType
  direction: 'inbound' | 'outbound'
  isGroup: boolean
  timestamp: Date
  sender?: {
    name: string
    phone: string
    pushname?: string
  }
  media?: {
    url: string
    mimeType: string
    fileName?: string
  }
  location?: {
    latitude: string
    longitude: string
    address?: string
  }
  raw: WablasWebhookPayload
}

// ─── API Responses ────────────────────────────────────────────────────────────

export interface WablasBaseResponse {
  status: boolean
  message: string
}

export interface WablasDataResponse<T> extends WablasBaseResponse {
  data: T
}

export interface WablasPaginatedResponse<T> extends WablasBaseResponse {
  data: T[]
  total: number
  page: number
  limit: number
}

export interface WablasSentMessageData {
  id: string
  status: string
  phone: string
  message: string
  createdAt: string
}

export type WablasSendResponse = WablasDataResponse<WablasSentMessageData>
export type WablasBulkResponse = WablasDataResponse<WablasSentMessageData[]>

// Legacy compat — keep for existing imports
export interface WablasMessage extends WablasTextPayload {}
export interface WablasMessageResponse extends WablasSendResponse {}
export interface WablasBroadcastPayload {
  data: WablasTextPayload[]
}
export interface WablasApiError {
  status: false
  message: string
  code?: number
}
