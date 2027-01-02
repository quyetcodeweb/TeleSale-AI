import {
  Global,
  Injectable,
  Module,
  type OnModuleDestroy,
} from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "./generated/prisma/client.js";
import { runtime } from "./config.js";
import { pooler } from "./cloud.js";

// A single read-only probe checks the role in use, without selecting contact data.
// Local bootstrap is allowed before the first account is created.
export async function verifyRuntime(
  client: Pick<Prisma.TransactionClient, "$queryRaw">,
  remote: boolean,
  live: boolean,
  keyId?: string,
) {
  const schema = remote ? "telesales" : "public";
  const owners = remote
    ? Prisma.sql`telesales.users`
    : Prisma.sql`public.users`;
  const settings = remote
    ? Prisma.sql`telesales.owner_settings`
    : Prisma.sql`public.owner_settings`;
  const postgis = remote
    ? Prisma.sql`extensions.postgis_version()`
    : Prisma.sql`public.postgis_version()`;
  const [result] = await client.$queryRaw<{ ready: boolean }[]>`
 WITH required(name,editable) AS (VALUES
 ('sessions', true),('contacts',true),('consent_events',false),('leads',true),
 ('lead_stage_events',false),('interactions',false),('follow_ups',true),
 ('products',true),('offers',true),('knowledge_items',true),('sales_results',true),
 ('audit_events',false),('kpi_targets',true),('commission_rules',false),
 ('commission_entries',false),('posts',true),('publications',true),('approvals',false),
 ('post_versions',false),('social_accounts',true),('inbox_tasks',true),('ai_runs',false)
 ), relations AS (SELECT to_regclass(${schema}::text || '.' || name) AS rel,editable FROM required)
 SELECT ${postgis} IS NOT NULL
 AND NOT EXISTS (SELECT 1 FROM relations WHERE rel IS NULL
 OR NOT has_table_privilege(rel,'SELECT') OR NOT has_table_privilege(rel,'INSERT')
 OR (editable AND NOT has_table_privilege(rel,'UPDATE')))
 AND has_column_privilege(${schema + ".commission_entries"}::text,'status','UPDATE')
 AND has_column_privilege(${schema + ".leads"}::text,'tracking_link_id','SELECT')
 AND ((NOT ${live} AND NOT EXISTS (SELECT 1 FROM ${owners}))
 OR EXISTS (SELECT 1 FROM ${owners} u JOIN ${settings} s ON u.id=s.owner_id
 WHERE u.status='ACTIVE' AND s.live_mode=${live}
 AND (NOT s.live_mode OR (s.crm_approved_at IS NOT NULL AND s.crm_key_id=${keyId ?? null}::text
 AND (s.retention_days IS NULL OR s.retention_days>0)))))
 AS ready`;
  if (result?.ready !== true) throw Error("Runtime unavailable");
}
export function connect(url: string, ca?: string) {
  const remote = pooler("ts_app").safeParse(url).success;
  const client = new PrismaPg(
    {
      connectionString: url,
      // Match the pilot pool budget in local HTTP tests as well.
      max: remote || new URL(url).username === "ts_app" ? 2 : 4,
      connectionTimeoutMillis: remote ? 8000 : 2500,
      ...(remote
        ? {
            ssl: {
              rejectUnauthorized: true,
              ...(ca ? { ca: ca.replaceAll("\\n", "\n") } : {}),
            },
          }
        : {}),
    },
    remote ? { schema: "telesales" } : undefined,
  );
  return new PrismaClient({ adapter: client });
}
@Injectable()
export class Database implements OnModuleDestroy {
  private readonly cfg = runtime();
  readonly client = connect(
    this.cfg.DATABASE_URL,
    "RENDER" in this.cfg ? this.cfg.SUPABASE_CA : undefined,
  );
  async checkReady() {
    await verifyRuntime(
      this.client,
      "RENDER" in this.cfg,
      process.env.LIVE_DATA_ENABLED === "true",
      process.env.CRM_KEY_ID,
    );
  }
  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
