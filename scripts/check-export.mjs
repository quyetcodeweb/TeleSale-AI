import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const html = await readFile(
  new URL("../apps/web/out/index.html", import.meta.url),
  "utf8",
);
assert.match(html, /lang="vi"/);
assert.match(html, /TeleSales AI/);
assert.doesNotMatch(html, /DATABASE_URL|postgresql:\/\//i);
