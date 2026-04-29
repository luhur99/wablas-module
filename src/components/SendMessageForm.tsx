'use client'

import { useState, FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { isValidIndonesianPhone, formatPhone } from '@/lib/utils'
import type { ApiResponse } from '@/types'

export function SendMessageForm() {
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<{ success: boolean; text: string } | null>(null)
  const [errors, setErrors] = useState<{ phone?: string; message?: string }>({})

  function validate(): boolean {
    const next: typeof errors = {}
    if (!phone) next.phone = 'Phone number is required'
    else if (!isValidIndonesianPhone(formatPhone(phone))) next.phone = 'Invalid Indonesian phone number'
    if (!message.trim()) next.message = 'Message is required'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!validate()) return

    setLoading(true)
    setResult(null)

    try {
      const res = await fetch('/api/send-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: formatPhone(phone), message: message.trim() }),
      })
      const data: ApiResponse = await res.json()
      setResult({ success: data.success, text: data.message ?? data.error ?? '' })
      if (data.success) {
        setPhone('')
        setMessage('')
      }
    } catch {
      setResult({ success: false, text: 'Network error. Please try again.' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Input
        label="Phone Number"
        placeholder="08xxxxxxxxxx or 628xxxxxxxxxx"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        error={errors.phone}
        hint="Indonesian number format"
      />

      <div className="flex flex-col gap-1">
        <label htmlFor="message" className="text-sm font-medium text-gray-700">
          Message
        </label>
        <textarea
          id="message"
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Type your WhatsApp message..."
          className={[
            'block w-full rounded-md border px-3 py-2 text-sm shadow-sm resize-none',
            'focus:outline-none focus:ring-2 focus:ring-offset-0',
            errors.message
              ? 'border-red-400 focus:border-red-400 focus:ring-red-400'
              : 'border-gray-300 focus:border-wablas-teal focus:ring-wablas-teal',
          ].join(' ')}
        />
        {errors.message && <p className="text-xs text-red-600">{errors.message}</p>}
      </div>

      {result && (
        <div
          className={[
            'rounded-md px-4 py-3 text-sm',
            result.success
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-red-50 text-red-800 border border-red-200',
          ].join(' ')}
        >
          {result.text}
        </div>
      )}

      <Button type="submit" loading={loading} className="self-end">
        Send Message
      </Button>
    </form>
  )
}
