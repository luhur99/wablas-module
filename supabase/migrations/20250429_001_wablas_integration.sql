-- =============================================================================
-- Migration : 20250429_001_wablas_integration.sql
-- Project   : Wablas Integration Module
-- Purpose   : Full schema for WhatsApp Business API integration via Wablas.
--             Designed as a standalone module that will be embedded into
--             BKTSalesFunnel later.  All tables are prefixed `wablas_` to avoid
--             collisions with existing application tables.
--
-- Conventions
-- ───────────
-- • Every table has a UUID primary key using gen_random_uuid() (pg ≥ 13).
-- • Every table that is user-scoped has `user_id UUID NOT NULL REFERENCES
--   auth.users(id) ON DELETE CASCADE` — deleting a Supabase auth user removes
--   all their Wablas data automatically.
-- • `created_at` is set by DEFAULT; `updated_at` is maintained by the shared
--   `set_updated_at()` trigger defined once at the top.
-- • Sensitive credential columns (wablas_token, wablas_secret_key) store values
--   encrypted by the application layer using pgcrypto pgp_sym_encrypt before
--   INSERT/UPDATE, and decrypted with pgp_sym_decrypt on SELECT.  The migration
--   only defines the column type and a reminder comment — actual key management
--   is the responsibility of the application (WABLAS_ENCRYPTION_KEY env var).
-- • Every table enables RLS.  Two policies per table:
--     1. `{table}_owner_all`   — authenticated users access only their own rows
--     2. `{table}_service_all` — service_role bypass for server-side operations
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. EXTENSIONS
-- ---------------------------------------------------------------------------

-- pgcrypto: gen_random_bytes() for webhook_secret generation
--           pgp_sym_encrypt/pgp_sym_decrypt for token encryption (app-side)
CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ---------------------------------------------------------------------------
-- 1. SHARED TRIGGER — set_updated_at()
--    Defined once, applied to every table that has an updated_at column.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;


-- ===========================================================================
-- TABLE: wablas_config
-- ---------------------------------------------------------------------------
-- One row per user storing their Wablas account credentials and webhook
-- configuration.  A single user may have only one active config at a time
-- (enforced by the partial unique index below).
--
-- Encryption note
-- ───────────────
-- `wablas_token` and `wablas_secret_key` must be stored as the base-64
-- output of pgp_sym_encrypt(plaintext, app_secret).  Never write plaintext
-- values into these columns.  Application code should use the helper:
--
--   SELECT encode(
--     pgp_sym_encrypt(token::bytea, current_setting('app.encryption_key')),
--     'base64'
--   ) AS encrypted_token;
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_config (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Owner — cascades to delete all Wablas data when the auth user is removed
  user_id          UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Encrypted Wablas API token (pgcrypto pgp_sym_encrypt, base64-encoded)
  -- Decrypt at app layer: pgp_sym_decrypt(decode(wablas_token,'base64'), key)
  wablas_token     TEXT        NOT NULL,

  -- Encrypted HMAC-SHA256 secret for webhook signature verification
  wablas_secret_key TEXT       NOT NULL,

  -- Public HTTPS URL Wablas will POST webhook events to
  webhook_url      TEXT        NOT NULL,

  -- Auto-generated 64-char hex secret sent as X-Wablas-Signature header.
  -- Regenerate by UPDATE wablas_config SET webhook_secret = encode(extensions.gen_random_bytes(32),'hex')
  webhook_secret   TEXT        NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),

  -- Only one config can be active per user at a time
  -- (enforced by the partial unique index below)
  is_active        BOOLEAN     NOT NULL DEFAULT TRUE,

  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only one active config per user
CREATE UNIQUE INDEX IF NOT EXISTS uidx_wablas_config_user_active
  ON wablas_config (user_id)
  WHERE is_active = TRUE;

CREATE TRIGGER wablas_config_set_updated_at
  BEFORE UPDATE ON wablas_config
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE wablas_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY wablas_config_owner_all ON wablas_config
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY wablas_config_service_all ON wablas_config
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE  wablas_config IS
  'Wablas API credentials and webhook settings per authenticated user. '
  'Token columns contain pgcrypto-encrypted values — never store plaintext.';
