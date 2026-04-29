-- Run this BEFORE re-running 20250429_001_wablas_integration.sql
-- to clean up any partially-applied objects.

DROP TABLE IF EXISTS wablas_contact_group_members  CASCADE;
DROP TABLE IF EXISTS wablas_contact_groups          CASCADE;
DROP TABLE IF EXISTS wablas_agents                  CASCADE;
DROP TABLE IF EXISTS wablas_webhooks                CASCADE;
DROP TABLE IF EXISTS wablas_message_status          CASCADE;
DROP TABLE IF EXISTS wablas_schedules               CASCADE;
DROP TABLE IF EXISTS wablas_messages                CASCADE;
DROP TABLE IF EXISTS wablas_contacts                CASCADE;
DROP TABLE IF EXISTS wablas_config                  CASCADE;

DROP FUNCTION IF EXISTS set_updated_at()           CASCADE;
DROP FUNCTION IF EXISTS sync_group_member_count()  CASCADE;
