#!/usr/bin/env bash
set -euo pipefail
# Build only. Runtime credentials and migration access are not required here.
unset SUPABASE_STORAGE_SECRET DATABASE_URL MIGRATION_URL SUPABASE_CA OWNER_PASSPHRASE DEPLOY_TARGET
unset CRM_WRAPPING_KEY CRM_LOOKUP_KEY CRM_KEY_ID
export NEXT_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1
npm exec --yes --package=pnpm@12.31.0 -- pnpm install --frozen-lockfile --prod=false
npm exec --yes --package=pnpm@12.31.0 -- pnpm --filter @tsai/api generate
npm exec --yes --package=pnpm@12.31.0 -- pnpm build
node scripts/check-export.mjs
