-- Execute as migration role in a dedicated local database.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ts_app;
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
GRANT SELECT, INSERT, UPDATE ON tracking_links, public_submissions, kpi_targets TO ts_app;
GRANT SELECT, INSERT ON referral_links, commission_rules TO ts_app;
GRANT SELECT, INSERT, UPDATE (earned_at, status, adjustment_vnd, reason, version, confirmed_at, paid_at) ON commission_entries TO ts_app;
