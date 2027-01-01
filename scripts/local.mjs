import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { spawnSync } from "node:child_process";
const [profile, task, ...args] = process.argv.slice(2);
if (!["dev", "test", "restore"].includes(profile))
  throw new Error("Unknown database profile");
const load = (suffix) =>
  parseEnv(readFileSync(".local/" + profile + suffix + ".env", "utf8"));
const commands = {
  migrate: ["migrate", true, false],
  grant: ["grant", true, false],
  owner: ["owner", true, false],
  start: ["start", false, true],
  preview: ["start", false, true],
  iphone: ["start", false, true],
  contracts: ["contracts", false, true],
  integration: ["integration", true, true],
};
if (
  !Object.hasOwn(commands, task) ||
  (task === "integration" && profile !== "test")
)
  throw new Error("Invalid task");
const [script, admin, app] = commands[task];
const env = { ...process.env };
delete env.MIGRATION_URL;
delete env.DATABASE_URL;
delete env.WIFI_PREVIEW;
delete env.LOCAL_CAPTURE_TRIAL;
if (task === "preview" && profile === "dev") env.LOCAL_CAPTURE_TRIAL = "true";
function checked(url) {
  const db = new URL(url);
  if (
    db.protocol !== "postgresql:" ||
    db.pathname !== "/ts_" + profile ||
    !["127.0.0.1", "localhost"].includes(db.hostname) ||
    db.search
  )
    throw new Error("Wrong local database");
  return url;
}
if (admin) env.MIGRATION_URL = checked(load("-migrate").MIGRATION_URL);
if (app) {
  const config = load("");
  for (const name of Object.keys(config))
    if (
      name.endsWith("_ENABLED") ||
      ["APP_ORIGIN", "TLS_CERT", "TLS_KEY"].includes(name)
    )
      env[name] = config[name];
  env.DATABASE_URL = checked(config.DATABASE_URL);
}
if (task === "iphone") {
  if (profile !== "dev") throw Error("Local development only");
  const wifi = parseEnv(readFileSync(".local/iphone.env", "utf8"));
  env.APP_ORIGIN = wifi.APP_ORIGIN;
  env.TLS_CERT = wifi.TLS_CERT;
  env.TLS_KEY = wifi.TLS_KEY;
  env.WIFI_PREVIEW = "true";
}
if (task !== "owner") delete env.OWNER_PASSPHRASE;
if (
  args.length &&
  !(
    task === "owner" &&
    args.length === 1 &&
    ["create", "revoke", "status"].includes(args[0])
  )
)
  throw new Error("Invalid arguments");
const direct = script === "owner" || script === "start";
const entry = task === "owner" ? "dist/owner.js" : "dist/main.js";
const result = spawnSync(
  direct ? process.execPath : "pnpm",
  direct ? [entry, ...args] : ["--filter", "@tsai/api", script, ...args],
  {
    cwd: direct ? "apps/api" : ".",
    stdio: "inherit",
    env,
    shell: false,
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
