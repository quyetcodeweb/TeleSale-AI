-- Execute as migration role in a dedicated local database.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ts_app;
GRANT SELECT ON users TO ts_app;
GRANT SELECT, INSERT, UPDATE ON sessions TO ts_app;
GRANT SELECT, UPDATE (ai_daily_limit, publishing_enabled, updated_at) ON owner_settings TO ts_app;
GRANT INSERT, SELECT ON audit_events TO ts_app;
GRANT SELECT, INSERT, UPDATE ON contacts, leads, follow_ups, products, offers, knowledge_items, sales_results TO ts_app;
GRANT SELECT, INSERT ON consent_events, lead_stage_events, interactions TO ts_app;
