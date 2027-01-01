-- Execute after Prisma migrate deploy using the same migration role.
BEGIN;
SET LOCAL search_path = telesales,extensions;
REVOKE ALL ON ALL TABLES IN SCHEMA telesales FROM PUBLIC;
DO $grants$
DECLARE api_role text;
BEGIN
 FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=api_role) THEN
    EXECUTE format('REVOKE ALL ON SCHEMA telesales FROM %I',api_role);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA telesales FROM %I',api_role);
  END IF;
 END LOOP;
END
$grants$;
GRANT SELECT ON users TO ts_app;
GRANT SELECT, INSERT, UPDATE ON sessions TO ts_app;
GRANT SELECT, UPDATE (ai_daily_limit, publishing_enabled, updated_at) ON owner_settings TO ts_app;
GRANT INSERT, SELECT ON audit_events TO ts_app;
GRANT SELECT, INSERT, UPDATE ON contacts, leads, follow_ups, products, offers, knowledge_items, sales_results TO ts_app;
GRANT SELECT, INSERT ON consent_events, lead_stage_events, interactions TO ts_app;
GRANT SELECT, INSERT, UPDATE ON territories, households, field_visits TO ts_app;
GRANT SELECT, INSERT ON sync_operations, change_journal TO ts_app;
GRANT USAGE ON SEQUENCE change_journal_seq_seq TO ts_app;
GRANT SELECT, INSERT, UPDATE ON social_accounts, social_groups, campaigns, media_assets, posts, publications, manual_controls, inbox_tasks TO ts_app;
GRANT SELECT, INSERT ON post_versions, post_media, publish_attempts, ai_runs TO ts_app;
GRANT SELECT, INSERT, UPDATE (revoked_at, revocation_reason) ON approvals TO ts_app;
-- Public intake stays disabled on Render. Only the reporting tables need access.
GRANT SELECT, INSERT, UPDATE ON kpi_targets TO ts_app;
GRANT SELECT, INSERT ON commission_rules TO ts_app;
GRANT SELECT, INSERT, UPDATE (earned_at, status, adjustment_vnd, reason, version, confirmed_at, paid_at) ON commission_entries TO ts_app;
COMMIT;
