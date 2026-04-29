# API Documentation

Complete reference for all 16 endpoints in the Wablas Integration Module.

---

## Base URL

```
Development:  http://localhost:3000
Production:   https://your-domain.com
```

## Authentication

Every endpoint (except the webhook receiver) requires a Supabase JWT token in the `Authorization` header.

```
Authorization: Bearer <supabase-access-token>
```

Obtain a token by authenticating with Supabase Auth on the client side:

```typescript
const { data: { session } } = await supabase.auth.getSession()
const token = session?.access_token
```

## Headers

| Header | Value | Required |
|---|---|---|
| `Content-Type` | `application/json` | For POST/PUT requests |
| `Authorization` | `Bearer <token>` | All endpoints except webhooks |

## Response Envelope

All responses follow this structure:

**Success**
```json
{ "success": true, "data": { ... }, "message": "Optional message" }
```

**Error**
```json
{ "success": false, "error": "Error description", "code": "ERROR_CODE" }
```

## Error Codes

| HTTP Status | Code | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST` | Invalid input — check the `error` field for details |
| 401 | `UNAUTHORIZED` | Missing or invalid JWT token |
| 403 | `FORBIDDEN` | Authenticated but not allowed to access this resource |
| 404 | `NOT_FOUND` | Resource does not exist or belongs to another user |
| 422 | `UNPROCESSABLE` | Semantically invalid request |
| 429 | `RATE_LIMIT` | Wablas API rate limit exceeded — retry after a delay |
| 500 | `INTERNAL_ERROR` | Unexpected server error |
| 502 | `WABLAS_API_ERROR` | Wablas API returned an error or was unreachable |

## Rate Limiting

The Wablas API enforces its own rate limits (varies by plan). This module implements automatic **exponential backoff** retry (up to 3 attempts: 1s, 2s, 4s delays) for transient failures. If you hit a 429, the error response includes a `retryAfter` hint.

---

## Endpoints

### 1. Send Text Message

Send a plain-text WhatsApp message to a single recipient.

```
POST /api/wablas/messages/send
```

**Request body**

| Field | Type | Required | Description |
|---|---|---|---|
| `phone` | string | ✅ | Recipient phone in Indonesian format (`6281234567890` or `081234567890`) |
| `message` | string | ✅ | Text body. Max 4096 characters. Spintax supported. |
| `ref_id` | string | ❌ | External reference for idempotency (order ID, CRM ticket, etc.) |
| `priority` | string | ❌ | `high` \| `normal` \| `low`. Default: `normal` |

**Example request**

```json
{
  "phone": "6281234567890",
  "message": "Halo! Pesanan Anda sudah kami proses.",
  "ref_id": "order-12345",
  "priority": "high"
}
```

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "messageId": "550e8400-e29b-41d4-a716-446655440000",
    "wablasMessageId": "wablas-abc123",
    "phone": "6281234567890",
    "status": "sent"
  },
  "message": "Message sent successfully"
}
```

**Error response (400)**

```json
{
  "success": false,
  "error": "phone must be a valid Indonesian number (e.g. 6281234567890)"
}
```

---

### 2. Send Media Message

Send an image, document, video, or audio file to a single recipient.

```
POST /api/wablas/messages/send-media
```

**Request body**

| Field | Type | Required | Description |
|---|---|---|---|
| `phone` | string | ✅ | Recipient phone number |
| `mediaType` | string | ✅ | `image` \| `document` \| `video` \| `audio` |
| `mediaUrl` | string | ✅ | Public HTTPS URL of the media file |
| `caption` | string | ❌ | Caption text (image/video). Max 1024 characters. |
| `filename` | string | ❌ | Filename for documents (e.g. `invoice.pdf`) |

**Example request — image with caption**

```json
{
  "phone": "6281234567890",
  "mediaType": "image",
  "mediaUrl": "https://example.com/promo.jpg",
  "caption": "Promo spesial hari ini! Diskon 50% untuk semua produk."
}
```

**Example request — document**

