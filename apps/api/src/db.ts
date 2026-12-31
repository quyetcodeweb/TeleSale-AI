import {
  Global,
  Injectable,
  Module,
  type OnModuleDestroy,
} from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";
import { runtime } from "./config.js";
import { pooler } from "./cloud.js";

export function connect(url: string, ca?: string) {
  const remote = pooler("ts_app").safeParse(url).success;
  const client = new PrismaPg(
    {
      connectionString: url,
      max: remote ? 2 : 4,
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
    if ("RENDER" in this.cfg)
      await this.client
        .$queryRaw`SELECT extensions.postgis_version() FROM telesales.users LIMIT 1`;
    else
      await this.client.$queryRaw`SELECT postgis_version() FROM users LIMIT 1`;
  }
  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
