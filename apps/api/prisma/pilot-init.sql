-- Only for a dedicated, empty, approved pilot project. Execute once as migration role.
BEGIN;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
DO $setup$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
                WHERE e.extname='postgis' AND n.nspname='extensions') THEN
   RAISE EXCEPTION 'Unexpected PostGIS schema. Do not relocate an existing extension.';
 END IF;
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='ts_app') THEN
   RAISE EXCEPTION 'Existing role ts_app. Check project before provisioning.';
 END IF;
END
$setup$;
CREATE SCHEMA telesales;
REVOKE ALL ON SCHEMA telesales FROM PUBLIC;
CREATE ROLE ts_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3;
GRANT USAGE ON SCHEMA extensions,telesales TO ts_app;
ALTER ROLE ts_app SET search_path TO telesales,extensions;
COMMIT;
