# Database Schema

Complete reference for the Wablas module's Supabase PostgreSQL schema.

Migration file: `supabase/migrations/20250429_001_wablas_integration.sql`

---

## Overview

```
auth.users (Supabase built-in)
      │
      ├──── wablas_config          (1 per user — API credentials)
      │
      ├──── wablas_contacts        (many per user — WhatsApp contacts)
      │           │
      │           └──── wablas_contact_groups (m:m via wablas_contact_group_members)
      │
      ├──── wablas_messages        (many per user — all messages)
      │           │
      │           └──── wablas_message_status (many per message — audit log)
      │
      ├──── wablas_schedules       (many per user — scheduled messages)
      │
      ├──── wablas_webhooks        (many per user — raw event archive)
      │
      └──── wablas_agents          (many per user — helpdesk operators)
```

### Conventions

- **UUID primary keys** — generated with `gen_random_uuid()` (PostgreSQL ≥ 13)
- **`user_id` cascade** — every user-scoped table has `ON DELETE CASCADE` so deleting a Supabase auth user removes all their data automatically
- **`updated_at` trigger** — `set_updated_at()` maintains this column automatically on every UPDATE
- **RLS on every table** — two policies per table: owner access + service-role bypass
- **`wablas_` prefix** — prevents collisions when this module is embedded into BKTSalesFunnel

---

## Tables

### `wablas_config`

Stores Wablas API credentials and webhook configuration for each user. A user may have only one active config at a time.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `user_id` | UUID | ❌ | — | FK → `auth.users(id) ON DELETE CASCADE` |
| `wablas_token` | TEXT | ❌ | — | **Encrypted** Wablas API token (pgcrypto pgp_sym_encrypt, base64) |
| `wablas_secret_key` | TEXT | ❌ | — | **Encrypted** HMAC secret for webhook verification |
| `webhook_url` | TEXT | ❌ | — | Public HTTPS URL Wablas POSTs events to |
| `webhook_secret` | TEXT | ❌ | `encode(gen_random_bytes(32),'hex')` | 64-char hex secret auto-generated on INSERT |
| `is_active` | BOOLEAN | ❌ | `TRUE` | Only one active config per user (partial unique index) |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | Row creation timestamp |
| `updated_at` | TIMESTAMPTZ | ❌ | `NOW()` | Auto-maintained by trigger |

**Unique index:** `uidx_wablas_config_user_active` on `(user_id) WHERE is_active = TRUE` — enforces the one-active-config-per-user rule.

> **Security note:** `wablas_token` and `wablas_secret_key` must be stored as the base64 output of `pgp_sym_encrypt(plaintext, app_secret)`. Never write plaintext credentials to these columns.

---

### `wablas_contacts`

WhatsApp contact profiles. One row per unique `(user_id, phone)` pair.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `user_id` | UUID | ❌ | — | FK → `auth.users(id) ON DELETE CASCADE` |
| `contact_id` | UUID | ✅ | `NULL` | Optional link to BKTSalesFunnel `contacts.id` (no FK — cross-module) |
| `phone` | TEXT | ❌ | — | E.164-like format without `+`: e.g. `6281234567890` |
| `name` | TEXT | ✅ | `NULL` | Contact display name from WhatsApp |
| `status` | TEXT | ❌ | `'new'` | `new` \| `active` \| `inactive` \| `blacklisted` |
| `last_message_at` | TIMESTAMPTZ | ✅ | `NULL` | Timestamp of most recent message exchange |
| `last_message_direction` | TEXT | ✅ | `NULL` | `inbound` \| `outbound` |
| `metadata` | JSONB | ❌ | `'{}'` | Freeform: tags, custom fields, CRM attributes |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | — |
| `updated_at` | TIMESTAMPTZ | ❌ | `NOW()` | Auto-maintained by trigger |

**Contact status lifecycle:**
```
new ──► active ──► inactive
 ↘                    ↘
   blacklisted ◄────────
```

- `new` — first seen; no message exchange yet
- `active` — has exchanged at least one message (promoted on first interaction)
- `inactive` — manually marked or no activity for a period
- `blacklisted` — opted out; do not contact

---

### `wablas_messages`

