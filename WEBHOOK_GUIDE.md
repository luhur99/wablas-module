# Webhook Guide

This guide explains how Wablas webhooks work, how this module processes them, and how to set up and test webhooks locally.

---

## How Webhooks Work

When a WhatsApp event occurs — a contact sends you a message, your message is delivered, or your device disconnects — Wablas makes an HTTP POST request to your server with a JSON payload describing the event.

```
[WhatsApp Event]
      │
      ▼
[Wablas Platform]
      │  POST https://your-domain.com/api/wablas/webhooks?uid=<userId>
      │  Header: X-Reply-Signature: <hmac-sha256-hex>
      ▼
[Your Server]  ──► Verify signature
      │         ──► Detect event type
      │         ──► Persist to wablas_webhooks
      │         ──► Process event
      └──────────► Return HTTP 200
```

**Critical rules:**
- Your endpoint must always return **HTTP 200**. Any other status causes Wablas to retry the delivery (up to several times), which can flood your database with duplicate events.
- You must respond within **5 seconds** — this module processes all events synchronously within that window.
- This module handles duplicates safely — inbound messages are checked by `wablas_message_id` before inserting.

---

## The Three Event Types

### `message.incoming`

Fired when a WhatsApp contact sends your device a message.

**Payload example**

```json
{
  "event": "message.incoming",
  "data": {
    "id": "wablas-msg-abc123",
    "phone": "6281234567890",
    "name": "Budi Santoso",
    "message": "Halo, saya ingin tanya stok produk.",
    "messageType": "text",
    "from": "6281234567890",
    "owner": "628999000111"
  }
}
```

**What happens when received:**
1. The contact is found-or-created in `wablas_contacts` (status promoted from `new` → `active` on first message)
2. The message is inserted into `wablas_messages` with `direction = 'inbound'`
3. The contact's `last_message_at` is updated to now

**Media message example**

```json
{
  "event": "message.incoming",
  "data": {
    "id": "wablas-msg-def456",
    "phone": "6281234567890",
    "name": "Budi Santoso",
    "message": "",
    "messageType": "image",
    "file": "https://cdn.wablas.com/media/abc123.jpg"
  }
}
```

**Field descriptions**

| Field | Type | Description |
|---|---|---|
| `id` | string | Wablas-assigned message ID — stored as `wablas_message_id` |
| `phone` / `from` | string | Sender's WhatsApp number |
| `name` | string | Contact display name from WhatsApp |
| `message` | string | Text body (empty for media-only messages) |
| `messageType` | string | `text` \| `image` \| `document` \| `video` \| `audio` \| `location` |
| `file` | string | Media URL (when `messageType` ≠ `text`) |
| `owner` | string | Your device's WhatsApp number |

---

### `message.status`

Fired when the delivery status of an outbound message changes.

**Payload example**

```json
{
  "event": "message.status",
  "data": {
    "id": "wablas-msg-abc123",
    "status": "delivered",
    "timestamp": "2025-04-29T08:05:30.000Z",
    "phone": "6281234567890"
  }
}
```

**Lifecycle flow**

```
[sent] → [delivered] → [read]
   ↘ [failed]
```

**What happens when received:**
1. The local `wablas_messages` row is found by `wablas_message_id`
2. `status` is updated on the message row
3. A new row is appended to `wablas_message_status` (the immutable audit log)
4. The contact's `last_message_at` is updated

**Field descriptions**

| Field | Type | Description |
|---|---|---|
| `id` | string | The `wablas_message_id` of the outbound message |
| `status` | string | New status: `sent` \| `delivered` \| `read` \| `failed` |
| `timestamp` | string | ISO 8601 timestamp when the status change occurred |
| `phone` | string | Recipient's phone number |

---

### `device.status`

Fired when your WhatsApp device (session) connects or disconnects.

**Payload example — disconnected**

```json
{
  "event": "device.status",
  "data": {
    "deviceId": "device-xyz789",
    "status": "disconnected",
    "phone": "628999000111",
    "battery": 23,
    "plugged": false
  }
}
```

**Payload example — connected**

```json
{
  "event": "device.status",
  "data": {
    "deviceId": "device-xyz789",
    "status": "connected",
    "phone": "628999000111",
    "battery": 85,
    "plugged": true
  }
}
```

**What happens when received:**
- `disconnected` → a `WARN` log is emitted with `action: "Check Wablas dashboard and reconnect WhatsApp session"`. All subsequent outbound messages will fail until reconnection.
- `connected` → an `INFO` log is emitted.
- No database write occurs — device status is ephemeral.

**Field descriptions**

| Field | Type | Description |
|---|---|---|
| `deviceId` | string | Wablas internal device identifier |
| `status` | string | `connected` \| `disconnected` |
| `phone` | string | Your device's WhatsApp number |
| `battery` | number | Battery percentage (0–100) |
| `plugged` | boolean | Whether the device is charging |

---

## Signature Verification

Wablas signs every webhook with **HMAC-SHA256** to prove the payload came from their servers and wasn't tampered with.

### How it works

1. Wablas computes: `HMAC-SHA256(rawBody, webhookSecret)` and sends the hex digest in the `X-Reply-Signature` header.
2. Your server fetches `webhook_secret` from `wablas_config` for the given `uid`.
3. Your server computes the same HMAC and compares using **constant-time comparison** (prevents timing attacks).

### Implementation (`src/app/api/wablas/webhooks/route.ts`)

```typescript
import crypto from 'crypto'

function verifySignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false

  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex')

  // Pad to same length before comparing to avoid length-leak
  const a = Buffer.from(signature.padEnd(expected.length, '\0'))
  const b = Buffer.from(expected)

  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}
```

