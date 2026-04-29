# Wablas Integration Module

A production-ready **Next.js 15** module for integrating [Wablas](https://wablas.com) WhatsApp Business API into your application. Built as a standalone module designed for future embedding into **BKTSalesFunnel**.

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Quick Start](#quick-start)
- [Installation](#installation)
- [Configuration](#configuration)
- [API Reference](#api-reference)
- [Webhook Setup](#webhook-setup)
- [Database](#database)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)

---

## Overview

This module wraps the Wablas WhatsApp Business API and exposes a clean set of Next.js App Router API routes backed by a Supabase PostgreSQL database. It handles:

- Sending messages (text, images, documents, video, audio, location, lists)
- Bulk broadcasting to multiple recipients
- Scheduled message delivery with timezone support
- Real-time and historical reporting
- Inbound webhook processing with HMAC signature verification
- Contact management and conversation tracking
- Full delivery status audit log

Every endpoint is type-safe (TypeScript strict mode), auth-gated via Supabase, and returns a consistent JSON response envelope.

---

## Features

### Messaging
- ✅ Send plain-text WhatsApp messages
- ✅ Send media messages (image, document, video, audio, location)
- ✅ Bulk-send to up to 500 recipients with chunked API calls
- ✅ Retrieve and soft-delete message records

### Scheduling
- ✅ Schedule messages for future delivery with full timezone support
- ✅ Update or cancel pending schedules
- ✅ Paginated schedule list with status/date filters

### Webhooks
- ✅ Receive and verify Wablas webhook events (HMAC-SHA256)
- ✅ Handle `message.incoming`, `message.status`, `device.status` events
- ✅ Idempotent processing — duplicate events are safely ignored
- ✅ Full raw event audit log in `wablas_webhooks` table

### Reporting
- ✅ Paginated message history with rich filtering
- ✅ Real-time today's-activity report (DB + live Wablas API stats)
- ✅ Schedule report with date and status filters
- ✅ Contact statistics (total / active / new / inactive / blacklisted)
- ✅ Dashboard summary (messages, schedules, contacts — parallel queries)

### Infrastructure
- ✅ 8 database tables with Row Level Security (RLS)
- ✅ 17+ optimised indexes for common query patterns
- ✅ Structured JSON logging (colourised in dev, JSON lines in prod)
- ✅ Centralised environment validation (fails at startup, not at request time)
- ✅ Custom error hierarchy with HTTP status codes
- ✅ Singleton Wablas service with retry / exponential backoff

---

## Quick Start

```bash
# 1. Clone and install
git clone <repo-url> wablas-module
cd wablas-module
npm install

# 2. Configure environment
cp .env.local.example .env.local
# Edit .env.local — fill in your Wablas token and Supabase keys

# 3. Run the database migration
# In the Supabase dashboard → SQL Editor, paste and run:
# supabase/migrations/20250429_001_wablas_integration.sql

# 4. Start the dev server
npm run dev
```

**First API call** — send your first WhatsApp message:

```bash
curl -X POST http://localhost:3000/api/wablas/messages/send \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your-supabase-jwt>" \
  -d '{
    "phone": "6281234567890",
    "message": "Hello from the Wablas Module! 👋"
  }'
```

Expected response:

```json
{
  "success": true,
  "data": {
    "messageId": "uuid-here",
    "wablasMessageId": "wablas-msg-id",
    "phone": "6281234567890",
    "status": "sent"
  }
}
```

---

## Installation

### Prerequisites

| Requirement | Version |
|---|---|
| Node.js | 18+ |
| npm | 9+ |
| Supabase project | Any plan |
| Wablas account | Any plan with API access |

### Step 1 — Install dependencies

```bash
npm install
```

### Step 2 — Environment setup

```bash
cp .env.local.example .env.local
```

Open `.env.local` and fill in the values (see [Configuration](#configuration) below).

### Step 3 — Database migration

Open your Supabase project's **SQL Editor** and run the migration file:

```
supabase/migrations/20250429_001_wablas_integration.sql
```

This creates 8 tables, 17 indexes, and all RLS policies.

Alternatively, if you have the Supabase CLI installed:

```bash
supabase db push
```

### Step 4 — Run development server

```bash
npm run dev
```

The API is available at `http://localhost:3000/api/wablas/`.

---

## Configuration

All configuration is loaded from environment variables via `src/lib/config.ts`, which **validates all required variables at startup** and throws a descriptive error listing every missing variable.

Copy `.env.local.example` → `.env.local` and fill in each value:

### Wablas API

| Variable | Required | Description |
|---|---|---|
| `WABLAS_TOKEN` | ✅ | Your Wablas API token. Found at **app.wablas.com → Settings → API Token** |
| `WABLAS_SECRET_KEY` | ✅ | HMAC-SHA256 secret for webhook signature verification. Found at **Settings → Secret Key** |
| `WABLAS_WEBHOOK_URL` | ✅ | Public HTTPS URL where Wablas sends webhook events. Must include `?uid=<user-id>` |
| `WABLAS_API_URL` | ❌ | Wablas API base URL. Default: `https://console.wablas.com/api` |

### Supabase

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Project URL. Found at **supabase.com → Project Settings → API** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Public anon key — safe for client-side use. Enforces RLS. |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Service-role key — **never expose client-side**. Bypasses RLS for server operations. |

### Application

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | ✅ | Canonical public URL (e.g. `https://your-domain.com` or `http://localhost:3000`) |
| `NODE_ENV` | ❌ | `development` / `test` / `production`. Default: `development` |
| `LOG_LEVEL` | ❌ | `debug` / `info` / `warn` / `error`. Default: `info` (use `debug` locally) |

---

## API Reference

All endpoints require a Supabase JWT in the `Authorization: Bearer <token>` header.
All responses follow the envelope: `{ success: boolean, data?: T, error?: string }`.

### Messaging

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/wablas/messages/send` | Send a plain-text message |
| `POST` | `/api/wablas/messages/send-media` | Send an image, document, video, or audio |
| `POST` | `/api/wablas/messages/bulk-send` | Send to multiple recipients (up to 500) |
| `GET` | `/api/wablas/messages/:id` | Retrieve a specific message record |
| `DELETE` | `/api/wablas/messages/:id` | Soft-delete a message record |

### Webhooks

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/wablas/webhooks?uid=<userId>` | Receive Wablas webhook events |

### Scheduling

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/wablas/schedules` | Create a scheduled message |
| `GET` | `/api/wablas/schedules` | List schedules (paginated, filterable) |
| `GET` | `/api/wablas/schedules/:id` | Get a single schedule |
| `PUT` | `/api/wablas/schedules/:id` | Update a pending schedule |
| `DELETE` | `/api/wablas/schedules/:id` | Cancel a schedule |

### Reports

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/wablas/reports/messages` | Message history with filters |
| `GET` | `/api/wablas/reports/realtime` | Today's activity + live Wablas stats |
| `GET` | `/api/wablas/reports/schedules` | Schedule report |
| `GET` | `/api/wablas/reports/contacts` | Contact statistics |
| `GET` | `/api/wablas/reports/dashboard` | Summary metrics (parallel queries) |

> See [API_DOCUMENTATION.md](API_DOCUMENTATION.md) for full request/response examples.

---

## Webhook Setup

Wablas sends webhook events to your server when messages are received, delivered, or when your WhatsApp device connects/disconnects.

### 1. Expose a public URL

In development, use [ngrok](https://ngrok.com) to create a tunnel:

```bash
ngrok http 3000
# Copy the https URL, e.g. https://abc123.ngrok.io
```

### 2. Construct your webhook URL

```
https://your-domain.com/api/wablas/webhooks?uid=<supabase-user-id>
```

The `uid` query parameter identifies which `wablas_config` row to use for signature verification.

### 3. Register in the Wablas dashboard

1. Log in to **app.wablas.com**
2. Go to **Settings → Webhook**
3. Paste your webhook URL
4. Save — Wablas will immediately send a test event

### 4. Verify signature verification is working

Check your server logs. A successful verification looks like:

```json
{ "level": "info", "msg": "webhook signature check", "sigValid": true }
```

> See [WEBHOOK_GUIDE.md](WEBHOOK_GUIDE.md) for detailed payload examples and testing instructions.

---

## Database

The migration creates 8 tables in your Supabase PostgreSQL database:

| Table | Purpose |
|---|---|
| `wablas_config` | Wablas API credentials and webhook settings per user |
| `wablas_contacts` | WhatsApp contact profiles |
| `wablas_messages` | Central message ledger (inbound + outbound) |
| `wablas_message_status` | Append-only delivery status audit log |
| `wablas_schedules` | Scheduled message queue |
| `wablas_webhooks` | Raw webhook event archive |
| `wablas_contact_groups` | Named contact groups for bulk messaging |
| `wablas_agents` | Helpdesk agents for inbound conversation routing |

All tables have:
- UUID primary keys
- `user_id` foreign key → `auth.users(id) ON DELETE CASCADE`
- Row Level Security (RLS) enabled
- An `updated_at` trigger

> See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for full field documentation, indexes, and SQL examples.

---

## Testing

### Run all tests

```bash
npm test
```

### Run with coverage

```bash
npm test -- --coverage
```

### Run in watch mode (development)

```bash
npm run test:watch
```

### Type checking

```bash
npm run type-check
```

### Test structure

```
src/
  tests/
    unit/          # Pure function tests (validators, formatters)
    integration/   # Route handler tests with mocked Supabase
    e2e/           # End-to-end tests against a real dev environment
```

### Writing tests

Use the existing Jest + `ts-jest` setup. Mock the Supabase client and Wablas service:

```typescript
jest.mock('@/lib/supabase/server', () => ({
  createServiceClient: () => mockSupabaseClient,
}))

jest.mock('@/lib/wablas.service', () => ({
  getWablasService: () => mockWablasService,
}))
```

---

## Troubleshooting

### "Missing required environment variables" at startup

**Cause:** One or more `.env.local` variables are empty or missing.

**Fix:** Run `npm run dev` and read the error — it lists every missing variable by name. Copy `.env.local.example` → `.env.local` and fill in all `[REQUIRED]` values.

---

### Webhook signature validation failing (`sigValid: false`)

**Cause:** The `webhook_secret` in `wablas_config` doesn't match the secret configured in the Wablas dashboard.

**Fix:**
1. Open your `wablas_config` row in Supabase and copy the `webhook_secret` value.
2. Paste it into the Wablas dashboard under **Settings → Webhook → Secret**.
3. Alternatively, update the DB row to match what Wablas is sending.

---

### Messages stuck in `pending` status

**Cause:** The Wablas API call succeeded but the WhatsApp device is disconnected, or the recipient number is invalid.

**Fix:**
1. Check your WhatsApp device connection in the Wablas dashboard.
2. Verify the phone number is a valid, active WhatsApp number.
3. Check `wablas_messages.error_message` for a description from Wablas.

---

### `PGRST116` errors from Supabase

**Cause:** A `.single()` query returned no rows. This is handled as `null` in all query functions and should not surface as an API error.

**Fix:** If you see this in logs, ensure the `user_id` filter matches the authenticated user and that RLS policies are applied correctly.

---

### Bulk send partially failing

**Cause:** Some phone numbers in the list are invalid or unreachable. The bulk-send endpoint is designed to always return HTTP 200 with a breakdown.

**Fix:** Check the `failed` array in the response — each entry includes the phone number and reason. Filter invalid numbers before retrying.

---

### `tsc` type errors after pulling updates

```bash
npm run type-check
```

If errors reference generated types, regenerate the Supabase types:

```bash
npx supabase gen types typescript --project-id <your-project-id> > src/types/supabase.ts
```

---

## Project Structure

```
wablas-module/
├── src/
│   ├── app/
│   │   └── api/
│   │       └── wablas/
│   │           ├── messages/       # send, send-media, bulk-send, [id]
│   │           ├── schedules/      # CRUD + [id]
│   │           ├── webhooks/       # POST handler
│   │           └── reports/        # messages, realtime, schedules, contacts, dashboard
│   ├── db/
│   │   └── queries/                # Supabase query functions per table
│   ├── lib/
│   │   ├── auth.ts                 # requireAuth() helper
│   │   ├── config.ts               # Validated env config singleton
│   │   ├── constants.ts            # MESSAGE_TYPES, TIMEZONES, ERROR_CODES, etc.
│   │   ├── error.ts                # AppError hierarchy
│   │   ├── logger.ts               # Structured logger with child scopes
│   │   ├── response.ts             # NextResponse factory helpers
│   │   ├── utils.ts                # formatPhone, localToUtc, chunkArray, etc.
│   │   ├── validation.ts           # Result-based + throw-based validators
│   │   └── wablas.service.ts       # WablasService — wraps all Wablas API endpoints
│   └── types/
│       ├── database.ts             # Supabase table types (Row/Insert/Update)
│       └── wablas.ts               # Wablas API wire types
├── supabase/
│   └── migrations/
│       └── 20250429_001_wablas_integration.sql
├── .env.local.example
├── API_DOCUMENTATION.md
├── DATABASE_SCHEMA.md
└── WEBHOOK_GUIDE.md
```

---

## License

Private — for BKTSalesFunnel internal use.