COMMENT ON COLUMN wablas_config.wablas_token      IS 'base64(pgp_sym_encrypt(token, app_key))';
COMMENT ON COLUMN wablas_config.wablas_secret_key IS 'base64(pgp_sym_encrypt(secret, app_key))';
COMMENT ON COLUMN wablas_config.webhook_secret    IS '64-char hex HMAC key; auto-generated on INSERT';


-- ===========================================================================
-- TABLE: wablas_contacts
-- ---------------------------------------------------------------------------
-- WhatsApp-specific contact profile per user.  One row per unique (user_id,
-- phone) pair.  The nullable `contact_id` column is a free-form UUID that
-- links this record to the upstream BKTSalesFunnel contacts table — no FK
-- constraint is imposed here because that table lives outside this module.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_contacts (
  id                     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- External contact ID (BKTSalesFunnel contacts.id).  No FK — cross-module link.
  contact_id             UUID,

  -- Phone in E.164-like format without '+': e.g. 6281234567890
  phone                  TEXT        NOT NULL,

  name                   TEXT,

  -- Lifecycle status of this contact from the bot's perspective
  status                 TEXT        NOT NULL DEFAULT 'new'
                           CHECK (status IN ('new', 'active', 'inactive', 'blacklisted')),

  -- Timestamp and direction of the most recent message exchange
  last_message_at        TIMESTAMPTZ,
  last_message_direction TEXT        CHECK (last_message_direction IN ('inbound', 'outbound')),

  -- Arbitrary structured data: tags, custom fields, CRM attributes, etc.
  metadata               JSONB       NOT NULL DEFAULT '{}',

  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Each user's phone book has unique numbers
  CONSTRAINT uq_wablas_contacts_user_phone UNIQUE (user_id, phone)
);

CREATE TRIGGER wablas_contacts_set_updated_at
  BEFORE UPDATE ON wablas_contacts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE wablas_contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY wablas_contacts_owner_all ON wablas_contacts
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY wablas_contacts_service_all ON wablas_contacts
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE  wablas_contacts IS
  'WhatsApp contact profiles scoped per user. '
  'contact_id optionally links to BKTSalesFunnel contacts (no FK — cross-module).';
COMMENT ON COLUMN wablas_contacts.status    IS 'new=just seen, active=engaged, blacklisted=do not contact';
COMMENT ON COLUMN wablas_contacts.metadata  IS 'Freeform JSONB: tags, custom fields, CRM attributes';


-- ===========================================================================
-- TABLE: wablas_messages
-- ---------------------------------------------------------------------------
-- Central ledger of every WhatsApp message sent through or received by the
-- Wablas API.  Covers all media types.  The `wablas_message_id` column is the
-- unique Wablas-assigned ID returned by the send API and included in all
-- subsequent webhook status updates.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_messages (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Optional link to the sender/recipient's wablas_contacts record.
  -- SET NULL on contact delete so we keep the message history.
  contact_id        UUID        REFERENCES wablas_contacts(id) ON DELETE SET NULL,

  -- The WhatsApp number (always stored normalised: 62xxxxxxxxxx)
  phone             TEXT        NOT NULL,

  -- Whether this message was sent by us or received from the contact
  direction         TEXT        NOT NULL DEFAULT 'outbound'
                      CHECK (direction IN ('inbound', 'outbound')),

  -- Plain text body (always populated; empty string for media-only messages)
  message_text      TEXT        NOT NULL DEFAULT '',

  -- Content type determines which media_* columns are populated
  message_type      TEXT        NOT NULL DEFAULT 'text'
                      CHECK (message_type IN (
                        'text', 'image', 'document', 'video',
                        'audio', 'location', 'list'
                      )),

  -- Public URL of the media file (image, document, video, audio)
  media_url         TEXT,

  -- Wablas internal media asset ID (returned on upload endpoints)
  media_id          TEXT,

  -- Caption displayed with media messages
  caption           TEXT,

  -- Current delivery lifecycle status
  status            TEXT        NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'failed')),

  -- Wablas-assigned message ID — used to correlate with status webhooks.
  -- Unique globally (Wablas guarantees uniqueness across accounts).
  wablas_message_id TEXT        UNIQUE,

  -- Caller-supplied reference ID for idempotency or external correlation
  -- (e.g. order ID, campaign ID, CRM ticket ID)
  ref_id            TEXT,

  -- Populated when status = 'failed'; stores the error description from Wablas
  error_message     TEXT,

  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER wablas_messages_set_updated_at
  BEFORE UPDATE ON wablas_messages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE wablas_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY wablas_messages_owner_all ON wablas_messages
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY wablas_messages_service_all ON wablas_messages
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE  wablas_messages IS
  'Central ledger of all WhatsApp messages (inbound & outbound) per user.';
