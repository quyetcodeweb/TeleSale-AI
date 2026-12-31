import { chromium, webkit, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import { parseEnv } from "node:util";
import { createHash, X509Certificate, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { once } from "node:events";
const require = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
const { Client } = require("pg");
const { hash } = require("argon2");
const env = parseEnv(readFileSync(".local/test.env", "utf8"));
const admin = parseEnv(readFileSync(".local/test-migrate.env", "utf8"));
for (const url of [env.DATABASE_URL, admin.MIGRATION_URL]) {
  const db = new URL(url);
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.pathname, "/ts_test");
  assert.equal(db.search, "");
}
const origin = "https://localhost:35443";
const password = randomUUID();
const db = new Client({ connectionString: admin.MIGRATION_URL });
await db.connect();
try {
  const updated = await db.query(
    "UPDATE users SET password_hash=$1 WHERE login_name='fixture'",
    [await hash(password)],
  );
  assert.equal(updated.rowCount, 1, "Run integration first");
} finally {
  await db.end();
}
mkdirSync("test-results", { recursive: true });
const server = spawn(process.execPath, ["dist/main.js"], {
  cwd: "apps/api",
  env: { ...process.env, ...env, APP_ORIGIN: origin },
  stdio: "inherit",
  windowsHide: true,
});
try {
  for (const engine of [chromium, webkit]) {
    const cert = new X509Certificate(readFileSync(".local/dev.crt"));
    const spki = createHash("sha256")
      .update(cert.publicKey.export({ type: "spki", format: "der" }))
      .digest("base64");
    const browser = await engine.launch({
      headless: true,
      args:
        engine === chromium
          ? ["--ignore-certificate-errors-spki-list=" + spki]
          : [],
    });
    try {
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        reducedMotion: "reduce",
        viewport: { width: 1440, height: 960 },
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (
          /Content Security Policy|violates the following|Service Worker/i.test(
            m.text(),
          )
        )
          console.log(m.text().slice(0, 160));
      });
      await context.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin) {
          errors.push("External request");
          return route.abort();
        }
        return route.continue();
      });
      for (let i = 0; i < 25; i++) {
        try {
          await page.goto(origin);
          break;
        } catch {
          if (i === 24 || server.exitCode !== null)
            throw Error("server failed");
          await wait(300);
        }
      }
      const snap = async (name) => {
        await page.evaluate(() => document.fonts.ready);
        await wait(750);
        await page.screenshot({
          path: "test-results/" + engine.name() + "-" + name + ".png",
        });
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      };
      await expect(page.locator("#login")).toBeVisible();
      assert.equal(
        await page
          .locator("form")
          .evaluate((el) => getComputedStyle(el).animationName),
        "none",
      );
      await snap("login");
      await page.setViewportSize({ width: 375, height: 812 });
      await snap("login-phone");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.locator(".help").click();
      await expect(page.locator("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await page.locator("#login").fill("fixture");
      await page.locator("#password").fill(password);
      await page.locator(".submit").click();
      const button = (name) =>
        page
          .getByRole("button", { name, exact: true })
          .filter({ visible: true })
          .first();
      const click = async (name) => button(name).click();
      const dialog = page.locator("dialog");
      const save = async () => {
        await dialog.locator("[type=submit]").click();
        await expect(dialog).toHaveCount(0);
      };
      const code = String(Math.floor(100000 + Math.random() * 899999));
      await click("Thêm");
      await click("Kho kiến thức");
      await click("Thêm gói");
      await dialog.locator("[name=code]").fill(code);
      await save();
      await page
        .locator("section.box")
        .filter({ hasText: "Gói mẫu " + code })
        .getByText("Thêm ưu đãi")
        .click();
      await dialog.locator("[name=price]").fill("10000");
      await dialog.locator("[name=verified]").check();
      await save();
      await click("Khách hàng");
      await click("Thêm khách");
      await dialog.locator("[name=code]").fill(code);
      await dialog.locator("[name=digits]").fill(code);
      await dialog.locator("[name=consent]").check();
      await save();
      await click("Thêm cơ hội");
      await dialog.locator("[name=urgent]").check();
      await save();
      await click("Ghi trao đổi");
      await save();
      await click("Đặt hẹn");
      const when = new Date(Date.now() + 7 * 3600000 - 60000)
        .toISOString()
        .slice(0, 16);
      await dialog.locator("[name=when]").fill(when);
      await save();
      await snap("opportunity-phone");
      await click("Đổi giai đoạn");
      await dialog.locator("select").first().selectOption("REGISTERED");
      await dialog
        .locator("select[name=offer]")
        .selectOption({ label: "Gói mẫu " + code + " · 10.000 ₫ · Mọi vùng" });
      await dialog.locator("[name=verified]").check();
      await save();
      await click("Đổi giai đoạn");
      await dialog.locator("select").first().selectOption("INSTALLED");
      await dialog.locator("[name=verified]").check();
      await save();
      await expect(page.locator(".summary em")).toHaveText("Đã lắp đặt");
      await click("Thêm");
      await click("KPI");
      await expect(page.locator(".percent")).toBeVisible();
      await snap("report-phone");
      await click("Khách hàng");
      await page.getByRole("searchbox").fill(code);
      await snap("crm-phone");
      await click("Hôm nay");
      const meeting = page
        .locator(".meeting")
        .filter({ hasText: "Khách mẫu " + code });
      await expect(meeting).toHaveCount(1);
      await snap("today-phone");
      await page.locator(".switcher button").nth(1).click();
      await page.locator(".switcher button").nth(0).click();
      await page.locator(".switcher button").nth(1).click();
      await expect(meeting).toHaveCount(1);
      await meeting.click();
      await expect(page.locator("dialog")).toBeVisible();
      await page.getByRole("button", { name: "Đóng" }).click();
      await page.reload();
      await expect(meeting).toHaveCount(1);
      for (const width of [390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 960 });
        await snap("today-" + width);
      }
      await context.setOffline(true);
      await expect(page.locator(".meeting")).toHaveCount(0);
      await expect(page.locator("h1")).toHaveText("Đang ngoại tuyến");
      await context.setOffline(false);
      await expect(meeting).toHaveCount(1);
      await meeting.click();
      await click("Xem cơ hội");
      await click("Quay lại");
      await page.getByRole("searchbox").fill(code);
      await page
        .locator(".sale-row")
        .filter({ hasText: "Khách mẫu " + code })
        .first()
        .click();
      await click("Rút đồng ý");
      await dialog.locator("input[name=confirm]").check();
      await save();
      await expect(page.locator("p.blocked")).toBeVisible();
      await click("Hôm nay");
      await expect(meeting).toHaveCount(0);
      await page.locator(".rail .exit").click();
      await page.getByRole("button", { name: "Xác nhận đăng xuất" }).click();
      await expect(page.locator("#login")).toBeVisible();
      await page.reload();
      await expect(page.locator("#login")).toBeVisible();
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        "PASS login, dialog, filters, session, logout and widths",
      );
      const sw = await page.evaluate(async () => {
        if (!("serviceWorker" in navigator)) return false;
        return Promise.race([
          navigator.serviceWorker.ready.then(() => true),
          new Promise((resolve) => setTimeout(() => resolve(false), 3000)),
        ]);
      });

      if (!sw)
        console.log(
          await page.evaluate(() =>
            navigator.serviceWorker
              .register("/sw.js")
              .then(() => "registration ok")
              .catch((e) => e.message),
          ),
        );
      assert.ok(sw, "service worker unavailable");
      const keys = await page.evaluate(async () =>
        (
          await Promise.all(
            (await caches.keys()).map(async (key) =>
              (await (await caches.open(key)).keys()).map(
                (r) => new URL(r.url).pathname,
              ),
            ),
          )
        ).flat(),
      );
      assert.ok(
        keys.includes("/") &&
          keys.every(
            (k) =>
              k === "/" ||
              k.startsWith("/_next/static/") ||
              /^\/[\w-]+\.(svg|png|webmanifest)$/.test(k),
          ),
      );
      await context.setOffline(true);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator("h1")).toHaveText("Đang ngoại tuyến");
      await context.setOffline(false);
      await page.reload();
      await expect(page.locator("#login")).toBeVisible();
      console.log(
        engine.name(),
        "PASS public cache",
        keys.length,
        "offline reload and reconnect",
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  if (server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
}
