// Windows fixture drill only. Nothing from dev or a remote database is accepted.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { parseEnv } from "node:util";
import { resolve } from "node:path";

assert.equal(process.platform, "win32");
function database(profile) {
  assert.ok(["test", "restore"].includes(profile));
  const db = new URL(
    parseEnv(readFileSync(".local/" + profile + "-migrate.env", "utf8"))
      .MIGRATION_URL,
  );
  assert.ok(
    db.protocol === "postgresql:" &&
      ["127.0.0.1", "localhost"].includes(db.hostname) &&
      db.port === "55483" &&
      !db.search &&
      db.pathname === "/ts_" + profile,
  );
  return {
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.PATH,
    PGHOST: "127.0.0.1",
    PGPORT: db.port,
    PGDATABASE: db.pathname.slice(1),
    PGUSER: decodeURIComponent(db.username),
    PGPASSWORD: decodeURIComponent(db.password),
    PGCLIENTENCODING: "UTF8",
    PGCONNECT_TIMEOUT: "5",
  };
}
function run(exe, args, input, env) {
  const r = spawnSync(exe, args, {
    env,
    input,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    timeout: 60000,
  });
  if (r.status !== 0)
    throw Error(
      "Fixture drill failed in " +
        exe +
        " " +
        (r.stderr?.toString().match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1] ?? "") +
        " (database details suppressed)",
    );
  return r.stdout;
}
function pg(name, profile, args, input) {
  return run(
    resolve(".tools/pgsql/bin", name + ".exe"),
    args,
    input,
    database(profile),
  );
}
function sql(profile, input) {
  return pg(
    "psql",
    profile,
    ["-XqAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"],
    input,
  )
    .toString()
    .trim();
}
const checks =
  "SELECT (SELECT count(*) FROM contacts),(SELECT count(*) FROM leads),(SELECT count(*) FROM consent_events),(SELECT count(*) FROM field_visits),(SELECT count(*) FROM audit_events),(SELECT count(*) FROM media_assets),(SELECT count(*) FROM tracking_links),(SELECT count(*) FROM public_submissions),(SELECT count(*) FROM referral_links),(SELECT count(*) FROM kpi_targets),(SELECT count(*) FROM commission_rules),(SELECT count(*) FROM commission_entries),(SELECT count(*) FROM owner_settings WHERE NOT live_mode AND NOT publishing_enabled);";
assert.equal(
  sql("test", "SELECT count(*) FROM users WHERE login_name='fixture'"),
  "1",
);
assert.equal(
  sql("restore", "SELECT count(*) FROM pg_extension WHERE extname='postgis'"),
  "1",
);
const before = sql("test", checks);
assert.ok(Number(before.split("|")[0]) > 0 && before.endsWith("|1"));
const archive = pg("pg_dump", "test", [
  "-Fc",
  "--no-owner",
  "--no-acl",
  "-n",
  "public",
  "-T",
  "public.spatial_ref_sys",
]);
// The only file written by the drill is encrypted under the current Windows user.
const key = randomBytes(8).toString("hex");
const path = ".local/test-" + key + ".dump.dpapi";
const protect = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "$raw=[Convert]::FromBase64String([Console]::In.ReadToEnd())",
  "$sealed=[Security.Cryptography.ProtectedData]::Protect($raw,$null,'CurrentUser')",
  "$stream=[IO.File]::Open('" + path + "','CreateNew','Write','None')",
  "try{$stream.Write($sealed,0,$sealed.Length)}finally{$stream.Dispose()}",
  "$bytes=[IO.File]::ReadAllBytes('" + path + "')",
  "$plain=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,'CurrentUser')",
  "[Console]::Write([Convert]::ToBase64String($plain))",
].join(";");
const opened = Buffer.from(
  run(
    resolve(
      process.env.SystemRoot,
      "System32/WindowsPowerShell/v1.0/powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-Command", protect],
    archive.toString("base64"),
    process.env,
  ).toString(),
  "base64",
);
assert.ok(opened.equals(archive));
const schema = "restore_" + key;
const base = "apps/api/prisma/migrations";
const versions = readdirSync(base)
  .filter((name) => /^\d+_/.test(name))
  .sort();
assert.equal(versions.length, 9);
const ddl = versions
  .slice(1)
  .map((name) => {
    const text = readFileSync(
      base + "/" + name + "/migration.sql",
      "utf8",
    ).trim();
    assert.ok(text.startsWith("BEGIN;") && text.endsWith("COMMIT;"));
    return text.slice(6, -7);
  })
  .join("\n");
// Replay only application data in an isolated schema with the same constraints.
const dump = pg(
  "pg_restore",
  "restore",
  ["--data-only", "--no-owner", "--no-acl", "-f", "-"],
  opened,
).toString();

const copies = [
  ...dump.matchAll(
    /^COPY public\.([a-z_]+) [^\n]+ FROM stdin;\r?\n[\s\S]*?^\\\.\r?$/gm,
  ),
];
const tables = copies.filter((m) => m[1] !== "_prisma_migrations");
assert.equal(new Set(tables.map((m) => m[1])).size, 38);
// Full archives restore FKs after data. The drill deliberately keeps FKs on.
const order =
  "users sessions owner_settings audit_events territories households field_visits sync_operations change_journal contacts consent_events campaigns tracking_links referral_links leads public_submissions kpi_targets lead_stage_events interactions follow_ups products offers knowledge_items sales_results commission_rules commission_entries social_accounts social_groups media_assets posts post_versions post_media publications approvals publish_attempts ai_runs manual_controls inbox_tasks".split(
    " ",
  );
assert.ok(tables.every((m) => order.includes(m[1])));
tables.sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]));
const data = tables
  .map((m) => m[0].replace(/^COPY public\./, "COPY " + schema + "."))
  .join("\n");
const result = sql(
  "restore",
  [
    "BEGIN;",
    "CREATE SCHEMA " + schema + ";",
    "SET LOCAL search_path=" + schema + ",public;",
    ddl,
    data,
    "SELECT setval('change_journal_seq_seq',coalesce(max(seq),1),count(*)>0) FROM change_journal;",
    checks,
    "ROLLBACK;",
    "SELECT to_regnamespace('" + schema + "') IS NULL;",
  ].join("\n"),
);
assert.ok(result.replaceAll("\r", "").endsWith(before + "\nt"));
console.log(
  "PASS DPAPI, 38 application tables, counts matched, rollback verified",
  path,
);