```json
{
  "phone": "6281234567890",
  "mediaType": "document",
  "mediaUrl": "https://example.com/invoice-12345.pdf",
  "filename": "Invoice-12345.pdf"
}
```

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "messageId": "550e8400-e29b-41d4-a716-446655440001",
    "wablasMessageId": "wablas-def456",
    "phone": "6281234567890",
    "status": "sent",
    "mediaType": "image"
  }
}
```

---

### 3. Bulk Send

Send the same message to multiple recipients simultaneously (up to 500).

```
POST /api/wablas/messages/bulk-send
```

The endpoint chunks recipients into groups of 100 and calls the Wablas V2 bulk API in parallel. It **always returns HTTP 200** — check the `failed` array for per-recipient errors.

**Request body**

| Field | Type | Required | Description |
|---|---|---|---|
| `phones` | string[] | ✅ | Array of phone numbers. Min 1, max 500. |
| `message` | string | ✅ | Message text. Max 4096 characters. |

**Example request**

```json
{
  "phones": ["6281234567890", "6289876543210", "6285555555555"],
  "message": "Pengumuman penting: sistem akan maintenance malam ini pukul 23:00 WIB."
}
```

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "total": 3,
    "sent": 2,
    "failed": 1,
    "messages": [
      { "phone": "6281234567890", "messageId": "uuid-1", "status": "sent" },
      { "phone": "6289876543210", "messageId": "uuid-2", "status": "sent" },
      { "phone": "6285555555555", "messageId": "uuid-3", "status": "failed", "error": "Invalid number" }
    ]
  }
}
```

---

### 4. Get Message

Retrieve full details of a single message record owned by the authenticated user.

```
GET /api/wablas/messages/:id
```

**Path parameters**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | The `wablas_messages.id` value |

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "user_id": "auth-user-uuid",
    "phone": "6281234567890",
    "direction": "outbound",
    "message_text": "Halo! Pesanan Anda sudah kami proses.",
    "message_type": "text",
    "status": "delivered",
    "wablas_message_id": "wablas-abc123",
    "ref_id": "order-12345",
    "created_at": "2025-04-29T08:00:00.000Z",
    "updated_at": "2025-04-29T08:00:32.000Z"
  }
}
```

**Error response (404)**

```json
{
  "success": false,
  "error": "Message not found",
  "code": "NOT_FOUND"
}
```

---

### 5. Delete Message

Soft-delete a message record. The row remains in the database but is excluded from all list queries.

```
DELETE /api/wablas/messages/:id
```

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "deletedAt": "2025-04-29T09:15:00.000Z"
  },
  "message": "Message deleted"
}
```

---

### 6. Webhook Receiver

Receive and process webhook events from Wablas. This endpoint is called by Wablas, not by your frontend.

```
POST /api/wablas/webhooks?uid=<supabase-user-id>
```

**Query parameters**

| Param | Type | Required | Description |
|---|---|---|---|
| `uid` | string | ✅ | Supabase user ID — used to load the correct `wablas_config` for signature verification |

**Request headers from Wablas**

| Header | Description |
|---|---|
| `X-Reply-Signature` | HMAC-SHA256 hex digest of the raw request body, signed with `webhook_secret` |
| `Content-Type` | `application/json` |

**Always returns HTTP 200** — returning any other status causes Wablas to retry the event.

```json
{ "success": true }
```

> See [WEBHOOK_GUIDE.md](WEBHOOK_GUIDE.md) for event payload examples and signature verification details.

---

### 7. Create Schedule

Schedule a WhatsApp message for future delivery.

```
POST /api/wablas/schedules
```

**Request body**

| Field | Type | Required | Description |
|---|---|---|---|
| `phone` | string | ✅ | Recipient phone number |
| `message` | string | ✅ | Message text. Max 4096 characters. |
| `date` | string | ✅ | Delivery date in `YYYY-MM-DD` format (in the given timezone) |
| `time` | string | ✅ | Delivery time in `HH:mm` or `HH:mm:ss` format |
| `timezone` | string | ✅ | IANA timezone identifier (e.g. `Asia/Jakarta`) |
| `message_type` | string | ❌ | `text` \| `image` \| `document` \| `video` \| `audio` \| `location`. Default: `text` |
| `media_url` | string | ❌ | HTTPS URL of media file (for non-text types) |
| `caption` | string | ❌ | Caption for media messages. Max 1024 characters. |

**Example request**

```json
{
  "phone": "6281234567890",
  "message": "Selamat pagi! Jangan lupa meeting jam 09:00 WIB hari ini.",
  "date": "2025-05-01",
  "time": "07:00:00",
  "timezone": "Asia/Jakarta"
}
```

**Success response (201)**

```json
{
  "success": true,
  "data": {
    "scheduleId": "660e8400-e29b-41d4-a716-446655440000",
    "scheduledAt": "2025-05-01T00:00:00.000Z",
    "phone": "6281234567890",
    "status": "new"
  },
  "message": "Schedule created successfully"
}
```

---

### 8. List Schedules

Retrieve a paginated list of scheduled messages.

```
GET /api/wablas/schedules
```

**Query parameters**

| Param | Type | Default | Description |
|---|---|---|---|
| `status` | string | — | Filter: `new` \| `sent` \| `canceled` \| `failed` |
| `phone` | string | — | Filter by recipient phone |
| `page` | number | `1` | Page number |
| `limit` | number | `20` | Page size (max 100) |

**Example request**