Central ledger of every WhatsApp message (inbound and outbound) processed by this module.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `user_id` | UUID | ❌ | — | FK → `auth.users(id) ON DELETE CASCADE` |
| `contact_id` | UUID | ✅ | `NULL` | FK → `wablas_contacts(id) ON DELETE SET NULL` |
| `phone` | TEXT | ❌ | — | The WhatsApp number (normalised: `62xxxxxxxxxx`) |
| `direction` | TEXT | ❌ | `'outbound'` | `inbound` \| `outbound` |
| `message_text` | TEXT | ❌ | `''` | Text body (empty for media-only messages) |
| `message_type` | TEXT | ❌ | `'text'` | `text` \| `image` \| `document` \| `video` \| `audio` \| `location` \| `list` |
| `media_url` | TEXT | ✅ | `NULL` | Public URL of the media file |
| `media_id` | TEXT | ✅ | `NULL` | Wablas internal media asset ID |
| `caption` | TEXT | ✅ | `NULL` | Caption for media messages |
| `status` | TEXT | ❌ | `'pending'` | `pending` \| `sent` \| `delivered` \| `read` \| `failed` |
| `wablas_message_id` | TEXT | ✅ | `NULL` | **UNIQUE** — Wablas-assigned ID; used for webhook correlation |
| `ref_id` | TEXT | ✅ | `NULL` | Caller-supplied reference (order ID, campaign ID, etc.) |
| `error_message` | TEXT | ✅ | `NULL` | Failure reason from Wablas, or `'__deleted__'` sentinel for soft-deletes |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | — |
| `updated_at` | TIMESTAMPTZ | ❌ | `NOW()` | Auto-maintained by trigger |

**Status lifecycle (outbound):**
```
pending ──► sent ──► delivered ──► read
       ↘ failed
```

**Soft-delete pattern:** Rather than physically deleting rows (which would lose delivery history), the `error_message` column is set to the sentinel string `'__deleted__'`. All read paths filter this out with `.neq('error_message', '__deleted__')`.

---

### `wablas_message_status`

Append-only audit log of every delivery-status transition. Never updated — one INSERT per status change event. Used for time-to-deliver analytics and debugging.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `message_id` | UUID | ❌ | — | FK → `wablas_messages(id) ON DELETE CASCADE` |
| `status` | TEXT | ❌ | — | `sent` \| `delivered` \| `read` \| `failed` |
| `status_timestamp` | TIMESTAMPTZ | ❌ | `NOW()` | When this status change occurred (from Wablas webhook) |
| `error_message` | TEXT | ✅ | `NULL` | Populated for `failed` events |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | When this row was inserted |

No `updated_at` column — this table is immutable after INSERT.

---

### `wablas_schedules`

Messages scheduled for future delivery via the Wablas schedule API.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `user_id` | UUID | ❌ | — | FK → `auth.users(id) ON DELETE CASCADE` |
| `contact_id` | UUID | ✅ | `NULL` | FK → `wablas_contacts(id) ON DELETE SET NULL` |
| `phone` | TEXT | ❌ | — | Recipient phone number |
| `message_text` | TEXT | ❌ | — | Message body |
| `message_type` | TEXT | ❌ | `'text'` | `text` \| `image` \| `document` \| `video` \| `audio` \| `location` |
| `media_url` | TEXT | ✅ | `NULL` | Media file URL (non-text types) |
| `caption` | TEXT | ✅ | `NULL` | Media caption |
| `scheduled_at` | TIMESTAMPTZ | ❌ | — | **UTC** delivery moment |
| `timezone` | TEXT | ❌ | `'Asia/Jakarta'` | IANA timezone the user expressed the time in |
| `status` | TEXT | ❌ | `'new'` | `new` \| `sent` \| `canceled` \| `failed` |
| `wablas_schedule_id` | TEXT | ✅ | `NULL` | ID returned by the Wablas schedule create API |
| `recurring_pattern` | JSONB | ✅ | `NULL` | `NULL` = one-shot. See pattern schema below. |
| `error_message` | TEXT | ✅ | `NULL` | Failure description when `status = 'failed'` |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | — |
| `updated_at` | TIMESTAMPTZ | ❌ | `NOW()` | Auto-maintained by trigger |

**Recurring pattern schema** (when `recurring_pattern` is not NULL):

```json
{
  "type":           "daily | weekly | monthly",
  "interval":       1,
  "daysOfWeek":     [1, 3, 5],
  "dayOfMonth":     15,
  "endDate":        "2025-12-31",
  "maxOccurrences": 10
}
```

---

### `wablas_webhooks`