### What happens when signature is invalid?

The module logs a warning and **returns HTTP 200 anyway** (to prevent Wablas from retrying a permanently-invalid payload). The event is discarded without being written to the database.

```json
{
  "level": "warn",
  "msg": "webhook signature INVALID — payload discarded",
  "receivedSig": "abcd1234…",
  "hint": "Ensure webhook_secret in wablas_config matches the secret set in the Wablas dashboard"
}
```

### Rotating the webhook secret

```sql
UPDATE wablas_config
SET webhook_secret = encode(gen_random_bytes(32), 'hex')
WHERE user_id = '<your-user-id>';
```

Then update the secret in the Wablas dashboard to match.

---

## Setup Instructions

### Step 1 — Get your Supabase user ID

```typescript
const { data: { user } } = await supabase.auth.getUser()
console.log(user.id)  // e.g. "550e8400-e29b-41d4-a716-446655440000"
```

### Step 2 — Construct your webhook URL

```
https://your-domain.com/api/wablas/webhooks?uid=550e8400-e29b-41d4-a716-446655440000
```

### Step 3 — Get your webhook secret

Fetch it from the `wablas_config` table (created when you first configure the module):

```sql
SELECT webhook_secret FROM wablas_config WHERE user_id = '<your-user-id>' AND is_active = TRUE;
```

### Step 4 — Configure in the Wablas dashboard

1. Log in at **app.wablas.com**
2. Navigate to **Settings → Webhook**
3. Set **Webhook URL** to your URL from Step 2
4. Set **Secret Key** to the `webhook_secret` value from Step 3
5. Click **Save** — Wablas will send a test event immediately

---

## Testing Locally

You cannot receive webhooks at `localhost` directly since Wablas needs a public URL. Use one of these tools:

### Option A — ngrok (recommended)

```bash
# Install ngrok: https://ngrok.com/download
ngrok http 3000
```

ngrok outputs something like:

```
Forwarding  https://abc123.ngrok.io -> http://localhost:3000
```

Use `https://abc123.ngrok.io/api/wablas/webhooks?uid=<your-uid>` as your webhook URL.

The ngrok web interface at `http://localhost:4040` shows every request and lets you replay events — invaluable for debugging.

### Option B — webhook.site

1. Go to **https://webhook.site**
2. Copy your unique URL
3. Set it as the webhook URL in Wablas temporarily
4. Send a WhatsApp message from any phone to your device
5. Inspect the raw payload on webhook.site
6. Then switch back to your ngrok URL once you know the payload shape

### Option C — Manual curl test

You can simulate a webhook by constructing the correct signature yourself:

```bash
# Set your values
SECRET="your-webhook-secret-here"
BODY='{"event":"message.incoming","data":{"id":"test-123","phone":"6281234567890","message":"Hello test","messageType":"text"}}'

# Compute HMAC-SHA256
SIG=$(echo -n "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | awk '{print $2}')

# Send the request
curl -X POST "http://localhost:3000/api/wablas/webhooks?uid=your-user-id" \
  -H "Content-Type: application/json" \
  -H "X-Reply-Signature: $SIG" \
  -d "$BODY"
```

Expected response: `{"success":true}`

---

## Common Issues and Solutions

### Signature always failing

**Symptoms:** Logs show `sigValid: false` for every request.

**Causes and fixes:**

1. **Secret mismatch** — The `webhook_secret` in `wablas_config` doesn't match what's in the Wablas dashboard. Run the SQL above to copy the value from the DB, then paste it into the Wablas dashboard.

2. **Encoding difference** — Make sure the secret in the Wablas dashboard is pasted as plain text, not hex-escaped or URL-encoded.

3. **Body was parsed before signature check** — This module reads the raw body with `request.text()` before calling `JSON.parse()`. If you have middleware that parses the body first (e.g., `bodyParser`), it can change the raw bytes. Disable it for the webhook route.

---

### Duplicate incoming messages in the database

**Symptoms:** The same `wablas_message_id` appears multiple times in `wablas_messages`.

**Cause:** Wablas retried the delivery because your server returned a non-200 status or timed out on a previous delivery.

**Fix:** The module already checks for duplicates using `findMessageByWablasId()` before inserting. If you're still seeing duplicates, check that:
- Your handler is returning 200 within 5 seconds.
- No unhandled exception is causing a 500 response.

---

### `device.status: disconnected` events appearing

**Symptoms:** Warning logs from the webhook handler about device disconnection.

**Fix:** Your WhatsApp device lost its session. Go to the Wablas dashboard, navigate to **Device**, and re-scan the QR code to reconnect. All outbound messages will fail until reconnected.

---

### No webhooks arriving at all

**Check list:**
1. Is your webhook URL publicly accessible? Test with `curl https://your-domain.com/api/wablas/webhooks?uid=test` — you should get a 200.
2. Is the `uid` param present? Without it, the handler returns 200 immediately without processing.
3. Is the `wablas_config` row `is_active = TRUE` for your user?
4. Is your Wablas device connected and active? Disconnected devices don't send webhooks.
5. Check the Wablas dashboard **Webhook Logs** section for delivery attempts and error codes.

---

### Webhook events arriving but not being processed

**Symptoms:** `wablas_webhooks.status` stays `received` (never becomes `processed`).

**Cause:** An exception occurred during processing after the raw event was saved.

**Fix:**
1. Check `wablas_webhooks.error_message` for the failure reason.
2. Check application logs for the full stack trace — the handler logs every error before marking the event as `failed`.
3. Common causes: database constraint violations (e.g., inserting a duplicate `wablas_message_id` without the idempotency check), or the contact lookup failing due to a malformed phone number.