COMMENT ON COLUMN wablas_messages.wablas_message_id IS
  'Wablas-assigned ID — null until the API call succeeds; used for webhook correlation';
COMMENT ON COLUMN wablas_messages.ref_id            IS
  'Caller-supplied external reference (order ID, campaign ID, etc.) for idempotency';
COMMENT ON COLUMN wablas_messages.media_id          IS
  'Wablas internal media asset ID (from upload endpoints); distinct from media_url';


-- ===========================================================================
-- TABLE: wablas_message_status
-- ---------------------------------------------------------------------------
-- Immutable audit log of every delivery-status change for a message.
-- Never updated — one INSERT per status transition.  Allows computing
-- time-to-deliver and failure analytics over time.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_message_status (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Source message; cascade-delete removes history when message is purged
  message_id       UUID        NOT NULL REFERENCES wablas_messages(id) ON DELETE CASCADE,

  -- New status value received in this status-change event
  status           TEXT        NOT NULL
                     CHECK (status IN ('sent', 'delivered', 'read', 'failed')),

  -- Timestamp from the Wablas webhook payload (when the status change occurred)
  status_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Populated for failed events
  error_message    TEXT,

  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()

  -- No updated_at — this table is append-only
);

ALTER TABLE wablas_message_status ENABLE ROW LEVEL SECURITY;

-- Status records are accessed through their parent message; join on user_id
CREATE POLICY wablas_message_status_owner_select ON wablas_message_status
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM wablas_messages m
      WHERE m.id = wablas_message_status.message_id
        AND m.user_id = auth.uid()
    )
  );

CREATE POLICY wablas_message_status_owner_insert ON wablas_message_status
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM wablas_messages m
      WHERE m.id = wablas_message_status.message_id
        AND m.user_id = auth.uid()
    )
  );

CREATE POLICY wablas_message_status_service_all ON wablas_message_status
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE wablas_message_status IS
  'Append-only audit log of delivery-status transitions per message. '
  'One row per status change event received from the Wablas webhook.';