Raw archive of every webhook payload received from Wablas. Events are written immediately on receipt (`status = 'received'`) and updated to `processed` or `failed` after handling.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `user_id` | UUID | ❌ | — | FK → `auth.users(id) ON DELETE CASCADE` |
| `event_type` | TEXT | ❌ | — | `message.incoming` \| `message.status` \| `device.status` |
| `payload` | JSONB | ❌ | — | Full raw webhook body — never mutated after INSERT |
| `status` | TEXT | ❌ | `'received'` | `received` \| `processed` \| `failed` |
| `error_message` | TEXT | ✅ | `NULL` | Processing failure reason (when `status = 'failed'`) |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | When the event was received |
| `processed_at` | TIMESTAMPTZ | ✅ | `NULL` | When the event was successfully processed |

---

### `wablas_contact_groups`

Named groups of contacts used for bulk messaging campaigns.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `user_id` | UUID | ❌ | — | FK → `auth.users(id) ON DELETE CASCADE` |
| `name` | TEXT | ❌ | — | Group name (unique per user) |
| `description` | TEXT | ✅ | `NULL` | Optional description |
| `member_count` | INTEGER | ❌ | `0` | Denormalised count (maintained by trigger) |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | — |
| `updated_at` | TIMESTAMPTZ | ❌ | `NOW()` | Auto-maintained by trigger |

**Unique constraint:** `uq_wablas_contact_groups_user_name (user_id, name)`

---

### `wablas_contact_group_members`

Many-to-many join between `wablas_contact_groups` and `wablas_contacts`.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `group_id` | UUID | ❌ | — | FK → `wablas_contact_groups(id) ON DELETE CASCADE` |
| `contact_id` | UUID | ❌ | — | FK → `wablas_contacts(id) ON DELETE CASCADE` |
| `added_at` | TIMESTAMPTZ | ❌ | `NOW()` | When the contact was added to the group |

**Unique constraint:** `uq_wablas_group_member (group_id, contact_id)`

**Trigger:** `wablas_group_members_sync_count` — after every INSERT or DELETE, updates `wablas_contact_groups.member_count` by ±1.

---

### `wablas_agents`

Helpdesk agents who can be assigned to handle inbound WhatsApp conversations.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | UUID | ❌ | `gen_random_uuid()` | Primary key |
| `user_id` | UUID | ❌ | — | The Wablas account owner (FK → `auth.users(id)`) |
| `name` | TEXT | ❌ | — | Agent's full name |
| `email` | TEXT | ❌ | — | Email used in the Wablas helpdesk panel (unique per user) |
| `phone` | TEXT | ✅ | `NULL` | Agent's personal WhatsApp number (optional) |
| `status` | TEXT | ❌ | `'active'` | `active` \| `inactive` |
| `assigned_chats` | INTEGER | ❌ | `0` | Denormalised open-chat count |
| `created_at` | TIMESTAMPTZ | ❌ | `NOW()` | — |
| `updated_at` | TIMESTAMPTZ | ❌ | `NOW()` | Auto-maintained by trigger |

---

## Indexes

### `wablas_messages` (hot path — highest query volume)

| Index | Columns | Purpose |
|---|---|---|
| `idx_wablas_messages_user_contact` | `(user_id, contact_id, created_at DESC)` | Conversation view: all messages with a contact |
| `idx_wablas_messages_phone` | `(user_id, phone, created_at DESC)` | Inbox / phone-based conversation lookup |
| `idx_wablas_messages_status` | `(user_id, status, created_at DESC)` | Dashboard filters, retry queues |
| `idx_wablas_messages_wablas_id` | `(wablas_message_id) WHERE NOT NULL` | Webhook correlation (partial — skips null rows) |
| `idx_wablas_messages_ref_id` | `(user_id, ref_id) WHERE NOT NULL` | Idempotency / CRM correlation lookup |

### `wablas_message_status`

| Index | Columns | Purpose |
|---|---|---|
| `idx_wablas_message_status_message` | `(message_id, created_at DESC)` | Fetch status history for a message |

### `wablas_schedules`

| Index | Columns | Purpose |
|---|---|---|
| `idx_wablas_schedules_dispatch` | `(scheduled_at ASC) WHERE status = 'new'` | Background job poll: next pending schedule |
| `idx_wablas_schedules_user_status` | `(user_id, status, scheduled_at DESC)` | User-facing schedule list with status filter |

### `wablas_contacts`