```
GET /api/wablas/schedules?status=new&page=1&limit=10
```

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "schedules": [ { "id": "...", "phone": "628...", "status": "new", ... } ],
    "pagination": {
      "total": 47,
      "page": 1,
      "limit": 10,
      "pages": 5
    }
  }
}
```

---

### 9. Get Schedule

```
GET /api/wablas/schedules/:id
```

Returns the full `wablas_schedules` row for the given ID if it belongs to the authenticated user.

**Success response (200):** Full schedule row object.

---

### 10. Update Schedule

Update a pending scheduled message. Only schedules with `status = 'new'` may be modified.

```
PUT /api/wablas/schedules/:id
```

**Request body** (all fields optional, at least one required)

| Field | Type | Description |
|---|---|---|
| `message` | string | New message text |
| `date` | string | New date `YYYY-MM-DD` |
| `time` | string | New time `HH:mm` or `HH:mm:ss` |
| `timezone` | string | New IANA timezone |

**Example request**

```json
{
  "time": "08:30:00",
  "message": "Selamat pagi! Reminder: meeting jam 09:00 WIB."
}
```

**Success response (200):** Updated schedule row object.

**Error (400) — schedule not updatable**

```json
{
  "success": false,
  "error": "Only 'new' schedules can be updated (current status: sent)"
}
```

---

### 11. Cancel Schedule

Cancel a pending scheduled message. Already-sent schedules cannot be canceled.

```
DELETE /api/wablas/schedules/:id
```

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "scheduleId": "660e8400-e29b-41d4-a716-446655440000",
    "status": "canceled"
  },
  "message": "Schedule canceled successfully"
}
```

---

### 12. Message History Report

Paginated message history with rich filtering.

```
GET /api/wablas/reports/messages
```

**Query parameters**

| Param | Type | Description |
|---|---|---|
| `phone` | string | Filter by phone number |
| `date` | string | Filter by calendar day `YYYY-MM-DD` (UTC) |
| `status` | string | `pending` \| `sent` \| `delivered` \| `read` \| `failed` |
| `type` | string | `text` \| `image` \| `document` \| `video` \| `audio` \| `location` \| `list` |
| `direction` | string | `inbound` \| `outbound` |
| `page` | number | Default: `1` |
| `limit` | number | Default: `20`, max `100` |

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "data": [ { "id": "...", "phone": "628...", "status": "delivered", ... } ],
    "total": 1250,
    "page": 1,
    "totalPages": 63
  }
}
```

---

### 13. Realtime Report

Today's messages from the local database, combined with live aggregate stats from the Wablas API.

```
GET /api/wablas/reports/realtime
```

**Query parameters**

| Param | Type | Description |
|---|---|---|
| `page` | number | Page number for today's messages |
| `limit` | number | Page size (max 100) |
| `messageIds` | string | Comma-separated local message UUIDs to filter |

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "data": [ { "id": "...", "created_at": "2025-04-29T...", ... } ],
    "total": 42,
    "page": 1,
    "todayOnly": true,
    "wablasStats": {
      "totalMessages": 42,
      "totalSent": 38,
      "totalDelivered": 35,
      "totalRead": 28,
      "totalFailed": 4,
      "totalInbound": 12,
      "updatedAt": "2025-04-29T10:30:00Z"
    }
  }
}
```

> `wablasStats` is `null` if the Wablas API is unreachable — the local DB data is still returned.

---

### 14. Schedule Report

```
GET /api/wablas/reports/schedules
```

**Query parameters:** `status`, `date` (`YYYY-MM-DD`), `phone`, `page`, `limit`

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "data": [ { "id": "...", "scheduled_at": "2025-05-01T00:00:00Z", "status": "new", ... } ],
    "total": 18,
    "page": 1,
    "totalPages": 1,
    "metadata": { "filters": { "status": "new", "date": null, "phone": null } }
  }
}
```

---

### 15. Contact Statistics

```
GET /api/wablas/reports/contacts
```

No query parameters. Returns aggregate counts for all contact statuses.

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "totalContacts": 1543,
    "activeContacts": 892,
    "newContacts": 215,
    "inactiveContacts": 401,
    "blacklistedContacts": 35
  }
}
```

---

### 16. Dashboard

Summary metrics for the authenticated user's WhatsApp activity. All counts are fetched in a single parallel query fan-out for minimal latency.

```
GET /api/wablas/reports/dashboard
```

No query parameters.

**Success response (200)**

```json
{
  "success": true,
  "data": {
    "totalMessages": 45820,
    "todaysMessages": 312,
    "pendingMessages": 8,
    "sentMessages": 289,
    "failedMessages": 15,
    "scheduledCount": 24,
    "activeContacts": 892,
    "agents": 0
  }
}
```

> `agents` is always `0` — a list-agents endpoint is not available in the current Wablas API version.
