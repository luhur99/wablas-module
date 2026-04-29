# Product Requirements Document — Wablas Integration Module

**Last Updated:** 2026-04-29
**Status:** Foundation Complete — Entering Copilot Continuation Phase
**Primary Author:** Claude Code (Anthropic)
**Continuation Agent:** GitHub Copilot

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Completed Work](#2-completed-work)
3. [Architecture & Directory Structure](#3-architecture--directory-structure)
4. [Technology Stack](#4-technology-stack)
5. [Database Schema](#5-database-schema)
6. [API Surface](#6-api-surface)
7. [Service Layer](#7-service-layer)
8. [Type System](#8-type-system)
9. [Utility Layer](#9-utility-layer)
10. [Testing Infrastructure](#10-testing-infrastructure)
11. [Environment Configuration](#11-environment-configuration)
12. [Code Patterns & Conventions](#12-code-patterns--conventions)
13. [Next Phase — What Copilot Must Build](#13-next-phase--what-copilot-must-build)
14. [Known Gaps & Technical Debt](#14-known-gaps--technical-debt)
15. [Integration Target](#15-integration-target)
16. [Reference Documents](#16-reference-documents)

---

## 1. Project Overview

### Identity

| Field          | Value                                                     |
|----------------|-----------------------------------------------------------|
| Project Name   | Wablas Integration Module                                 |
| Repository     | `d:/vibecoding/wablas-module`                             |
| Runtime        | Node.js 20 / Next.js 15 (App Router)                     |
| Language       | TypeScript 5.7 (strict mode)                             |
| Database       | Supabase (PostgreSQL) with Row Level Security             |
| External API   | Wablas WhatsApp Business API (REST + V2 bulk endpoints)  |
| Auth           | Supabase Auth (JWT) — multi-tenant, per-user config      |

### Purpose

A **standalone, self-contained Next.js module** for sending and receiving WhatsApp messages via the Wablas API. The module is designed to be extracted and embedded into a parent application (`BKTSalesFunnel`) with minimal friction.

It provides:
- A typed HTTP client (`WablasService`) wrapping the full Wablas REST API
- Next.js App Router API routes for every Wablas capability
- A webhook receiver with HMAC-SHA256 signature verification
- A Supabase-backed persistence layer (messages, contacts, schedules, webhooks)
- Reporting and analytics endpoints
- Comprehensive TypeScript types, validation, logging, and error handling

### Current Status

**Foundation is 100% complete.** All scaffolding, services, database schema, API routes, utilities, documentation, and tests have been created and are passing. The module is ready for the **Feature Completion Phase** described in Section 13.

---

## 2. Completed Work

### 12 Claude Code Commands Executed

| # | Command / Task                       | Output                                                                 |
|---|--------------------------------------|------------------------------------------------------------------------|
| 1 | Initial project scaffold             | Next.js 15 project, tsconfig, ESLint, Tailwind, Supabase deps         |
| 2 | Legacy foundation                    | `src/lib/wablas.ts`, basic types, `src/api/` placeholder routes       |
| 3 | Core WablasService                   | `src/lib/wablas.service.ts` — 36 API methods, retry, error hierarchy  |
| 4 | TypeScript type definitions          | `src/types/wablas.ts` — 35+ interfaces and type aliases               |
| 5 | Message API routes                   | 4 routes under `src/app/api/wablas/messages/`                         |
| 6 | Webhook receiver                     | `src/app/api/wablas/webhooks/route.ts` — HMAC, 3 event types          |
| 7 | Schedule management routes           | 5 routes under `src/app/api/wablas/schedules/`                        |
| 8 | Reporting routes                     | 5 routes under `src/app/api/wablas/reports/`                          |
| 9 | Environment configuration            | `.env.local.example`, `src/lib/config.ts` (fail-fast singleton)       |
| 10| Utility files                        | validation.ts, logger.ts, response.ts, error.ts, constants.ts         |
| 11| Documentation                        | README.md, API_DOCUMENTATION.md, WEBHOOK_GUIDE.md, DATABASE_SCHEMA.md |
| 12| Testing infrastructure               | jest.config.ts, setup.ts, 3 test suites, 200 tests passing            |

### Summary Metrics

| Metric                         | Count |
|--------------------------------|-------|
| API route handlers             | 15 (+ 2 legacy) |
| WablasService methods          | 36    |
| TypeScript interfaces/types    | 35+   |
| Database tables                | 9     |
| Database indexes               | 8+    |
| RLS policies                   | 12+   |
| Test suites                    | 6     |
| Test cases                     | 200   |
| Test pass rate                 | 100%  |
| Source files                   | 48    |

---

## 3. Architecture & Directory Structure

```
wablas-module/
├── PRD.md                          ← This document
├── README.md                       ← Developer quickstart
├── API_DOCUMENTATION.md            ← Full API reference
├── WEBHOOK_GUIDE.md                ← Webhook integration guide
├── DATABASE_SCHEMA.md              ← Schema reference
├── .env.local.example              ← Environment variable template
├── jest.config.ts                  ← Jest with ts-jest, next/jest
├── next.config.ts
├── tsconfig.json                   ← strict: true
│
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                ← Placeholder UI
│   │   └── api/
│   │       ├── send-message/       ← Legacy route (keep for compat)
│   │       ├── webhook/            ← Legacy route (keep for compat)
│   │       └── wablas/
│   │           ├── messages/
│   │           │   ├── send/route.ts          POST
│   │           │   ├── send-media/route.ts    POST
│   │           │   ├── bulk-send/route.ts     POST
│   │           │   └── [id]/route.ts          GET
│   │           ├── webhooks/
│   │           │   └── route.ts               POST (main receiver)
│   │           ├── schedules/
│   │           │   ├── route.ts               POST, GET
│   │           │   └── [id]/route.ts          GET, PUT, DELETE
│   │           └── reports/
│   │               ├── messages/route.ts      GET
│   │               ├── realtime/route.ts      GET
│   │               ├── schedules/route.ts     GET
│   │               ├── contacts/route.ts      GET
│   │               └── dashboard/route.ts     GET
│   │
│   ├── lib/
│   │   ├── wablas.service.ts       ← Main HTTP client (WablasService class)
│   │   ├── validation.ts           ← Result-based + throw-based validators
│   │   ├── error.ts                ← AppError hierarchy (6 error classes)
│   │   ├── logger.ts               ← Structured logger (JSON prod, colorized dev)
│   │   ├── response.ts             ← HTTP response formatters
│   │   ├── config.ts               ← Fail-fast env singleton
│   │   ├── constants.ts            ← Enums, constraints, timezones
│   │   ├── utils.ts                ← Phone, array, sleep, localToUtc helpers
│   │   ├── auth.ts                 ← Supabase auth helpers
│   │   ├── types.ts                ← Legacy types (keep for compat)
│   │   ├── wablas.ts               ← Legacy Wablas client (keep for compat)
│   │   └── supabase/
│   │       ├── client.ts           ← Browser Supabase client
│   │       ├── server.ts           ← Server Supabase client (SSR)
│   │       └── middleware.ts       ← Auth session refresh
│   │
│   ├── db/
│   │   ├── migrations/
│   │   │   └── 001_initial_schema.sql   ← Legacy schema
│   │   └── queries/
│   │       ├── wablas-config.ts         ← fetchActiveConfig
│   │       ├── wablas-messages.ts       ← insertWablasMessage, getMessage, listMessages
│   │       ├── wablas-contacts.ts       ← findOrCreateContact, touchContactLastMessage
│   │       ├── wablas-webhooks.ts       ← insertWebhookEvent, markProcessed/Failed
│   │       ├── wablas-message-status.ts ← findMessageByWablasId, applyStatusUpdate
│   │       ├── wablas-schedules.ts      ← insertSchedule, listSchedules, updateSchedule
│   │       ├── wablas-reports.ts        ← Report queries (messages, contacts, dashboard)
│   │       └── messages.ts             ← Legacy queries (keep for compat)
│   │
│   ├── types/
│   │   ├── wablas.ts               ← 35+ Wablas API interfaces
│   │   ├── database.ts             ← Generated Supabase type definitions
│   │   └── index.ts                ← Re-exports
│   │
│   ├── components/
│   │   ├── ui/
│   │   │   ├── Button.tsx
│   │   │   └── Input.tsx
│   │   └── SendMessageForm.tsx     ← Placeholder UI component
│   │
│   ├── middleware.ts               ← Next.js auth middleware
│   │
│   └── tests/
│       ├── setup.ts                ← Jest global setup (console mocks, clearMocks)
│       ├── validation.test.ts      ← 80 tests — all validators
│       ├── wablas.service.test.ts  ← 43 tests — WablasService
│       ├── webhook.test.ts         ← 28 tests — POST /api/wablas/webhooks
│       └── lib/
│           ├── utils.test.ts       ← 14 tests — utils.ts
│           ├── types.test.ts       ← Type runtime tests
│           └── wablas.service.test.ts  ← 33 tests — basic service tests
```

---

## 4. Technology Stack

| Layer              | Technology              | Version    | Notes                                  |
|--------------------|-------------------------|------------|----------------------------------------|
| Framework          | Next.js                 | ^15.0.0    | App Router only — no Pages Router      |
| Language           | TypeScript              | ^5.7.0     | `strict: true`, no `any` in src/lib    |
| Database           | Supabase (PostgreSQL)   | ^2.47.0    | Anon + service-role clients            |
| HTTP Client        | axios                   | ^1.7.9     | Used only inside WablasService         |
| Auth               | @supabase/ssr           | ^0.5.2     | Cookie-based session management        |
| Styling            | Tailwind CSS            | ^3.4.17    | With forms + typography plugins        |
| Testing            | Jest + ts-jest          | ^29.7.0    | next/jest adapter, node environment    |
| Test Coverage      | V8                      | —          | Per-file thresholds in jest.config.ts  |

---

## 5. Database Schema

### Tables (9 total)

| Table                  | Purpose                                            | Key Columns                                                   |
|------------------------|----------------------------------------------------|---------------------------------------------------------------|
| `messages`             | Legacy outbound/inbound message log                | phone, message, status, direction, wablas_id                 |
| `contacts`             | Legacy contact list                                | phone (UNIQUE), name, tags, is_active                        |
| `broadcast_campaigns`  | Legacy campaign tracker                            | name, status, scheduled_at, sent_count, failed_count         |
| `wablas_config`        | Per-user Wablas credentials                        | user_id, wablas_token, webhook_secret, is_active             |
| `wablas_messages`      | Full message log (in/out) with Wablas IDs          | user_id, contact_id, direction, message_type, wablas_message_id |
| `wablas_contacts`      | Contact tracking per user                          | user_id, phone, status, last_message_at, metadata (JSONB)    |
| `wablas_schedules`     | Scheduled message records                          | user_id, scheduled_at, timezone, status, wablas_schedule_id  |
| `wablas_message_status`| Audit log of status transitions                    | message_id (FK), status, status_timestamp                    |
| `wablas_webhooks`      | Raw webhook event log                              | user_id, event_type, payload (JSONB), status                 |

### Soft-Delete Convention
Deleted records use `error_message = '__deleted__'` as a sentinel value. Do NOT use hard-deletes on `wablas_schedules` or `wablas_messages`.

### RLS Pattern
All tables use `auth.role() = 'service_role'` policies for server-side bypass. All application code uses `createServiceClient()` from `src/lib/supabase/server.ts` — **never the anon client** for write operations.

### Multi-tenancy
Every `wablas_*` table has a `user_id UUID` column that references `auth.users(id)`. All queries **must** filter by `user_id`. Never query across users.

---

## 6. API Surface

### Active Routes (15)

#### Messages
| Method | Path                                    | Description                                    |
|--------|-----------------------------------------|------------------------------------------------|
| POST   | `/api/wablas/messages/send`             | Send a plain-text WhatsApp message             |
| POST   | `/api/wablas/messages/send-media`       | Send image/document/video/audio via URL        |
| POST   | `/api/wablas/messages/bulk-send`        | Send text to multiple phones (V2 API)          |
| GET    | `/api/wablas/messages/[id]`             | Retrieve a single message record               |

#### Webhooks
| Method | Path                                    | Description                                    |
|--------|-----------------------------------------|------------------------------------------------|
| POST   | `/api/wablas/webhooks?uid={userId}`     | Receive Wablas webhook events (always 200)     |

#### Schedules
| Method | Path                                    | Description                                    |
|--------|-----------------------------------------|------------------------------------------------|
| POST   | `/api/wablas/schedules`                 | Create a scheduled message                     |
| GET    | `/api/wablas/schedules`                 | List schedules (filterable, paginated)         |
| GET    | `/api/wablas/schedules/[id]`            | Get a single schedule                          |
| PUT    | `/api/wablas/schedules/[id]`            | Update a pending schedule                      |
| DELETE | `/api/wablas/schedules/[id]`            | Cancel a schedule (best-effort on Wablas side) |

#### Reports
| Method | Path                                    | Description                                    |
|--------|-----------------------------------------|------------------------------------------------|
| GET    | `/api/wablas/reports/messages`          | Paginated message history with filters         |
| GET    | `/api/wablas/reports/realtime`          | Today's live message counts                    |
| GET    | `/api/wablas/reports/schedules`         | Scheduled message history with filters         |
| GET    | `/api/wablas/reports/contacts`          | Contact stats (count by status)                |
| GET    | `/api/wablas/reports/dashboard`         | Aggregate KPI metrics for dashboard            |

### Route Handler Conventions

```typescript
// Auth pattern — all wablas routes use this
import { createServerClient } from '@supabase/ssr'
const { data: { user } } = await supabase.auth.getUser()
if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

// Response pattern
import { successResponse, errorResponse, paginatedResponse } from '@/lib/response'
return NextResponse.json(successResponse(data, 'message'), { status: 200 })
return NextResponse.json(errorResponse(error), { status: err.statusCode })

// Params pattern (Next.js 15 App Router)
interface RouteContext { params: Promise<{ id: string }> }
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params   // ← must await in Next.js 15
}
```

### Webhook Contract
- **Always returns HTTP 200** — Wablas retries on any non-200 response.
- Verified via `X-Reply-Signature: HMAC-SHA256(rawBody, webhook_secret)`.
- Invalid signatures are logged and discarded (still return 200).
- Three event types: `message.incoming`, `message.status`, `device.status`.
- Heuristic fallback detection when `event` field is absent.

---

## 7. Service Layer

### WablasService (`src/lib/wablas.service.ts`)

The primary HTTP client. Instantiate via `getWablasService()` singleton or `new WablasService(token, secretKey, opts)` directly.

#### Constructor Options
```typescript
interface WablasServiceOptions {
  baseURL?:    string    // default: https://console.wablas.com
  timeout?:    number    // default: 30_000 ms
  maxRetries?: number    // default: 3 (exponential backoff: 1s, 2s, 4s)
  logger?:     WablasLogger
  silent?:     boolean   // suppress all logging
}
```

#### Error Classes
```
WablasError                     ← base class (code, statusCode, raw)
  ├── WablasValidationError     ← input validation failures (VALIDATION_ERROR)
  ├── WablasAuthError           ← 401 responses (AUTH_ERROR)
  └── WablasRateLimitError      ← 429 responses (RATE_LIMIT, retryAfterSeconds)
```

#### Methods by Category (36 total)

**Messaging (7)** — V1 API (`/api/`)
```
sendMessage(phone, message, opts?)       → WablasSendResponse
sendImage(phone, imageUrl, caption?, opts?)
sendDocument(phone, docUrl, caption?, opts?)
sendVideo(phone, videoUrl, caption?, opts?)
sendAudio(phone, audioUrl, opts?)
sendLocation(phone, lat, lng, address?)
sendListMessage(phone, payload)
```

**Bulk Messaging (5)** — V2 API (`/api/v2/`)
```
sendBulkMessage(phones[], message, opts?)
sendBulkImage(phones[], imageUrl, caption?, opts?)
sendBulkDocument(phones[], docUrl, caption?, opts?)
sendBulkVideo(phones[], videoUrl, caption?, opts?)
sendBulkAudio(phones[], audioUrl, opts?)
```

**Scheduling (6)**
```
scheduleMessage(phone, message, date, time, timezone?, opts?)
updateSchedule(scheduleId, data)
cancelSchedule(scheduleId)
deleteSchedule(scheduleId)
listSchedules(filters?)
getScheduleList(opts?)
```

**Agent / Helpdesk (3)**
```
createAgent(agentData)
assignAgentToChat(agentEmail, messageId)
closeTicket(phone)
```

**Contacts (3)**
```
checkPhoneActive(phones[])
createContactGroup(name, phones[])
deleteContactFromGroup(groupId, phone)
```

**Device Management (7)**
```
getDeviceInfo()
getAvailableServers()
changeDeviceNumber(newPhone)
changeWebhookUrl(webhookUrl)
restartDevice()
disconnectDevice()
generateToken()
```

**Reporting (2)**
```
getMessageReport(filters?)
getRealtimeReport(filters?)
```

**Webhook Utilities (3)**
```
verifyWebhookSignature(payload, signature) → boolean
parseWebhookPayload(payload) → WablasParsedWebhook
handleWebhookEvent(webhook, handlers)
```

---

## 8. Type System

### Key Types in `src/types/wablas.ts` (35+)

```typescript
// Payloads
WablasSendOptions, WablasTextPayload, WablasImagePayload, WablasDocumentPayload
WablasVideoPayload, WablasAudioPayload, WablasLocationPayload
WablasListSection, WablasListMessagePayload
WablasBulkItem, WablasBulkPayload
WablasSchedulePayload, WablasScheduleUpdatePayload, WablasScheduleFilters

// Domain objects
WablasScheduleRecord, WablasAgentData, WablasAgent
WablasPhoneCheckResult, WablasContactGroup
WablasDevice, WablasServer
WablasMessageRecord, WablasRealtimeReport

// Webhook
WablasMessageType, WablasWebhookEvent
WablasWebhookPayload, WablasParsedWebhook

// Responses
WablasBaseResponse, WablasDataResponse<T>, WablasPaginatedResponse<T>
WablasSentMessageData, WablasSendResponse, WablasBulkResponse
```

### Database Types in `src/types/database.ts`

Supabase-generated types for all 9 tables. Each table has `Row`, `Insert`, and `Update` variants. Always import from `@/types/database` for DB operations.

### Constants in `src/lib/constants.ts`

```typescript
MESSAGE_TYPES    // 'text'|'image'|'document'|'video'|'audio'|'location'|'list'
MESSAGE_STATUSES // 'pending'|'sent'|'delivered'|'read'|'failed'
SCHEDULE_STATUSES // 'new'|'sent'|'canceled'|'failed'
CONTACT_STATUSES  // 'new'|'active'|'inactive'|'blacklisted'
ERROR_CODES       // HTTP codes as const object
TIMEOUT_VALUES    // Request, webhook, DB, retry timeouts
MEDIA_CONSTRAINTS // File size limits, allowed extensions
MESSAGE_CONSTRAINTS // Max/min text length, caption length
TIMEZONES         // 45 IANA timezone strings (Indonesian + global)
```

---

## 9. Utility Layer

### `src/lib/validation.ts`

Two validation patterns coexist in this file:

**Result-based** (used by `validateBody` internally):
```typescript
validatePhone(value, label?)     → { ok: true, value } | { ok: false, error }
validateString(value, label, opts?)
validateUrl(value, label?)
validateEnum(value, allowed[], label?)
validateDate(value, label?)      // YYYY-MM-DD
validateTime(value, label?)      // HH:mm or HH:mm:ss
validateTimezone(value, label?)  // checks against TIMEZONES constant
validatePhoneArray(value, label?, opts?)
validateOptionalString(value, label?, opts?)
validateBody(body, schema)       // collects all errors, returns ok/errors
```

**Throw-based** (used directly in route handlers):
```typescript
validatePhoneNumber(phone) → string     // throws ValidationError
validateMessage(message, opts?)         // throws ValidationError
validateDateTime(date, time, timezone)  // throws ValidationError
validateMediaUrl(url)                   // throws ValidationError
```

### `src/lib/error.ts`

```typescript
AppError          // base: code, statusCode, context, toJSON(), toString()
  ValidationError // statusCode: 400, optional fields[]
  WablasApiError  // statusCode: 502, optional endpoint, rawResponse
  WebhookError    // statusCode: 400, optional userId, eventType
  AuthError       // statusCode: 401
  ConfigError     // statusCode: 500, missingVars[]
  NotFoundError   // statusCode: 404

isAppError(e)     // type guard
getErrorMessage(e) // safe message extraction from any thrown value
```

### `src/lib/logger.ts`

```typescript
const logger = new Logger('context-name')
logger.info('message', { key: 'value' })
logger.warn(...)
logger.error(...)
logger.debug(...)
logger.child('sub-context')  // → Logger with 'context-name:sub-context'

// Pre-built loggers
rootLogger, wablasLogger, webhookLogger, dbLogger
```
Dev: ANSI colorized. Prod: JSON lines (compatible with log aggregators).
Reads `LOG_LEVEL` and `NODE_ENV` directly from `process.env` to avoid circular imports.

### `src/lib/utils.ts`

```typescript
formatPhone(phone)               // strips non-digits, normalises 0xxx → 62xxx
isValidIndonesianPhone(phone)    // regex ^62[0-9]{9,13}$
sleep(ms)                        // Promise<void> setTimeout wrapper
chunkArray<T>(arr, size)         // splits array into chunks
sanitizeMessage(message)         // trim + CRLF normalisation
localToUtc(date, time, timezone) // IANA-aware conversion to UTC ISO string
```

### `src/lib/response.ts`

```typescript
successResponse<T>(data, message?)   → SuccessPayload<T>
errorResponse(error, statusCode?)    → ErrorPayload
paginatedResponse<T>(data, total, page, limit) → PaginatedPayload<T>
// PaginatedPayload includes: data[], total, page, limit, hasNext, hasPrev
```

### `src/lib/config.ts`

Singleton that validates ALL required env vars at startup and throws one combined `ConfigError` listing every missing variable:

```typescript
import { config, wablasConfig, supabaseConfig, appConfig } from '@/lib/config'
config.wablas.token          // WABLAS_TOKEN
config.wablas.secretKey      // WABLAS_SECRET_KEY
config.supabase.url          // NEXT_PUBLIC_SUPABASE_URL
config.supabase.anonKey      // NEXT_PUBLIC_SUPABASE_ANON_KEY
config.supabase.serviceRole  // SUPABASE_SERVICE_ROLE_KEY
config.app.nodeEnv           // NODE_ENV
config.app.isProd            // derived boolean
```

---

## 10. Testing Infrastructure

### Configuration (`jest.config.ts`)

- **Environment:** `node` (no DOM, all server-side code)
- **Adapter:** `next/jest` wrapper (handles Next.js internals, path aliases)
- **Path alias:** `@/` → `src/`
- **Test match:** `src/tests/**/*.test.ts` and `src/tests/**/*.spec.ts`
- **Coverage provider:** V8
- **Timeout:** 10 seconds per test

### Coverage Thresholds

| File                     | Lines | Functions | Branches |
|--------------------------|-------|-----------|----------|
| `src/lib/validation.ts`  | 80%   | 80%       | 70%      |
| `src/lib/utils.ts`       | 90%   | 90%       | 80%      |
| `src/lib/wablas.service.ts` | 55% | 35%      | —        |
| Global                   | 40%   | —         | 30%      |

### Existing Test Files

| File                                | Tests | Coverage Target                         |
|-------------------------------------|-------|-----------------------------------------|
| `src/tests/validation.test.ts`      | 80    | All validators (Result + throw-based)   |
| `src/tests/wablas.service.test.ts`  | 43    | Constructor, 8 methods, retry, webhook  |
| `src/tests/webhook.test.ts`         | 28    | POST /api/wablas/webhooks (all paths)   |
| `src/tests/lib/utils.test.ts`       | 14    | All 6 utils functions                   |
| `src/tests/lib/types.test.ts`       | 8     | Runtime type checks                     |
| `src/tests/lib/wablas.service.test.ts` | 27 | Basic service (legacy tests)            |

### Key Testing Patterns

```typescript
// Mock axios — keep real AxiosError for instanceof checks
jest.mock('axios', () => ({ ...jest.requireActual('axios'), create: jest.fn() }))

// Single shared mock instance (avoids mockReturnValueOnce queue pollution)
const httpMock = makeMockInstance()
mockedCreate.mockReturnValue(httpMock as unknown as ReturnType<typeof axios.create>)

// Attach rejection handler BEFORE advancing fake timers
const assertion = expect(promise).rejects.toThrow(...)
await jest.runAllTimersAsync()
await assertion

// Mock DB modules — always at top of test file, before imports
jest.mock('@/db/queries/wablas-config')
```

---

## 11. Environment Configuration

### Required Variables (must be set)

```env
WABLAS_TOKEN=                   # API token from Wablas dashboard
WABLAS_SECRET_KEY=              # Signing secret (same as token if not set separately)
NEXT_PUBLIC_SUPABASE_URL=       # Supabase project URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=  # Supabase anon key (public)
SUPABASE_SERVICE_ROLE_KEY=      # Service role key (server-only, never expose)
```

### Optional Variables

```env
WABLAS_API_URL=                 # Override API base URL (default: https://console.wablas.com)
NODE_ENV=development            # 'development' | 'production' | 'test'
LOG_LEVEL=info                  # 'debug' | 'info' | 'warn' | 'error'
NEXT_PUBLIC_APP_URL=            # Public app URL for webhook registration
```

See `.env.local.example` for full documentation with sources and defaults.

---

## 12. Code Patterns & Conventions

### TypeScript Rules
- `strict: true` in tsconfig — no implicit any, no unchecked null
- Import paths use `@/` alias, never relative `../../`
- Prefer `as const` for constant arrays/objects used as types
- Export types alongside implementations in the same file

### No Comments Rule
Write zero comments unless the WHY is non-obvious. Well-named identifiers are sufficient. Never describe what the code does — only why it does something non-obvious.

### Error Handling
- Route handlers: `try/catch` → `errorResponse(err)` → `NextResponse.json`
- Service layer: throws typed errors (`WablasError` subclasses)
- Webhook: always return 200; absorb all errors internally
- DB queries: throw plain `Error` with descriptive prefix (e.g., `fetchActiveConfig: ...`)

### Validation Pattern
```typescript
// In route handlers: use validateBody for multi-field forms
const r = validateBody(body, {
  phone:   { type: 'phone',  label: 'phone' },
  message: { type: 'string', label: 'message', maxLength: 4096 },
  date:    { type: 'date',   label: 'date' },
})
if (!r.ok) return NextResponse.json({ errors: r.errors }, { status: 400 })
const { phone, message, date } = r.values

// For single fields: throw-based validators
const phone = validatePhoneNumber(rawPhone)      // throws ValidationError on failure
const msg   = validateMessage(rawMessage, { maxLength: 4096 })
```

### Database Query Pattern
```typescript
const db = createServiceClient()
const { data, error } = await db
  .from('wablas_messages')
  .select('*')
  .eq('user_id', userId)   // ← always filter by user_id
  .order('created_at', { ascending: false })
  .range(offset, offset + limit - 1)

if (error) throw new Error(`queryMessages: ${error.message}`)
return data
```

### Response Shape
All API routes return consistent JSON:
```typescript
// Success
{ success: true, data: T, message?: string }

// Error
{ success: false, error: string, code?: string, statusCode: number }

// Paginated
{ success: true, data: T[], total: number, page: number, limit: number, hasNext: boolean, hasPrev: boolean }
```

### Next.js 15 App Router — params must be awaited
```typescript
// CORRECT
const { id } = await params

// WRONG (compile error in Next.js 15)
const { id } = params
```

---

## 13. Next Phase — What Copilot Must Build

This section defines all remaining work. Each item is a discrete, testable deliverable.

---

### 13.1 UI — Dashboard Page

**File:** `src/app/dashboard/page.tsx`

Build a server-side rendered dashboard page that displays:
- Total messages sent today (from `/api/wablas/reports/realtime`)
- Device connection status (from WablasService.getDeviceInfo)
- Recent message activity (last 10 messages)
- Quick-send form (phone + message)

Use Tailwind CSS. No additional libraries. Mobile-responsive.

---

### 13.2 UI — Contacts Page

**File:** `src/app/contacts/page.tsx`

A paginated contact list with:
- Search by phone or name
- Status filter (new / active / inactive / blacklisted)
- Export to CSV button
- Click-to-message action (opens quick-send modal)

Data from `GET /api/wablas/reports/contacts` and Supabase `wablas_contacts` table.

---

### 13.3 UI — Message History Page

**File:** `src/app/messages/page.tsx`

Paginated table of sent/received messages with:
- Date range filter
- Status filter (sent / delivered / read / failed)
- Direction filter (inbound / outbound)
- Message type filter
- Export to CSV

Data from `GET /api/wablas/reports/messages`.

---

### 13.4 UI — Schedule Manager Page

**File:** `src/app/schedules/page.tsx`

List of scheduled messages with:
- Status filter (new / sent / canceled / failed)
- Cancel button for pending schedules
- Create new schedule form (phone, message, date, time, timezone)

CRUD operations via `/api/wablas/schedules` routes.

---

### 13.5 API Route — Wablas Config CRUD

**Files:**
- `src/app/api/wablas/config/route.ts` — GET, POST
- `src/app/api/wablas/config/[id]/route.ts` — PUT, DELETE

Allow users to manage their Wablas credentials:
- GET: Retrieve active config (redact sensitive fields)
- POST: Create a new config row
- PUT: Update token, secret key, or webhook URL
- DELETE: Deactivate a config

Use `wablas_config` table. Always require auth. Never return `wablas_secret_key` or `SUPABASE_SERVICE_ROLE_KEY` in responses.

---

### 13.6 API Route — Contact Management

**Files:**
- `src/app/api/wablas/contacts/route.ts` — GET (list, search), POST (create)
- `src/app/api/wablas/contacts/[id]/route.ts` — GET, PUT, DELETE

Full CRUD for `wablas_contacts`. Support:
- Search by `phone` or `name`
- Filter by `status`
- Pagination with `page` and `limit`
- Status update (active / inactive / blacklisted)

---

### 13.7 DB Queries — Missing Functions

Add these missing query functions to existing files:

**`src/db/queries/wablas-contacts.ts`**
```typescript
export async function listContacts(userId: string, opts: ListContactsOpts): Promise<{ data: ContactRow[], total: number }>
export async function getContactById(userId: string, contactId: string): Promise<ContactRow | null>
export async function updateContact(userId: string, contactId: string, update: ContactUpdate): Promise<ContactRow>
export async function deleteContact(userId: string, contactId: string): Promise<void>
export async function searchContacts(userId: string, query: string): Promise<ContactRow[]>
```

**`src/db/queries/wablas-config.ts`**
```typescript
export async function upsertConfig(userId: string, data: ConfigInsert): Promise<ConfigRow>
export async function deactivateConfig(userId: string, configId: string): Promise<void>
```

---

### 13.8 Webhook — Outbound Message Status Sync

The current webhook handler updates inbound message status. It also needs to sync outbound message status back to the `wablas_messages` table when a `message.status` event arrives for a message sent via the API.

Currently the `handleMessageStatus` function does this via `applyMessageStatusUpdate`. Verify that:
1. Outbound messages created by route handlers store their `wablas_message_id` correctly
2. The status transitions (sent → delivered → read) are persisted
3. Failed messages are marked with `error_message`

Write integration tests for this flow in `src/tests/webhook.test.ts`.

---

### 13.9 CSV Export Utility

**File:** `src/lib/csv.ts`

```typescript
export function toCSV<T extends Record<string, unknown>>(
  rows: T[],
  columns: Array<{ key: keyof T; label: string }>,
  opts?: { delimiter?: string; includeHeader?: boolean }
): string

export function downloadCSV(filename: string, content: string): void  // browser-only
```

Add API routes that stream CSV responses:
- `GET /api/wablas/reports/messages?format=csv`
- `GET /api/wablas/reports/contacts?format=csv`

---

### 13.10 Rate Limiting Middleware

**File:** `src/lib/rate-limit.ts`

In-memory (or Supabase-backed) rate limiter for API routes:
- Default: 100 requests / minute per user
- Bulk send: 10 requests / minute per user
- Return `429 Too Many Requests` with `Retry-After` header when exceeded

Apply via middleware pattern, not per-route.

---

### 13.11 Background Jobs — Schedule Poller

**File:** `src/app/api/wablas/jobs/poll-schedules/route.ts`

A cron-triggered Next.js route (triggered by Vercel Cron or external scheduler) that:
1. Queries `wablas_schedules` for rows with `status = 'new'` and `scheduled_at <= NOW()`
2. Calls `WablasService.scheduleMessage()` or direct send for each
3. Updates `status` to `sent` or `failed` accordingly
4. Logs the result

Endpoint must be protected with a `CRON_SECRET` header check.

---

### 13.12 Expand Test Coverage

Targets for new test files:

**`src/tests/routes/messages.test.ts`**
- Mock `wablas.service.ts` and DB query modules
- Test POST `/api/wablas/messages/send` — valid input, invalid phone, missing message, API error
- Test POST `/api/wablas/messages/bulk-send` — valid, empty array, invalid phones
- Test GET `/api/wablas/messages/[id]` — found, not found, not owner

**`src/tests/routes/schedules.test.ts`**
- POST creates schedule + inserts DB row
- GET returns paginated list
- PUT updates only 'new' status schedules
- DELETE calls cancel on Wablas + updates DB

**`src/tests/lib/config.test.ts`**
- `buildConfig()` throws combined error listing ALL missing vars
- Valid env produces correct config object with derived booleans

**`src/tests/lib/logger.test.ts`**
- Logger outputs JSON in production
- Logger outputs ANSI color in development
- child() inherits parent context

---

### 13.13 Authentication Flow

The current `src/middleware.ts` refreshes Supabase sessions but there is no login/register UI. Build:

**`src/app/(auth)/login/page.tsx`** — Supabase magic link or email/password
**`src/app/(auth)/register/page.tsx`** — New user registration
**`src/app/(auth)/callback/route.ts`** — OAuth/magic link callback handler

Use `@supabase/ssr` `createServerClient`. Redirect authenticated users to `/dashboard`.

---

### 13.14 Error Boundary & Loading States

Add to all page-level components:
- `error.tsx` — React error boundary per route segment
- `loading.tsx` — Suspense fallback skeleton

---

## 14. Known Gaps & Technical Debt

| Gap                                     | Severity | Notes                                               |
|-----------------------------------------|----------|-----------------------------------------------------|
| No login UI / auth flow                 | High     | Routes protected but no way to authenticate via UI  |
| `src/api/` routes are legacy dead code  | Low      | Keep for backwards compat — do not delete           |
| `src/lib/wablas.ts` is legacy           | Low      | Superseded by `wablas.service.ts` — keep for compat |
| No Supabase migration for wablas tables | High     | `DATABASE_SCHEMA.md` has DDL but no migration file  |
| wablas.service.ts function coverage 38% | Medium   | Many methods untested (device, agent, contacts)     |
| logger.ts / response.ts coverage 0%    | Low      | Not tested directly — covered indirectly via routes |
| No background job runner                | Medium   | Schedule poller is cron-based — needs infra setup   |
| No rate limiting                        | Medium   | API routes are unthrottled                          |
| `broadcast_campaigns` unused            | Low      | Legacy table — not used by any wablas route         |
| Duplicate `Pacific/Auckland` in TIMEZONES | Low    | Appears twice in constants.ts                       |

### Supabase Migration File Required

The `DATABASE_SCHEMA.md` contains the full DDL for the wablas tables but there is no Supabase migration file. **Before deploying to production**, create:

```
src/db/migrations/002_wablas_tables.sql
```

With the full DDL for: `wablas_config`, `wablas_messages`, `wablas_contacts`, `wablas_schedules`, `wablas_message_status`, `wablas_webhooks` — plus all indexes and RLS policies.

---

## 15. Integration Target

This module is designed to be extracted into **BKTSalesFunnel** — a CRM/sales funnel application owned by Budi Karya Teknologi.

### Integration Approach
1. The `src/app/api/wablas/` routes are self-contained and can be copied directly
2. The `src/lib/wablas.service.ts` client is importable as a standalone package
3. The `src/types/` directory should be merged with the host app's type system
4. The `src/db/queries/` functions require Supabase with the wablas schema applied

### What BKTSalesFunnel Must Provide
- A running Supabase project with the wablas tables applied (see `DATABASE_SCHEMA.md`)
- Environment variables from Section 11
- A user authentication system (Supabase Auth is already integrated)
- Optional: a Vercel Cron job for the schedule poller (Section 13.11)

---

## 16. Reference Documents

| Document                 | Location                  | Contents                                          |
|--------------------------|---------------------------|---------------------------------------------------|
| Developer Quickstart     | `README.md`               | Setup, env vars, dev server, deployment           |
| API Reference            | `API_DOCUMENTATION.md`    | All 15 routes, request/response schemas           |
| Webhook Integration      | `WEBHOOK_GUIDE.md`        | HMAC setup, event types, payload schemas          |
| Database Schema          | `DATABASE_SCHEMA.md`      | Table definitions, indexes, RLS policies, DDL     |
| Env Template             | `.env.local.example`      | All env vars with descriptions and sources        |
| Wablas API Docs          | https://wablas.com/api    | Official upstream API reference                   |

---

*This PRD is the authoritative source of truth for the Wablas Integration Module. GitHub Copilot should consult it before generating any new code to ensure consistency with established patterns.*
