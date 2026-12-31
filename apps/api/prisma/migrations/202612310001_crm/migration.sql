BEGIN;
-- CreateEnum
CREATE TYPE "ContactChannel" AS ENUM ('CALL', 'CHAT', 'MEETING');

-- CreateEnum
CREATE TYPE "ConsentAction" AS ENUM ('GRANTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('FIELD', 'REFERRAL', 'SOCIAL', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ServiceKind" AS ENUM ('INTERNET', 'TV', 'CAMERA');

-- CreateEnum
CREATE TYPE "LeadStage" AS ENUM ('NEW', 'CONTACTED', 'CONSULTING', 'PENDING_DECISION', 'REGISTERED', 'INSTALLED', 'AFTER_SALES', 'LOST', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('REGISTERED', 'INSTALLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "KnowledgeClass" AS ENUM ('INTERNAL', 'PUBLIC_APPROVED');

-- CreateTable
CREATE TABLE "contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "fixture_name" TEXT NOT NULL,
    "phone_lookup" TEXT,
    "contact_method" "ContactChannel" NOT NULL,
    "tag" TEXT NOT NULL,
    "do_not_contact" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contact_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'CONSULTATION',
    "action" "ConsentAction" NOT NULL,
    "notice_version" TEXT NOT NULL DEFAULT 'M2-v1',
    "channel" "ContactChannel" NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "contact_id" UUID NOT NULL,
    "service_interest" "ServiceKind" NOT NULL,
    "source_type" "LeadSource" NOT NULL,
    "stage" "LeadStage" NOT NULL DEFAULT 'NEW',
    "urgent" BOOLEAN NOT NULL,
    "requested" BOOLEAN NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_stage_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lead_id" UUID NOT NULL,
    "from_stage" "LeadStage",
    "to_stage" "LeadStage" NOT NULL,
    "reason_code" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_stage_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lead_id" UUID NOT NULL,
    "kind" "ContactChannel" NOT NULL,
    "outcome" TEXT NOT NULL,
    "happened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_ups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "lead_id" UUID NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "channel" "ContactChannel" NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "name" TEXT NOT NULL,
    "service_type" "ServiceKind" NOT NULL,
    "description" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "product_id" UUID NOT NULL,
    "price_vnd" INTEGER NOT NULL,
    "setup_fee_vnd" INTEGER NOT NULL,
    "terms" TEXT NOT NULL,
    "region_scope" TEXT NOT NULL,
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_to" TIMESTAMPTZ(3) NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "public_safe" BOOLEAN NOT NULL DEFAULT false,
    "source_url" TEXT NOT NULL,

    CONSTRAINT "offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "title" TEXT NOT NULL,
    "approved_excerpt" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "classification" "KnowledgeClass" NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "valid_until" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "knowledge_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_results" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "lead_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "offer_version" INTEGER NOT NULL,
    "price_vnd" INTEGER NOT NULL,
    "status" "SaleStatus" NOT NULL,
    "registered_at" TIMESTAMPTZ(3) NOT NULL,
    "installed_at" TIMESTAMPTZ(3),

    CONSTRAINT "sales_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contacts_owner_id_created_at_idx" ON "contacts"("owner_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_owner_id_id_key" ON "contacts"("owner_id", "id");

-- CreateIndex
CREATE INDEX "consent_events_owner_id_contact_id_occurred_at_idx" ON "consent_events"("owner_id", "contact_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "consent_events_owner_id_id_key" ON "consent_events"("owner_id", "id");

-- CreateIndex
CREATE INDEX "leads_owner_id_stage_idx" ON "leads"("owner_id", "stage");

-- CreateIndex
CREATE INDEX "leads_owner_id_created_at_idx" ON "leads"("owner_id", "created_at");

-- CreateIndex
CREATE INDEX "leads_owner_id_contact_id_idx" ON "leads"("owner_id", "contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "leads_owner_id_id_key" ON "leads"("owner_id", "id");

-- CreateIndex
CREATE INDEX "lead_stage_events_owner_id_lead_id_occurred_at_idx" ON "lead_stage_events"("owner_id", "lead_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "lead_stage_events_owner_id_id_key" ON "lead_stage_events"("owner_id", "id");

-- CreateIndex
CREATE INDEX "interactions_owner_id_lead_id_happened_at_idx" ON "interactions"("owner_id", "lead_id", "happened_at");

-- CreateIndex
CREATE UNIQUE INDEX "interactions_owner_id_id_key" ON "interactions"("owner_id", "id");

-- CreateIndex
CREATE INDEX "follow_ups_owner_id_status_due_at_idx" ON "follow_ups"("owner_id", "status", "due_at");

-- CreateIndex
CREATE INDEX "follow_ups_owner_id_lead_id_idx" ON "follow_ups"("owner_id", "lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "follow_ups_owner_id_id_key" ON "follow_ups"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "products_owner_id_id_key" ON "products"("owner_id", "id");

-- CreateIndex
CREATE INDEX "offers_owner_id_product_id_idx" ON "offers"("owner_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "offers_owner_id_id_key" ON "offers"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_items_owner_id_id_key" ON "knowledge_items"("owner_id", "id");

-- CreateIndex
CREATE INDEX "sales_results_owner_id_installed_at_idx" ON "sales_results"("owner_id", "installed_at");

-- CreateIndex
CREATE UNIQUE INDEX "sales_results_owner_id_lead_id_key" ON "sales_results"("owner_id", "lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_results_owner_id_id_key" ON "sales_results"("owner_id", "id");

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_owner_id_contact_id_fkey" FOREIGN KEY ("owner_id", "contact_id") REFERENCES "contacts"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_contact_id_fkey" FOREIGN KEY ("owner_id", "contact_id") REFERENCES "contacts"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_stage_events" ADD CONSTRAINT "lead_stage_events_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_stage_events" ADD CONSTRAINT "lead_stage_events_owner_id_lead_id_fkey" FOREIGN KEY ("owner_id", "lead_id") REFERENCES "leads"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interactions" ADD CONSTRAINT "interactions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interactions" ADD CONSTRAINT "interactions_owner_id_lead_id_fkey" FOREIGN KEY ("owner_id", "lead_id") REFERENCES "leads"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_owner_id_lead_id_fkey" FOREIGN KEY ("owner_id", "lead_id") REFERENCES "leads"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_owner_id_product_id_fkey" FOREIGN KEY ("owner_id", "product_id") REFERENCES "products"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_items" ADD CONSTRAINT "knowledge_items_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_results" ADD CONSTRAINT "sales_results_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_results" ADD CONSTRAINT "sales_results_owner_id_lead_id_fkey" FOREIGN KEY ("owner_id", "lead_id") REFERENCES "leads"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_results" ADD CONSTRAINT "sales_results_owner_id_product_id_fkey" FOREIGN KEY ("owner_id", "product_id") REFERENCES "products"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_results" ADD CONSTRAINT "sales_results_owner_id_offer_id_fkey" FOREIGN KEY ("owner_id", "offer_id") REFERENCES "offers"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Synthetic numbers only until a separate privacy review and encrypted storage migration.
ALTER TABLE contacts ADD CONSTRAINT fixture_only CHECK (phone_lookup IS NULL OR phone_lookup ~ '^0000[0-9]{6}$');
CREATE UNIQUE INDEX contacts_number ON contacts(owner_id,phone_lookup) WHERE deleted_at IS NULL AND phone_lookup IS NOT NULL;
CREATE INDEX open_reminders ON follow_ups(owner_id,due_at) WHERE status='OPEN' AND deleted_at IS NULL;
ALTER TABLE follow_ups ADD CONSTRAINT completion_consistent CHECK ((status='DONE')=(completed_at IS NOT NULL));
ALTER TABLE offers ADD CONSTRAINT valid_terms CHECK (price_vnd>=0 AND setup_fee_vnd>=0 AND valid_from<valid_to);
ALTER TABLE contacts ADD CHECK (version>=1);
ALTER TABLE leads ADD CHECK (version>=1);
ALTER TABLE products ADD CHECK (version>=1);
ALTER TABLE offers ADD CHECK (version>=1);
ALTER TABLE knowledge_items ADD CHECK (version>=1);
ALTER TABLE follow_ups ADD CHECK (version>=1);
ALTER TABLE sales_results ADD CHECK (version>=1);
COMMIT;
