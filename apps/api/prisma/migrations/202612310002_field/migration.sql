BEGIN;
-- The isolated pilot keeps PostGIS in extensions, local PostGIS lives in public.
DO $path$
BEGIN
  PERFORM set_config('search_path', format('%I,%I', current_schema(),
    (SELECT nspname FROM pg_extension JOIN pg_namespace ON extnamespace=pg_namespace.oid WHERE extname='postgis')), true);
END $path$;
-- CreateEnum
CREATE TYPE "VisitOutcome" AS ENUM ('NOT_REACHED', 'NO_ANSWER', 'NO_INTEREST', 'INTERESTED', 'FOLLOW_UP', 'EXISTING_CUSTOMER');

-- CreateEnum
CREATE TYPE "PositionSource" AS ENUM ('GPS', 'MANUAL');

-- CreateEnum
CREATE TYPE "FieldEntity" AS ENUM ('TERRITORY', 'HOUSEHOLD', 'VISIT');

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "field_visit_id" UUID;

-- CreateTable
CREATE TABLE "territories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "name" TEXT NOT NULL,
    "boundary" geometry(MultiPolygon,4326),

    CONSTRAINT "territories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "households" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "territory_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "point" geography(Point,4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng,lat),4326)::geography) STORED,
    "accuracy_m" DOUBLE PRECISION,
    "position_source" "PositionSource" NOT NULL,

    CONSTRAINT "households_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_visits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "household_id" UUID NOT NULL,
    "visited_at" TIMESTAMPTZ(3) NOT NULL,
    "outcome" "VisitOutcome" NOT NULL,
    "provider_self_reported" TEXT NOT NULL,
    "interests" "ServiceKind"[],
    "fixture_note" TEXT NOT NULL,
    "appointment_at" TIMESTAMPTZ(3),

    CONSTRAINT "field_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_operations" (
    "owner_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_operations_pkey" PRIMARY KEY ("owner_id","device_id","operation_id")
);

-- CreateTable
CREATE TABLE "change_journal" (
    "seq" BIGSERIAL NOT NULL,
    "owner_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "entity_type" "FieldEntity" NOT NULL,
    "version" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "change_journal_pkey" PRIMARY KEY ("seq")
);

-- CreateIndex
CREATE UNIQUE INDEX "territories_owner_id_id_key" ON "territories"("owner_id", "id");

-- CreateIndex
CREATE INDEX "households_owner_id_territory_id_idx" ON "households"("owner_id", "territory_id");

-- CreateIndex
CREATE UNIQUE INDEX "households_owner_id_id_key" ON "households"("owner_id", "id");

-- CreateIndex
CREATE INDEX "field_visits_owner_id_visited_at_idx" ON "field_visits"("owner_id", "visited_at");

-- CreateIndex
CREATE INDEX "field_visits_owner_id_household_id_visited_at_idx" ON "field_visits"("owner_id", "household_id", "visited_at");

-- CreateIndex
CREATE UNIQUE INDEX "field_visits_owner_id_id_key" ON "field_visits"("owner_id", "id");

-- CreateIndex
CREATE INDEX "change_journal_owner_id_seq_idx" ON "change_journal"("owner_id", "seq");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_field_visit_id_fkey" FOREIGN KEY ("owner_id", "field_visit_id") REFERENCES "field_visits"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "households" ADD CONSTRAINT "households_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "households" ADD CONSTRAINT "households_owner_id_territory_id_fkey" FOREIGN KEY ("owner_id", "territory_id") REFERENCES "territories"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_owner_id_household_id_fkey" FOREIGN KEY ("owner_id", "household_id") REFERENCES "households"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_journal" ADD CONSTRAINT "change_journal_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE households ADD CHECK (lat BETWEEN 10.76 AND 10.80 AND lng BETWEEN 106.68 AND 106.72 AND version>0);
ALTER TABLE territories ADD CHECK (version>0);
ALTER TABLE field_visits ADD CHECK (version>0 AND (appointment_at IS NULL OR appointment_at>=visited_at));
CREATE INDEX households_point_idx ON households USING GIST (point);
CREATE INDEX territories_boundary_idx ON territories USING GIST (boundary);
CREATE UNIQUE INDEX territories_name_idx ON territories(owner_id,name) WHERE deleted_at IS NULL;
COMMIT;
