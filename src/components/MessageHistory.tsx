'use client'

import { useEffect, useState } from 'react'

interface MessageWithStatus {
  id: string
  phone: string
  message_text: string
  message_type: string
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
  direction: 'inbound' | 'outbound'
  error_message?: string | null
  created_at: string
  updated_at: string
  status_history: Array<{
    status: string
    status_timestamp: string
    error_message?: string | null
  }>
}

const STATUS_COLORS: Record<string, { bg: string; text: string; badge: string }> = {
  pending: { bg: 'bg-yellow-50', text: 'text-yellow-800', badge: 'bg-yellow-200 text-yellow-800' },
  sent: { bg: 'bg-blue-50', text: 'text-blue-800', badge: 'bg-blue-200 text-blue-800' },
  delivered: { bg: 'bg-green-50', text: 'text-green-800', badge: 'bg-green-200 text-green-800' },
  read: { bg: 'bg-purple-50', text: 'text-purple-800', badge: 'bg-purple-200 text-purple-800' },
  failed: { bg: 'bg-red-50', text: 'text-red-800', badge: 'bg-red-200 text-red-800' },
}

const STATUS_ICONS: Record<string, string> = {
  pending: '⏱️',
  sent: '✓',
  delivered: '✓✓',
  read: '✓✓ 👁️',
  failed: '✗',
}

export function MessageHistory() {
  const [messages, setMessages] = useState<MessageWithStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchMessages()
    // Refresh every 5 seconds for real-time updates
    const interval = setInterval(fetchMessages, 5000)
    return () => clearInterval(interval)
  }, [])

  async function fetchMessages() {
    try {
      const res = await fetch('/api/messages/history?limit=10')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setMessages(data.messages || [])
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages')
      setMessages([])
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return <div className="text-center py-8 text-gray-500">Loading message history...</div>
  }

  if (error) {
    return (
      <div className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800 border border-red-200">
        Error loading messages: {error}
      </div>
    )
  }

  if (messages.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        No messages sent yet. Send one to see the delivery status here.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {messages.map((msg) => {
        const colors = STATUS_COLORS[msg.status] || STATUS_COLORS.pending
        const latestStatus = msg.status_history[msg.status_history.length - 1]
        const timeAgo = getTimeAgo(msg.created_at)

        return (
          <div key={msg.id} className={`rounded-lg border border-gray-200 p-4 ${colors.bg}`}>
            <div className="flex items-start justify-between gap-3 mb-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono font-semibold text-gray-900">{msg.phone}</span>
                  <span className={`inline-block text-xs font-semibold px-2 py-1 rounded ${colors.badge}`}>
                    {STATUS_ICONS[msg.status]} {msg.status}
                  </span>
                </div>
                <p className="text-sm text-gray-700 break-words">{msg.message_text}</p>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs text-gray-600">
              <span>{timeAgo}</span>
              {latestStatus && (
                <span className="text-xs">
                  Updated: {new Date(latestStatus.status_timestamp).toLocaleTimeString()}
                </span>
              )}
            </div>

            {msg.error_message && (
              <div className="mt-2 rounded-md bg-red-100 px-2 py-1 text-xs text-red-700">
                Error: {msg.error_message}
              </div>
            )}

            {msg.status_history.length > 0 && (
              <details className="mt-3 cursor-pointer">
                <summary className="text-xs font-medium text-gray-600 hover:text-gray-900">
                  Status History ({msg.status_history.length})
                </summary>
                <div className="mt-2 space-y-1 pl-3 border-l-2 border-gray-300">
                  {msg.status_history.map((s, idx) => (
                    <div key={idx} className="text-xs text-gray-600">
                      <span className="font-mono">{s.status}</span>
                      {' at '}
                      {new Date(s.status_timestamp).toLocaleString()}
                      {s.error_message && <span className="text-red-600"> - {s.error_message}</span>}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )
      })}
    </div>
  )
}

function getTimeAgo(dateString: string): string {
  const now = new Date()
  const date = new Date(dateString)
  const diffMs = now.getTime() - date.getTime()
  const diffSecs = Math.floor(diffMs / 1000)
  const diffMins = Math.floor(diffSecs / 60)
  const diffHours = Math.floor(diffMins / 60)
  const diffDays = Math.floor(diffHours / 24)

  if (diffSecs < 60) return 'just now'
  if (diffMins < 60) return `${diffMins}m ago`
  if (diffHours < 24) return `${diffHours}h ago`
  return `${diffDays}d ago`
}
