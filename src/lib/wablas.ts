import axios, { AxiosInstance, AxiosError } from 'axios'
import type {
  WablasMessage,
  WablasMessageResponse,
  WablasDevice,
  WablasBroadcastPayload,
  WablasApiError,
} from '@/types/wablas'

class WablasClient {
  private readonly http: AxiosInstance

  constructor() {
    const baseURL = process.env.WABLAS_API_URL
    const token = process.env.WABLAS_TOKEN
    const secret = process.env.WABLAS_SECRET_KEY || token

    if (!baseURL || !token || !secret) {
      throw new Error('WABLAS_API_URL, WABLAS_TOKEN, and WABLAS_SECRET_KEY (or token fallback) must be set in environment variables')
    }

    this.http = axios.create({
      baseURL,
      headers: {
        Authorization: `${token}.${secret}`,
        'Content-Type': 'application/json',
      },
      timeout: 30_000,
    })
  }

  async sendMessage(payload: WablasMessage): Promise<WablasMessageResponse> {
    try {
      const { data } = await this.http.post<WablasMessageResponse>(
        '/send-message',
        payload
      )
      return data
    } catch (error) {
      throw this.handleError(error)
    }
  }

  async sendBroadcast(messages: WablasMessage[]): Promise<WablasMessageResponse> {
    try {
      const payload: WablasBroadcastPayload = { data: messages }
      const { data } = await this.http.post<WablasMessageResponse>(
        '/broadcast-message',
        payload
      )
      return data
    } catch (error) {
      throw this.handleError(error)
    }
  }

  async getDeviceInfo(): Promise<WablasDevice> {
    try {
      const { data } = await this.http.get<{ status: boolean; data: WablasDevice }>(
        '/device/info'
      )
      return data.data
    } catch (error) {
      throw this.handleError(error)
    }
  }

  async checkPhoneNumber(phone: string): Promise<boolean> {
    try {
      const { data } = await this.http.get<{ status: boolean; data: { valid: boolean } }>(
        `/check-phone?phone=${phone}`
      )
      return data.data?.valid ?? false
    } catch (error) {
      throw this.handleError(error)
    }
  }

  private handleError(error: unknown): Error {
    if (error instanceof AxiosError) {
      const apiError = error.response?.data as WablasApiError | undefined
      return new Error(apiError?.message ?? error.message)
    }
    return error instanceof Error ? error : new Error('Unknown Wablas API error')
  }
}

let wablasClient: WablasClient | null = null

export function getWablasClient(): WablasClient {
  if (!wablasClient) {
    wablasClient = new WablasClient()
  }
  return wablasClient
}
