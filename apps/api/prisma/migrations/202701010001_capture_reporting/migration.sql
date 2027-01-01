BEGIN;
-- CreateEnum
CREATE TYPE "CaptureStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TrackingChannel" AS ENUM ('LANDING', 'SOCIAL', 'FIELD', 'REFERRAL');

-- CreateEnum
CREATE TYPE "TargetMetric" AS ENUM ('LEADS', 'INSTALLED', 'VISITS', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('ESTIMATED', 'CONFIRMED', 'PAID', 'VOID');

-- AlterEnum
ALTER TYPE "LeadSource" ADD VALUE 'LANDING';

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "tracking_link_id" UUID;

-- CreateTable
CREATE TABLE "tracking_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "public_code" TEXT NOT NULL,
    "channel" "TrackingChannel" NOT NULL,
    "campaign_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "tracking_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "tracking_link_id" UUID NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "referral_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_submissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "request_key" UUID NOT NULL,
    "tracking_link_id" UUID NOT NULL,
    "notice_version" TEXT NOT NULL,
    "status" "CaptureStatus" NOT NULL DEFAULT 'PENDING',
    "fixture_name" TEXT,
    "fixture_phone" TEXT,
    "region" TEXT NOT NULL,
    "service" "ServiceKind" NOT NULL,
    "contact_id" UUID,
    "lead_id" UUID,

    CONSTRAINT "public_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kpi_targets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "month_start" DATE NOT NULL,
    "metric" "TargetMetric" NOT NULL,
    "target_value" INTEGER NOT NULL,

    CONSTRAINT "kpi_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "product_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE NOT NULL,
    "fixed_amount_vnd" INTEGER NOT NULL,
    "qualifying_status" "SaleStatus" NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sales_result_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "rule_snapshot" JSONB NOT NULL,
    "earned_at" TIMESTAMPTZ(3) NOT NULL,
    "amount_vnd" INTEGER NOT NULL,
    "adjustment_vnd" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "status" "CommissionStatus" NOT NULL DEFAULT 'ESTIMATED',
    "confirmed_at" TIMESTAMPTZ(3),
    "paid_at" TIMESTAMPTZ(3),

    CONSTRAINT "commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tracking_links_public_code_key" ON "tracking_links"("public_code");

-- CreateIndex
CREATE UNIQUE INDEX "tracking_links_owner_id_id_key" ON "tracking_links"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "referral_links_tracking_link_id_key" ON "referral_links"("tracking_link_id");

-- CreateIndex
CREATE UNIQUE INDEX "referral_links_owner_id_id_key" ON "referral_links"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "referral_links_owner_id_tracking_link_id_key" ON "referral_links"("owner_id", "tracking_link_id");

-- CreateIndex
CREATE UNIQUE INDEX "public_submissions_request_key_key" ON "public_submissions"("request_key");

-- CreateIndex
CREATE INDEX "public_submissions_owner_id_status_idx" ON "public_submissions"("owner_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "public_submissions_owner_id_id_key" ON "public_submissions"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "kpi_targets_owner_id_id_key" ON "kpi_targets"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "kpi_targets_owner_id_month_start_metric_key" ON "kpi_targets"("owner_id", "month_start", "metric");

-- CreateIndex
CREATE INDEX "commission_rules_owner_id_product_id_qualifying_status_idx" ON "commission_rules"("owner_id", "product_id", "qualifying_status");

-- CreateIndex
CREATE UNIQUE INDEX "commission_rules_owner_id_id_key" ON "commission_rules"("owner_id", "id");

-- CreateIndex
CREATE INDEX "commission_entries_owner_id_earned_at_idx" ON "commission_entries"("owner_id", "earned_at");

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_owner_id_id_key" ON "commission_entries"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_sales_result_id_rule_id_key" ON "commission_entries"("sales_result_id", "rule_id");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_tracking_link_id_fkey" FOREIGN KEY ("owner_id", "tracking_link_id") REFERENCES "tracking_links"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracking_links" ADD CONSTRAINT "tracking_links_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracking_links" ADD CONSTRAINT "tracking_links_owner_id_campaign_id_fkey" FOREIGN KEY ("owner_id", "campaign_id") REFERENCES "campaigns"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_links" ADD CONSTRAINT "referral_links_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_links" ADD CONSTRAINT "referral_links_owner_id_tracking_link_id_fkey" FOREIGN KEY ("owner_id", "tracking_link_id") REFERENCES "tracking_links"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_submissions" ADD CONSTRAINT "public_submissions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_submissions" ADD CONSTRAINT "public_submissions_owner_id_tracking_link_id_fkey" FOREIGN KEY ("owner_id", "tracking_link_id") REFERENCES "tracking_links"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_submissions" ADD CONSTRAINT "public_submissions_owner_id_contact_id_fkey" FOREIGN KEY ("owner_id", "contact_id") REFERENCES "contacts"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_submissions" ADD CONSTRAINT "public_submissions_owner_id_lead_id_fkey" FOREIGN KEY ("owner_id", "lead_id") REFERENCES "leads"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kpi_targets" ADD CONSTRAINT "kpi_targets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_owner_id_product_id_fkey" FOREIGN KEY ("owner_id", "product_id") REFERENCES "products"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_owner_id_sales_result_id_fkey" FOREIGN KEY ("owner_id", "sales_result_id") REFERENCES "sales_results"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_owner_id_rule_id_fkey" FOREIGN KEY ("owner_id", "rule_id") REFERENCES "commission_rules"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Local rehearsal only. A future live intake needs separate encrypted storage.
ALTER TABLE tracking_links ADD CHECK (public_code ~ '^[A-Za-z0-9_-]{24}$');
ALTER TABLE public_submissions ADD CHECK (
 (status='PENDING' AND fixture_phone IS NOT NULL AND fixture_phone ~ '^0000[0-9]{6}$'
 AND fixture_name IS NOT NULL AND fixture_name ~ '^Khách mẫu [0-9]{1,6}$' AND contact_id IS NULL AND lead_id IS NULL)
 OR (status IN ('ACCEPTED','REJECTED') AND fixture_name IS NULL AND fixture_phone IS NULL)
);
ALTER TABLE kpi_targets ADD CHECK (target_value >= 0 AND extract(day FROM month_start)=1);
ALTER TABLE commission_rules ADD CHECK (effective_from <= effective_to AND fixed_amount_vnd >= 0 AND qualifying_status <> 'CANCELLED');
ALTER TABLE commission_entries ADD CHECK (amount_vnd >= 0 AND amount_vnd::bigint+adjustment_vnd BETWEEN 0 AND 2147483647 AND (adjustment_vnd=0 OR length(trim(reason))>0 AND reason IS NOT NULL));
COMMIT;
