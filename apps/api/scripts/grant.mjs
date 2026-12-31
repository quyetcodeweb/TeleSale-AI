import pg from "pg";
import { readFile } from "node:fs/promises";
const url = new URL(process.env.MIGRATION_URL);
if (
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  !/^\/ts_(dev|test|restore)$/.test(url.pathname) ||
  url.search
)
  throw new Error("Local database required");
const client = new pg.Client({ connectionString: url.href });
try {
  await client.connect();
  await client.query(await readFile("prisma/runtime-grants.sql", "utf8"));
} finally {
  await client.end();
}