-- ===========================================================================
-- TABLE: wablas_schedules
-- ---------------------------------------------------------------------------
-- Tracks messages that are scheduled for future delivery through Wablas.
-- The `wablas_schedule_id` column mirrors the ID returned by the Wablas
-- schedule API and is used for update/cancel operations.
--
-- The `recurring_pattern` JSONB column, when non-null, encodes a recurrence
-- rule.  Expected shape:
-- {
--   "type":           "daily" | "weekly" | "monthly",
--   "interval":       1,                    -- every N periods
--   "daysOfWeek":     [1, 3, 5],            -- Mon=1 … Sun=7 (weekly only)
--   "dayOfMonth":     15,                   -- monthly only
--   "endDate":        "2025-12-31",         -- stop after this date
--   "maxOccurrences": 10                    -- stop after N sends
-- }
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_schedules (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Optional link to the target contact record
  contact_id         UUID        REFERENCES wablas_contacts(id) ON DELETE SET NULL,

  phone              TEXT        NOT NULL,
  message_text       TEXT        NOT NULL,

  message_type       TEXT        NOT NULL DEFAULT 'text'
                       CHECK (message_type IN (
                         'text', 'image', 'document', 'video', 'audio', 'location'
                       )),

  media_url          TEXT,
  caption            TEXT,

  -- Exact UTC moment of planned delivery (stored as TIMESTAMPTZ for querying)
  scheduled_at       TIMESTAMPTZ NOT NULL,

  -- IANA timezone the user expressed the time in (for display & recurrence)
  timezone           TEXT        NOT NULL DEFAULT 'Asia/Jakarta',

  -- Wablas schedule lifecycle status
  status             TEXT        NOT NULL DEFAULT 'new'
                       CHECK (status IN ('new', 'sent', 'canceled', 'failed')),

  -- ID returned by the Wablas schedule creation endpoint
  wablas_schedule_id TEXT,

  -- NULL = one-shot; non-null = recurring rule (see table comment for schema)
  recurring_pattern  JSONB,

  -- Populated when status = 'failed'
  error_message      TEXT,

  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER wablas_schedules_set_updated_at
  BEFORE UPDATE ON wablas_schedules
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE wablas_schedules ENABLE ROW LEVEL SECURITY;

CREATE POLICY wablas_schedules_owner_all ON wablas_schedules
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY wablas_schedules_service_all ON wablas_schedules
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE  wablas_schedules IS
  'Scheduled messages managed through the Wablas schedule API. '
  'recurring_pattern JSON encodes optional recurrence rules.';
COMMENT ON COLUMN wablas_schedules.recurring_pattern IS
  'NULL = one-shot. Shape: {type, interval, daysOfWeek?, dayOfMonth?, endDate?, maxOccurrences?}';
COMMENT ON COLUMN wablas_schedules.scheduled_at IS
  'UTC delivery moment. timezone stores the user''s local zone for display/recurrence.';


-- ===========================================================================
-- TABLE: wablas_contact_groups
-- ---------------------------------------------------------------------------
-- Named groups of contacts for bulk messaging campaigns.
-- `member_count` is a denormalised counter maintained by triggers (added
-- separately below) to avoid expensive COUNT(*) queries in list views.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_contact_groups (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name         TEXT        NOT NULL,
  description  TEXT,

  -- Denormalised count kept in sync by the trigger below
  member_count INTEGER     NOT NULL DEFAULT 0 CHECK (member_count >= 0),

  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wablas_contact_groups_user_name UNIQUE (user_id, name)
);

CREATE TRIGGER wablas_contact_groups_set_updated_at
  BEFORE UPDATE ON wablas_contact_groups
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE wablas_contact_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY wablas_contact_groups_owner_all ON wablas_contact_groups
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY wablas_contact_groups_service_all ON wablas_contact_groups
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE  wablas_contact_groups IS
  'Named groups of WhatsApp contacts used for bulk messaging campaigns.';
COMMENT ON COLUMN wablas_contact_groups.member_count IS
  'Denormalised count maintained by insert/delete triggers on wablas_contact_group_members.';


-- ===========================================================================
-- TABLE: wablas_contact_group_members
-- ---------------------------------------------------------------------------
-- Many-to-many join between wablas_contact_groups and wablas_contacts.
-- A contact can belong to multiple groups; a group can have many contacts.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_contact_group_members (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

  group_id   UUID        NOT NULL
               REFERENCES wablas_contact_groups(id) ON DELETE CASCADE,

  contact_id UUID        NOT NULL
               REFERENCES wablas_contacts(id) ON DELETE CASCADE,

  added_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wablas_group_member UNIQUE (group_id, contact_id)
);

-- Trigger: keep wablas_contact_groups.member_count in sync

CREATE OR REPLACE FUNCTION sync_group_member_count()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE wablas_contact_groups
    SET    member_count = member_count + 1
    WHERE  id = NEW.group_id;

  ELSIF TG_OP = 'DELETE' THEN
    UPDATE wablas_contact_groups
    SET    member_count = GREATEST(member_count - 1, 0)
    WHERE  id = OLD.group_id;
  END IF;

  RETURN NULL; -- AFTER trigger
END;
$$;

CREATE TRIGGER wablas_group_members_sync_count
  AFTER INSERT OR DELETE ON wablas_contact_group_members
  FOR EACH ROW EXECUTE FUNCTION sync_group_member_count();

ALTER TABLE wablas_contact_group_members ENABLE ROW LEVEL SECURITY;

-- Members are accessed through their parent group; enforce via EXISTS check
CREATE POLICY wablas_group_members_owner_select ON wablas_contact_group_members
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM wablas_contact_groups g
      WHERE g.id = wablas_contact_group_members.group_id
        AND g.user_id = auth.uid()
    )
  );

