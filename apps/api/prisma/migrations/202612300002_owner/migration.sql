BEGIN;
CREATE TYPE "OwnerStatus" AS ENUM ('ACTIVE', 'DISABLED');
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 login_name text NOT NULL UNIQUE,
 password_hash text NOT NULL,
 status "OwnerStatus" NOT NULL DEFAULT 'ACTIVE',
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 updated_at timestamptz(3) NOT NULL
);
CREATE UNIQUE INDEX users_single_owner ON users ((true));

CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 token_digest text NOT NULL UNIQUE,
 expires_at timestamptz(3) NOT NULL,
 revoked_at timestamptz(3),
 created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

CREATE TABLE owner_settings (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
 live_mode boolean NOT NULL DEFAULT false CHECK (NOT live_mode),
 publishing_enabled boolean NOT NULL DEFAULT false CHECK (NOT publishing_enabled),
 ai_daily_limit integer NOT NULL DEFAULT 0 CHECK (ai_daily_limit BETWEEN 0 AND 100),
 retention_days integer CHECK (retention_days > 0),
 map_provider text NOT NULL DEFAULT 'MAPLIBRE' CHECK (map_provider = 'MAPLIBRE'),
 updated_at timestamptz(3) NOT NULL
);

CREATE TABLE audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid,
 action text NOT NULL,
 outcome text NOT NULL,
 request_id uuid NOT NULL,
 occurred_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_actor_id_occurred_at_idx ON audit_events(actor_id,occurred_at);
COMMIT;
