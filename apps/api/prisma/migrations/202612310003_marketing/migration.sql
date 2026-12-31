BEGIN;
-- CreateEnum
CREATE TYPE "SocialPlatform" AS ENUM ('FACEBOOK', 'FACEBOOK_GROUP', 'FACEBOOK_PAGE', 'INSTAGRAM', 'ZALO', 'ZALO_OA', 'TIKTOK');

-- CreateEnum
CREATE TYPE "PublicationState" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'NEEDS_MANUAL_ACTION', 'PUBLISHED', 'CANCELLED', 'UNKNOWN');

-- CreateTable
CREATE TABLE "social_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "platform" "SocialPlatform" NOT NULL,
    "nickname" TEXT NOT NULL,
    "profile_url" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "tone" TEXT NOT NULL,
    "posting_limit" INTEGER NOT NULL,
    "connection_state" TEXT NOT NULL DEFAULT 'MANUAL',
    "capabilities" JSONB NOT NULL,

    CONSTRAINT "social_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "account_id" UUID NOT NULL,
    "group_name" TEXT NOT NULL,
    "group_url" TEXT NOT NULL,
    "rules" TEXT NOT NULL,
    "posting_limit" INTEGER NOT NULL,

    CONSTRAINT "social_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "name" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "object_key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "usage_rights" BOOLEAN NOT NULL,
    "classification" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY',

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "campaign_id" UUID,
    "title" TEXT NOT NULL,
    "genre" TEXT NOT NULL,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "post_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "normalized_content" TEXT NOT NULL,
    "media_manifest" JSONB NOT NULL,
    "fact_snapshot" JSONB NOT NULL,
    "content_hash" TEXT NOT NULL,
    "created_by_kind" TEXT NOT NULL,

    CONSTRAINT "post_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_media" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "post_version_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "post_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "post_version_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "group_id" UUID,
    "planned_at" TIMESTAMPTZ(3),
    "mode" TEXT NOT NULL DEFAULT 'MANUAL',
    "state" "PublicationState" NOT NULL DEFAULT 'DRAFT',
    "confirmed_at" TIMESTAMPTZ(3),
    "confirmation_source" TEXT,
    "external_url" TEXT,

    CONSTRAINT "publications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publication_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "version_hash" TEXT NOT NULL,
    "approval_digest" TEXT NOT NULL,
    "approved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revocation_reason" TEXT,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publish_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publication_id" UUID NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "state" TEXT NOT NULL,
    "operation_id" UUID NOT NULL,

    CONSTRAINT "publish_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purpose" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "input_class" TEXT NOT NULL,
    "duration_ms" INTEGER NOT NULL,

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_controls" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "manual_controls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "account_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',

    CONSTRAINT "inbox_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "social_accounts_owner_id_id_key" ON "social_accounts"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "social_groups_owner_id_id_key" ON "social_groups"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "campaigns_owner_id_id_key" ON "campaigns"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_object_key_key" ON "media_assets"("object_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_owner_id_id_key" ON "media_assets"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "posts_owner_id_id_key" ON "posts"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "post_versions_post_id_version_no_key" ON "post_versions"("post_id", "version_no");

-- CreateIndex
CREATE UNIQUE INDEX "post_versions_owner_id_id_key" ON "post_versions"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "post_media_post_version_id_media_asset_id_key" ON "post_media"("post_version_id", "media_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "post_media_owner_id_id_key" ON "post_media"("owner_id", "id");

-- CreateIndex
CREATE INDEX "publications_owner_id_state_planned_at_idx" ON "publications"("owner_id", "state", "planned_at");

-- CreateIndex
CREATE UNIQUE INDEX "publications_owner_id_id_key" ON "publications"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "approvals_owner_id_id_key" ON "approvals"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "publish_attempts_publication_id_operation_id_key" ON "publish_attempts"("publication_id", "operation_id");

-- CreateIndex
CREATE UNIQUE INDEX "publish_attempts_publication_id_attempt_no_key" ON "publish_attempts"("publication_id", "attempt_no");

-- CreateIndex
CREATE UNIQUE INDEX "publish_attempts_owner_id_id_key" ON "publish_attempts"("owner_id", "id");

-- CreateIndex
CREATE INDEX "ai_runs_owner_id_created_at_idx" ON "ai_runs"("owner_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_runs_owner_id_id_key" ON "ai_runs"("owner_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "manual_controls_owner_id_key" ON "manual_controls"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "manual_controls_owner_id_id_key" ON "manual_controls"("owner_id", "id");

-- CreateIndex
CREATE INDEX "inbox_tasks_owner_id_status_due_at_idx" ON "inbox_tasks"("owner_id", "status", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_tasks_owner_id_id_key" ON "inbox_tasks"("owner_id", "id");

-- AddForeignKey
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_groups" ADD CONSTRAINT "social_groups_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_groups" ADD CONSTRAINT "social_groups_owner_id_account_id_fkey" FOREIGN KEY ("owner_id", "account_id") REFERENCES "social_accounts"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_owner_id_campaign_id_fkey" FOREIGN KEY ("owner_id", "campaign_id") REFERENCES "campaigns"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_versions" ADD CONSTRAINT "post_versions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_versions" ADD CONSTRAINT "post_versions_owner_id_post_id_fkey" FOREIGN KEY ("owner_id", "post_id") REFERENCES "posts"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_media" ADD CONSTRAINT "post_media_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_media" ADD CONSTRAINT "post_media_owner_id_post_version_id_fkey" FOREIGN KEY ("owner_id", "post_version_id") REFERENCES "post_versions"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_media" ADD CONSTRAINT "post_media_owner_id_media_asset_id_fkey" FOREIGN KEY ("owner_id", "media_asset_id") REFERENCES "media_assets"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publications" ADD CONSTRAINT "publications_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publications" ADD CONSTRAINT "publications_owner_id_post_version_id_fkey" FOREIGN KEY ("owner_id", "post_version_id") REFERENCES "post_versions"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publications" ADD CONSTRAINT "publications_owner_id_account_id_fkey" FOREIGN KEY ("owner_id", "account_id") REFERENCES "social_accounts"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publications" ADD CONSTRAINT "publications_owner_id_group_id_fkey" FOREIGN KEY ("owner_id", "group_id") REFERENCES "social_groups"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_owner_id_publication_id_fkey" FOREIGN KEY ("owner_id", "publication_id") REFERENCES "publications"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publish_attempts" ADD CONSTRAINT "publish_attempts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publish_attempts" ADD CONSTRAINT "publish_attempts_owner_id_publication_id_fkey" FOREIGN KEY ("owner_id", "publication_id") REFERENCES "publications"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_controls" ADD CONSTRAINT "manual_controls_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_tasks" ADD CONSTRAINT "inbox_tasks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_tasks" ADD CONSTRAINT "inbox_tasks_owner_id_account_id_fkey" FOREIGN KEY ("owner_id", "account_id") REFERENCES "social_accounts"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_tasks" ADD CONSTRAINT "inbox_tasks_owner_id_lead_id_fkey" FOREIGN KEY ("owner_id", "lead_id") REFERENCES "leads"("owner_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX active_group_url ON social_groups(owner_id, group_url) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX active_approval ON approvals(publication_id) WHERE revoked_at IS NULL;
ALTER TABLE campaigns ADD CHECK (end_at > start_at);
ALTER TABLE social_accounts ADD CHECK (posting_limit BETWEEN 1 AND 2 AND connection_state='MANUAL');
ALTER TABLE social_groups ADD CHECK (posting_limit BETWEEN 1 AND 2);
ALTER TABLE media_assets ADD CHECK (bytes BETWEEN 1 AND 1048576 AND mime='image/webp');
ALTER TABLE publications ADD CHECK (mode='MANUAL' AND (state <> 'PUBLISHED' OR (confirmed_at IS NOT NULL AND confirmation_source='OWNER')));
ALTER TABLE approvals ADD CHECK (expires_at>approved_at AND reviewer_id=owner_id);
COMMIT;