CREATE POLICY wablas_group_members_owner_insert ON wablas_contact_group_members
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM wablas_contact_groups g
      WHERE g.id = wablas_contact_group_members.group_id
        AND g.user_id = auth.uid()
    )
  );

CREATE POLICY wablas_group_members_owner_delete ON wablas_contact_group_members
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM wablas_contact_groups g
      WHERE g.id = wablas_contact_group_members.group_id
        AND g.user_id = auth.uid()
    )
  );

CREATE POLICY wablas_group_members_service_all ON wablas_contact_group_members
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE wablas_contact_group_members IS
  'Join table: many-to-many between wablas_contact_groups and wablas_contacts. '
  'INSERT/DELETE triggers keep wablas_contact_groups.member_count accurate.';


-- ===========================================================================
-- TABLE: wablas_agents
-- ---------------------------------------------------------------------------
-- Helpdesk agents who can be assigned to handle inbound chat conversations.
-- An "agent" here is a human operator — not a Supabase auth user, though they
-- could share the same email.  `user_id` is the *owner account* that created
-- the agent record.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_agents (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

  -- The Wablas account owner who manages this agent
  user_id        UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  name           TEXT        NOT NULL,

  -- Email used to identify the agent in the Wablas helpdesk panel
  email          TEXT        NOT NULL,

  -- Agent's own WhatsApp number (optional, for system notifications)
  phone          TEXT,

  status         TEXT        NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'inactive')),

  -- Denormalised count of currently open chat assignments
  assigned_chats INTEGER     NOT NULL DEFAULT 0 CHECK (assigned_chats >= 0),

  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Agent email must be unique within an owner account
  CONSTRAINT uq_wablas_agents_user_email UNIQUE (user_id, email)
);

CREATE TRIGGER wablas_agents_set_updated_at
  BEFORE UPDATE ON wablas_agents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE wablas_agents ENABLE ROW LEVEL SECURITY;

CREATE POLICY wablas_agents_owner_all ON wablas_agents
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY wablas_agents_service_all ON wablas_agents
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE  wablas_agents IS
  'Helpdesk agents who handle inbound WhatsApp conversations. '
  'user_id = the account owner; agents are not necessarily Supabase auth users.';
COMMENT ON COLUMN wablas_agents.assigned_chats IS
  'Denormalised open-chat count. Increment on assign, decrement on ticket close.';


-- ===========================================================================
-- TABLE: wablas_webhooks
-- ---------------------------------------------------------------------------
-- Raw event log of every webhook payload received from Wablas.  Events are
-- written here first (status = 'received') and then processed asynchronously.
-- This decouples ingestion latency from processing latency and provides a
-- full audit trail for debugging.
--
-- Payload JSON shape varies by event_type:
--   message.incoming — IncomingMessageWebhook
--   message.status   — MessageStatusWebhook
--   device.status    — DeviceStatusWebhook
-- ===========================================================================

CREATE TABLE IF NOT EXISTS wablas_webhooks (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Logical event type derived from the webhook payload before insertion
  event_type    TEXT        NOT NULL
                  CHECK (event_type IN (
                    'message.incoming',
                    'message.status',
                    'device.status'
                  )),

  -- Full raw webhook payload as received — never mutated after INSERT
  payload       JSONB       NOT NULL,

  -- Processing lifecycle
  status        TEXT        NOT NULL DEFAULT 'received'
                  CHECK (status IN ('received', 'processed', 'failed')),

  -- Populated when status = 'failed'
  error_message TEXT,

  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Timestamp set when a worker successfully processes this event
  processed_at  TIMESTAMPTZ
);

ALTER TABLE wablas_webhooks ENABLE ROW LEVEL SECURITY;

CREATE POLICY wablas_webhooks_owner_all ON wablas_webhooks
  FOR ALL
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY wablas_webhooks_service_all ON wablas_webhooks
  FOR ALL
  USING (auth.role() = 'service_role');

