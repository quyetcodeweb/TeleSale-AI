import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";
const html = await readFile(
  new URL("../apps/web/out/index.html", import.meta.url),
  "utf8",
);
assert.ok(/lang="vi"/.test(html) && html.includes("TeleSales AI"));
const root = fileURLToPath(new URL("../apps/web/out/", import.meta.url));
const files = (await readdir(root, { recursive: true })).filter((name) =>
  /\.(?:js|mjs|html|css|json|map|webmanifest|txt|svg)$/i.test(name),
);
assert.ok(
  files.includes("sw.js") &&
    files.some((name) => name.endsWith(".js") && name.includes("_next")),
);
const sensitive =
  /DATABASE_URL|MIGRATION_URL|SUPABASE_STORAGE_SECRET|postgres(?:ql)?:\/\/|sb_secret_[a-zA-Z0-9._-]{16,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\$argon2id\$|tsai\/(?:contact|phone)\/v1/i;
for (const name of files) {
  // Never echo the matching content in CI.
  const content = await readFile(join(root, name), "utf8");
  if (
    sensitive.test(content) ||
    /CRM_(WRAPPING_KEY|LOOKUP_KEY|KEY_ID)/.test(content)
  )
    throw Error("Review exported asset: " + name);
}
console.log("PASS public asset checks", files.length);