| Index | Columns | Purpose |
|---|---|---|
| `idx_wablas_contacts_user_phone` | `(user_id, phone)` | Primary find-or-create lookup |
| `idx_wablas_contacts_contact_id` | `(contact_id) WHERE NOT NULL` | BKTSalesFunnel CRM link lookup |
| `idx_wablas_contacts_status` | `(user_id, status)` | Filter by lifecycle status |
| `idx_wablas_contacts_last_message` | `(user_id, last_message_at DESC NULLS LAST)` | Most-recently-active contacts list |

### `wablas_webhooks`

| Index | Columns | Purpose |
|---|---|---|
| `idx_wablas_webhooks_unprocessed` | `(created_at ASC) WHERE status = 'received'` | Worker poll: oldest unprocessed event first |
| `idx_wablas_webhooks_user_status` | `(user_id, status, created_at DESC)` | User-scoped audit trail with status filter |

---

## Row Level Security (RLS)

Every table has RLS enabled. The pattern is consistent across all tables:

### Policy pattern

```sql
-- Authenticated users see only their own rows
CREATE POLICY {table}_owner_all ON {table}
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Service role (used by server-side code) bypasses RLS
CREATE POLICY {table}_service_all ON {table}
  FOR ALL
  USING (auth.role() = 'service_role');
```

### Join-table exceptions

Tables without a direct `user_id` column (`wablas_message_status`, `wablas_contact_group_members`) use `EXISTS` sub-queries:

```sql
CREATE POLICY wablas_message_status_owner_select ON wablas_message_status
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM wablas_messages m
      WHERE m.id = wablas_message_status.message_id
        AND m.user_id = auth.uid()
    )
  );
```

### Two Supabase clients

The module uses two distinct clients:

| Client | Created by | RLS | Used for |
|---|---|---|---|
| Anonymous | `createAnonymousClient()` | Enforced | Browser auth flows |
| Service role | `createServiceClient()` | Bypassed | All server-side DB operations in API routes |

The service-role client is used in API routes because the server has already verified the user's identity via `requireAuth()` before making any DB calls.

---

## SQL Examples

### Get all messages for a conversation

```sql
SELECT *
FROM wablas_messages
WHERE user_id = '<your-user-id>'
  AND phone   = '6281234567890'
  AND error_message IS DISTINCT FROM '__deleted__'
ORDER BY created_at DESC
LIMIT 50;
```

### Get delivery status history for a message

```sql
SELECT s.status, s.status_timestamp, s.error_message
FROM wablas_message_status s
JOIN wablas_messages m ON m.id = s.message_id
WHERE m.id      = '<message-uuid>'
  AND m.user_id = '<your-user-id>'
ORDER BY s.status_timestamp ASC;
```

### Today's message summary

```sql
SELECT
  status,
  COUNT(*) AS count
FROM wablas_messages
WHERE user_id    = '<your-user-id>'
  AND created_at >= CURRENT_DATE::TIMESTAMPTZ
  AND error_message IS DISTINCT FROM '__deleted__'
GROUP BY status;
```

### Find upcoming scheduled messages (next 24 hours)

```sql
SELECT *
FROM wablas_schedules
WHERE user_id      = '<your-user-id>'
  AND status       = 'new'
  AND scheduled_at BETWEEN NOW() AND NOW() + INTERVAL '24 hours'
ORDER BY scheduled_at ASC;
```

### Contact statistics

```sql
SELECT
  COUNT(*)                                                    AS total_contacts,
  COUNT(*) FILTER (WHERE status = 'active')                  AS active_contacts,
  COUNT(*) FILTER (WHERE status = 'new')                     AS new_contacts,
  COUNT(*) FILTER (WHERE status = 'inactive')                AS inactive_contacts,
  COUNT(*) FILTER (WHERE status = 'blacklisted')             AS blacklisted_contacts
FROM wablas_contacts
WHERE user_id = '<your-user-id>';
```

### Unprocessed webhook events (worker queue)

```sql
SELECT id, event_type, created_at, payload
FROM wablas_webhooks
WHERE status = 'received'
ORDER BY created_at ASC
LIMIT 10;
```

### Rotate webhook secret

```sql
UPDATE wablas_config
SET webhook_secret = encode(gen_random_bytes(32), 'hex')
WHERE user_id  = '<your-user-id>'
  AND is_active = TRUE
RETURNING webhook_secret;
-- Copy the returned value and paste it into the Wablas dashboard
```

### Purge old webhook events (maintenance)

```sql
DELETE FROM wablas_webhooks
WHERE status     = 'processed'
  AND created_at < NOW() - INTERVAL '90 days';
```