COMMENT ON TABLE  wablas_webhooks IS
  'Append-only raw webhook event log. Events are inserted immediately on receipt '
  '(status=received) and updated to processed/failed after async handling.';
COMMENT ON COLUMN wablas_webhooks.payload       IS 'Full raw JSON body as received from Wablas — never mutated';
COMMENT ON COLUMN wablas_webhooks.processed_at  IS 'NULL until a worker handles this event successfully';


-- ===========================================================================
-- INDEXES
-- ===========================================================================

-- wablas_messages — the primary hot table; needs indexes for all common filters

-- List all messages for a user's contact (conversation view)
CREATE INDEX IF NOT EXISTS idx_wablas_messages_user_contact
  ON wablas_messages (user_id, contact_id, created_at DESC);

-- Filter by phone number (inbox / conversation lookup)
CREATE INDEX IF NOT EXISTS idx_wablas_messages_phone
  ON wablas_messages (user_id, phone, created_at DESC);

-- Filter by delivery status (monitoring dashboard, retry queues)
CREATE INDEX IF NOT EXISTS idx_wablas_messages_status
  ON wablas_messages (user_id, status, created_at DESC);

-- Webhook correlation: look up a local message by Wablas message ID
CREATE INDEX IF NOT EXISTS idx_wablas_messages_wablas_id
  ON wablas_messages (wablas_message_id)
  WHERE wablas_message_id IS NOT NULL;

-- External reference lookup (idempotency / CRM correlation)
CREATE INDEX IF NOT EXISTS idx_wablas_messages_ref_id
  ON wablas_messages (user_id, ref_id)
  WHERE ref_id IS NOT NULL;

-- wablas_message_status — fetched via message_id only
CREATE INDEX IF NOT EXISTS idx_wablas_message_status_message
  ON wablas_message_status (message_id, created_at DESC);

-- wablas_schedules — queue processing and user-facing list

-- Pending schedules due for dispatch (background job query)
CREATE INDEX IF NOT EXISTS idx_wablas_schedules_dispatch
  ON wablas_schedules (scheduled_at ASC)
  WHERE status = 'new';

-- User schedule list filtered by status
CREATE INDEX IF NOT EXISTS idx_wablas_schedules_user_status
  ON wablas_schedules (user_id, status, scheduled_at DESC);

-- wablas_contacts — phone lookups and status filtering

-- Primary lookup: normalise phone → find contact
CREATE INDEX IF NOT EXISTS idx_wablas_contacts_user_phone
  ON wablas_contacts (user_id, phone);

-- External CRM link lookup
CREATE INDEX IF NOT EXISTS idx_wablas_contacts_contact_id
  ON wablas_contacts (contact_id)
  WHERE contact_id IS NOT NULL;

-- Active contacts list
CREATE INDEX IF NOT EXISTS idx_wablas_contacts_status
  ON wablas_contacts (user_id, status);

-- Most recently active contacts (conversation list ordering)
CREATE INDEX IF NOT EXISTS idx_wablas_contacts_last_message
  ON wablas_contacts (user_id, last_message_at DESC NULLS LAST);

-- wablas_contact_group_members — group member lookups
CREATE INDEX IF NOT EXISTS idx_wablas_group_members_group
  ON wablas_contact_group_members (group_id);

CREATE INDEX IF NOT EXISTS idx_wablas_group_members_contact
  ON wablas_contact_group_members (contact_id);

-- wablas_webhooks — background worker queue + audit queries

-- Unprocessed events (worker poll query)
CREATE INDEX IF NOT EXISTS idx_wablas_webhooks_unprocessed
  ON wablas_webhooks (created_at ASC)
  WHERE status = 'received';

-- User-scoped audit trail with status filter
CREATE INDEX IF NOT EXISTS idx_wablas_webhooks_user_status
  ON wablas_webhooks (user_id, status, created_at DESC);

-- wablas_agents — user-scoped agent list
CREATE INDEX IF NOT EXISTS idx_wablas_agents_user_status
  ON wablas_agents (user_id, status);


-- ===========================================================================
-- END OF MIGRATION
-- ===========================================================================
