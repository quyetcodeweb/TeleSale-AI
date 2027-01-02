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
const privateTrial = process.argv.includes("--crm");
const db = new Client({ connectionString: admin.MIGRATION_URL });
await db.connect();
try {
  const updated = await db.query(
    "UPDATE users SET password_hash=$1 WHERE login_name='fixture'",
    [await hash(password)],
  );
  assert.equal(updated.rowCount, 1, "Run integration first");
  // Retire fixtures left by an interrupted run before generating a fresh test key.
  if (privateTrial)
    await db.query(
      "UPDATE contacts SET retire_at=now() WHERE deleted_at IS NULL AND identity_box->>'keyId'='qa' AND owner_id=(SELECT id FROM users WHERE login_name='fixture')",
    );
} finally {
  await db.end();
}
mkdirSync("test-results", { recursive: true });
for (const engine of process.argv.includes("--webkit")
  ? [webkit]
  : [chromium, webkit]) {
  const server = spawn(
    process.execPath,
    [privateTrial ? "../../scripts/fixture-crm.mjs" : "dist/main.js"],
    {
      cwd: "apps/api",
      env: { ...process.env, ...env, APP_ORIGIN: origin },
      stdio: "inherit",
      windowsHide: true,
    },
  );
  try {
    const started = Date.now();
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
        serviceWorkers: privateTrial ? "block" : "allow",
        ignoreHTTPSErrors: true,
        reducedMotion: "reduce",
        viewport: { width: 1440, height: 960 },
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on("response", (r) => {
        if ([400, 403, 409, 429].includes(r.status()) || r.status() >= 500) {
          const reason =
            r.status() + " " + new URL(r.url()).pathname.split("/")[3];
          console.log(engine.name(), "API error", reason);
          if (r.status() === 429 || r.status() >= 500) errors.push(reason);
        }
      });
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
        if (
          /-33\.123456|77\.654321/.test(
            route.request().url() + (route.request().postData() ?? ""),
          )
        )
          errors.push("GPS sent");
        if (new URL(route.request().url()).origin !== origin) {
          // Abort even expected map tiles and street metadata during the trial.
          if (
            !privateTrial ||
            route.request().method() !== "GET" ||
            route.request().postData() !== null ||
            (route.request().url() !== "https://tiles.openfreemap.org/planet" &&
              !/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(
                route.request().url(),
              ))
          )
            errors.push(
              "Unexpected external request " +
                new URL(route.request().url()).origin +
                " " +
                route.request().resourceType(),
            );
          return route.abort();
        }
        return route.continue();
      });
      for (let i = 0; i < 25; i++) {
        try {
          await page.goto(privateTrial ? origin : origin + "/?field-trial=1");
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
      if (privateTrial) {
        await expect(page.locator(".sample")).toHaveText("Đã kết nối");
        await click("Khách hàng");
        await click("Thêm khách");
        const field = (name) => dialog.locator('[name="' + name + '"]');
        await field("name").fill("Liên hệ kiểm thử");
        await field("phone").fill("0300000000");
        await field("address").fill("QA");
        await click("Chọn vị trí trên bản đồ");
        await page.getByText("Nhập tọa độ thủ công").click();
        await page.getByPlaceholder("Vĩ độ, kinh độ").fill("16.3,106.2");
        await click("Đặt ghim");
        await expect(field("locate")).toHaveCount(0);
        await page.getByLabel("Khảo sát và kế hoạch ghé").check();
        await field("provider").selectOption("VNPT");
        await field("using-CAMERA").check();
        await field("potential").selectOption("YES");
        await field("visitOn").fill("2027-03-08");
        await expect(field("consent")).not.toBeChecked();
        await save();
        await expect(button("Sửa hồ sơ")).toBeEnabled();
        await page.reload();
        await click("Bản đồ");
        await expect(page.locator(".atlas-list .sale-row")).toHaveCount(1);
        const search = page.getByLabel("Tìm ghim theo tên");
        await search.fill("khong tim thay");
        await expect(page.locator(".atlas-list .sale-row")).toHaveCount(0);
        await search.fill("lien he kiem thu");
        await expect(page.locator(".atlas-list .sale-row")).toHaveCount(1);
        await click("Xem tất cả ghim đang lọc");
        await click("Đến ghim");
        await click("Sửa kế hoạch");
        await expect(field("provider")).toHaveValue("VNPT");
        await expect(field("using-CAMERA")).toBeChecked();
        await expect(field("potential")).toHaveValue("YES");
        await expect(field("visitOn")).toHaveValue("2027-03-08");
        await expect(field("address")).toHaveValue("QA");
        await click("Đóng");
        await click("Hồ sơ");
        await expect(
          page.getByText(/Hồ sơ riêng · Chưa cho phép liên hệ/),
        ).toBeVisible();
        await click("Ghi nhận đồng ý mới");
        await field("confirm").check();
        await save();
        await click("Rút đồng ý");
        await field("confirm").check();
        await save();
        await expect(button("Ghi nhận đồng ý mới")).toBeVisible();
        await click("Bản đồ");
        await expect(page.getByText(/Chọn vị trí và thêm khách/)).toBeVisible();
        await expect(page.locator(".atlas-list .sale-row")).toHaveCount(0);
        await click("Khách hàng");
        await page
          .getByText("Liên hệ kiểm thử", { exact: true })
          .first()
          .click();
        await click("Xóa");
        await save();
        await expect(
          page.getByText("Liên hệ kiểm thử", { exact: true }),
        ).toHaveCount(0);
        assert.deepEqual(errors, []);
        console.log(
          engine.name(),
          "PASS encrypted CRM browser, saved pin, survey, consent withdrawal, removal",
        );
        continue;
      }
      await expect(page.locator(".sample")).toHaveText("Dữ liệu mẫu");
      if (process.argv.includes("--m7")) {
        await click("Thêm");
        await click("Tư vấn");
        await click("Khách ngại giá");
        await click("Soạn lời tư vấn");
        await expect(page.getByText(/Thiếu giá/)).toBeVisible();
        const options = page.getByLabel("Ưu đãi làm căn cứ");
        await expect
          .poll(() => options.locator("option").count())
          .toBeGreaterThan(1);
        await options.selectOption({ index: 1 });
        await click("Soạn lời tư vấn");
        await expect(page.locator(".coach-source")).toBeVisible();
        await expect(page.locator(".coach textarea")).toHaveValue(
          /kiểm tra hạ tầng/,
        );
        await snap("m7-advice");
        await page.evaluate(() => {
          Object.defineProperty(window, "Notification", {
            value: {
              permission: "default",
              requestPermission: async () => "denied",
            },
            configurable: true,
          });
          Object.defineProperty(window, "PushManager", {
            value: {},
            configurable: true,
          });
        });
        await page.getByLabel("Tài khoản").click();
        await click("Kiểm tra quyền thông báo");
        await expect(dialog).toContainText("Quyền đã bị từ chối");
        await click("Đóng");
      }
      if (process.argv.includes("--m6")) {
        await click("Thêm");
        await click("Landing / QR");
        await click("Tạo mã QR");
        await click("Tạo liên kết");
        await expect
          .poll(() =>
            page.locator(".qr-view img").evaluate((el) => el.naturalWidth),
          )
          .toBeGreaterThan(0);
        const url = await page
          .getByText("Mở trang tư vấn")
          .getAttribute("href");
        assert.equal(new URL(url).origin, origin);
        await snap("m6-qr");
        const visitor = await browser.newContext({
          ignoreHTTPSErrors: true,
          serviceWorkers: "block",
          viewport: { width: 375, height: 812 },
        });
        await visitor.route("**/*", (route) => {
          if (new URL(route.request().url()).origin === origin)
            return route.continue();
          errors.push("external landing request");
          return route.abort();
        });
        const landing = await visitor.newPage();
        landing.setDefaultTimeout(7000);
        await landing.goto(url);
        await landing.locator("[name=name]").fill("Khách mẫu " + code);
        await landing.locator("[name=phone]").fill("0000" + code);
        await landing.locator("[name=region]").selectOption("NORTH");
        await landing.locator("[name=consent]").check();
        await landing.screenshot({
          path: "test-results/" + engine.name() + "-m6-landing.png",
          fullPage: true,
        });
        assert.ok(
          await landing.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await landing.getByText("Gửi yêu cầu").click();
        await expect(landing.getByText("Đã nhận yêu cầu")).toBeVisible();
        await visitor.close();
        await click("Đóng");
        await click("Cập nhật yêu cầu");
        await page.getByText(/Chờ duyệt ·/).click();
        const row = page
          .locator("section.summary")
          .filter({ hasText: "0000" + code });
        const reviewed = page.waitForResponse(
          (res) =>
            res.url().includes("/submissions/") &&
            res.request().method() === "PATCH",
          { timeout: 9000 },
        );
        await row.getByText("Nhận tư vấn").click();
        assert.equal((await reviewed).status(), 200);
        await page.goto(origin);
        await click("Thêm");
        await click("KPI");
        const download = page.waitForEvent("download");
        await click("Xuất báo cáo Excel");
        assert.equal(
          readFileSync(await (await download).path())
            .subarray(0, 2)
            .toString(),
          "PK",
        );
        await click("Mục tiêu & hoa hồng");
        await page.locator(".m6-targets button").first().click();
        await page.locator("input[name=target]").fill("49");
        await save();
        await expect(page.locator(".m6-targets")).toContainText("49");
        await snap("m6-targets");
        assert.deepEqual(errors, []);
        console.log(
          engine.name(),
          "PASS M6 QR, consent, review, Excel and targets",
        );
        continue;
      }
      // Isolate the mock from the installed PWA so WebKit routes the API calls.
      // No private contact is submitted and no server flag is changed.
      const isolated = await browser.newContext({
        serviceWorkers: "block",
        ignoreHTTPSErrors: true,
        reducedMotion: "reduce",
      });
      await isolated.addCookies(await context.cookies(origin));
      await isolated.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort(),
      );
      const preview = await isolated.newPage();
      const ready = Promise.withResolvers();
      await preview.route("**/api/v1/dashboard", async (route) => {
        await ready.promise;
        await route.fulfill({
          json: {
            privateCrm: true,
            crmRetentionDays: null,
            leads: 0,
            visits: 0,
            pending: 0,
            appointments: [],
          },
        });
      });
      await preview.route(/\/api\/v1\/(contacts|leads)\?/, (route) =>
        route.fulfill({ json: [] }),
      );
      await preview.goto(origin);
      await preview.getByLabel("Tài khoản").click();
      await expect(preview.locator("dialog")).toContainText(
        "Đang kiểm tra chế độ",
      );
      ready.resolve();
      await expect(preview.locator("dialog")).toContainText(
        "Đã bật quản lý khách hàng",
      );
      await preview.getByLabel("Đóng", { exact: true }).click();
      await expect(preview.locator(".quick p")).toBeVisible();
      await expect(preview.locator(".quick p")).toContainText(
        "Quản lý khách hàng",
      );
      await preview.setViewportSize({ width: 375, height: 812 });
      await preview.locator(".dock").getByText("Khách hàng").click();
      await expect(preview.locator(".sample")).toHaveText("Đã kết nối");
      await expect(preview.getByText(/Danh bạ đã sẵn sàng/)).toBeVisible();
      await preview.getByRole("button", { name: "Thêm khách" }).click();
      await expect(preview.getByLabel("Họ tên")).toBeVisible();
      await expect(preview.getByLabel("Số di động Việt Nam")).toBeVisible();
      await expect(preview.getByLabel("Mã khách mẫu")).toHaveCount(0);
      await preview.route("https://tile.openstreetmap.org/**", (route) =>
        route.fulfill({
          path: "apps/web/public/icon-192.png",
          contentType: "image/png",
        }),
      );
      const sent = [];
      preview.on("request", (req) => {
        if (/-33\.123456|77\.654321/.test(req.url() + (req.postData() ?? "")))
          sent.push(req.method());
      });
      await preview.evaluate(() =>
        Object.defineProperty(navigator, "geolocation", {
          configurable: true,
          value: {
            getCurrentPosition: (cb) =>
              cb({
                coords: {
                  latitude: -33.123456,
                  longitude: 77.654321,
                  accuracy: 12,
                },
              }),
          },
        }),
      );
      await preview.getByText("Chọn vị trí trên bản đồ").click();
      await preview
        .getByRole("button", { name: "Vị trí của tôi", exact: true })
        .click();
      await expect(preview.getByText(/Vị trí máy · -33.123456/)).toBeVisible();
      await expect(preview.locator("[name=locate]")).toHaveCount(0);
      await preview.getByText("Dùng vị trí này làm ghim").click();
      await expect(preview.locator("[name=locate]")).toHaveCount(0);
      await expect(preview.locator("[name=consent]")).not.toBeChecked();
      await expect(preview.locator("[name=export]")).toHaveCount(0);
      await preview.getByText("Bỏ ghim").click();
      await expect(preview.locator("[name=locate]")).toHaveCount(0);
      await preview.getByLabel("Đóng", { exact: true }).click();
      const planned = {
        id: randomUUID(),
        label: "CRM-QA",
        lat: 16.3,
        lng: 106.2,
        potential: "YES",
        visitOn: "2027-02-08",
      };
      await preview.route("**/api/v1/contacts/pins", (route) =>
        route.fulfill({
          json: process.argv.includes("--m7")
            ? [
                planned,
                { ...planned, id: randomUUID(), label: "CRM-B", lng: 106.3 },
                { ...planned, id: randomUUID(), label: "CRM-C", lng: 106.21 },
              ]
            : [planned],
        }),
      );
      await preview.route("**/api/v1/contacts/" + planned.id, (route) =>
        route.fulfill({
          json: {
            id: planned.id,
            fixtureName: planned.label,
            version: 1,
            name: "Hồ sơ kỹ thuật",
            phoneLookup: null,
            tag: "HOME",
            contactMethod: "CALL",
            doNotContact: false,
            location: { point: { lat: planned.lat, lng: planned.lng } },
            survey: {
              provider: "VNPT",
              services: ["INTERNET", "TV"],
              potential: "YES",
              visitOn: planned.visitOn,
            },
          },
        }),
      );
      const image = await require("sharp")({
        create: { width: 256, height: 256, channels: 3, background: "#204330" },
      })
        .jpeg()
        .toBuffer();
      await preview.route("**/api/v1/imagery/*", (route) =>
        route.fulfill({ body: image, contentType: "image/jpeg" }),
      );
      await preview.locator(".dock").getByText("Bản đồ").click();
      await expect(preview.locator(".customer-atlas .field-map")).toBeVisible();
      await expect(
        preview.getByText(/Khu A|Sơ đồ mô phỏng|Ghi lượt ghé/),
      ).toHaveCount(0);
      await expect(
        preview.getByText("© OpenStreetMap contributors"),
      ).toBeVisible();
      await preview.waitForTimeout(450);
      await preview.screenshot({
        path: "test-results/" + engine.name() + "-crm-map.png",
      });
      if (process.argv.includes("--m7")) {
        await preview.getByText("Lập tuyến ghé").click();
        await preview.getByText("Chọn tất cả").click();
        const stops = preview.locator(".trip-stop");
        await preview.getByText("Gợi ý thứ tự").click();
        await expect(stops.nth(1)).toContainText("CRM-C");
        await preview.getByLabel("Giờ hẹn CRM-B").fill("08:30");
        await preview.getByText("Gợi ý thứ tự").click();
        await expect(stops.first()).toContainText("CRM-B");
        await preview.getByLabel("Xuống CRM-B").click();
        await expect(stops.nth(1)).toContainText("CRM-B");
        await preview.getByText("Bỏ chọn", { exact: true }).click();
        await expect(stops).toHaveCount(0);
        assert.deepEqual(errors, []);
        console.log(
          engine.name(),
          "PASS M7 advice, permission denial, nearest, priority, reorder, clear",
        );
        await isolated.close();

        continue;
      }
      await preview.locator(".atlas-pin.planned").waitFor();
      await preview.route("https://tiles.openfreemap.org/planet", (route) =>
        route.fulfill({
          json: {
            tiles: ["https://tiles.openfreemap.org/planet/qa/{z}/{x}/{y}.pbf"],
          },
        }),
      );
      await preview.route(
        "https://tiles.openfreemap.org/planet/qa/**",
        (route) => route.fulfill({ status: 204 }),
      );
      await preview.getByText("Vệ tinh", { exact: true }).click();
      await expect(preview.locator(".atlas-credit")).toContainText("Viền nhà");
      await expect(preview.getByText(/Đang tải ảnh vệ tinh/)).toHaveCount(0, {
        timeout: 12000,
      });
      await expect(preview.getByText(/Thiếu ảnh/)).toHaveCount(0);
      await expect(preview.locator(".atlas-surface [role=alert]")).toHaveCount(
        0,
      );
      await expect(preview.locator(".atlas-credit")).toContainText("2021");
      await preview.locator(".atlas-pin.planned").click();
      await preview.evaluate(() => {
        window.open = (url) => {
          window.testMapUrl = url;
          return null;
        };
      });
      const satellite = preview.getByText(/Xem vệ tinh Google Maps/);
      preview.once("dialog", (d) => d.dismiss());
      await satellite.click();
      assert.equal(await preview.evaluate(() => window.testMapUrl), undefined);
      preview.once("dialog", (d) => d.accept());
      await satellite.click();
      assert.equal(
        await preview.evaluate(() => window.testMapUrl),
        "https://www.google.com/maps/@?api=1&map_action=map&center=16.3%2C106.2&zoom=19&basemap=satellite",
      );
      await preview.getByLabel("Bỏ chọn ghim").click();
      await preview.getByText("Bản đồ đường", { exact: true }).click();
      await preview.getByRole("button", { name: /Kế hoạch 1/ }).click();
      await preview.getByLabel("Lọc ngày ghé").fill("2027-02-09");
      await expect(preview.locator(".atlas-pin")).toHaveCount(0);
      await preview.getByLabel("Lọc ngày ghé").fill(planned.visitOn);
      await preview.locator(".atlas-pin.planned").click({ timeout: 7000 });
      await preview
        .getByText("Chỉ đường", { exact: true })
        .click({ timeout: 7000 });
      const url = new URL(
        await preview
          .getByText("Mở Google Maps", { exact: true })
          .getAttribute("href"),
      );
      assert.deepEqual(
        [...url.searchParams.entries()],
        [
          ["api", "1"],
          ["destination", "16.3,106.2"],
        ],
      );
      await preview.getByLabel("Đóng", { exact: true }).click();
      await preview.getByText("Sửa kế hoạch").click();
      await expect(preview.locator("[name=provider]")).toHaveValue("VNPT");
      await expect(preview.locator("[name=using-TV]")).toBeChecked();
      await expect(preview.locator("[name=visitOn]")).toHaveValue(
        planned.visitOn,
      );
      await preview.getByLabel("Đóng", { exact: true }).click();
      await preview.getByLabel("Bỏ chọn ghim").click();
      await preview.getByText("Thêm tại GPS").click();
      await expect(preview.locator("dialog")).toContainText("-33.123456");
      await preview.getByLabel("Khảo sát và kế hoạch ghé").check();
      await preview.locator("[name=provider]").selectOption("VIETTEL");
      await preview.locator("[name=using-CAMERA]").check();
      await preview.locator("[name=potential]").selectOption("YES");
      await expect(preview.locator("[name=surveyConsent]")).toHaveCount(0);
      await preview.locator("[name=address]").fill("QA");
      await expect(preview.locator("[name=address]")).toHaveValue("QA");
      await preview.getByLabel("Đóng", { exact: true }).click();
      assert.deepEqual(sent, []);
      console.log(
        engine.name(),
        "PASS satellite, schedule, directions confirmation, GPS add, editable survey",
      );
      const contactRoute = /\/api\/v1\/contacts\?/;
      await preview.route(contactRoute, (route) =>
        route.fulfill({
          json: [
            {
              id: randomUUID(),
              version: 1,
              fixtureName: "CRM-qa",
              name: "Hồ sơ kỹ thuật",
              phoneLookup: null,
              phone: "•••• 0000",
              tag: "HOME",
              contactMethod: "CALL",
              doNotContact: false,
            },
          ],
        }),
      );
      const { buildWorkbook } =
        await import("../apps/api/dist/modules/crm/workbook.js");
      const bytes = await buildWorkbook([
        {
          fixtureName: "CRM-qa",
          name: "Hồ sơ kỹ thuật",
          phone: "+84300000000",
          tag: "HOME",
          contactMethod: "CALL",
          leads: [],
        },
      ]);
      await preview.route("**/api/v1/contacts/export", (route) => {
        assert.equal(route.request().postDataJSON().confirmed, true);
        return route.fulfill({
          body: bytes,
          contentType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
      });
      await preview.locator(".dock").getByText("Khách hàng").click();
      await preview.getByText("Xuất Excel", { exact: true }).click();
      const downloaded = preview.waitForEvent("download", { timeout: 10000 });
      await preview.getByText("Xác nhận tải Excel").click();
      assert.deepEqual(readFileSync(await (await downloaded).path()), bytes);
      console.log(
        engine.name(),
        "PASS GPS separation, map controls and xlsx download",
      );
      // A missing CRM grant must never switch the default map to the field sandbox.
      await preview.route("**/api/v1/dashboard", (route) =>
        route.fulfill({
          json: {
            privateCrm: false,
            crmRetentionDays: null,
            visits: 0,
            pending: 0,
            leads: 0,
            appointments: [],
          },
        }),
      );
      await preview.goto(origin + "/index.html#map");
      await expect(preview.locator(".customer-atlas .field-map")).toBeVisible();
      await expect(
        preview.getByText(/Khu A|Sơ đồ mô phỏng|Ghi lượt ghé/),
      ).toHaveCount(0);
      await expect(preview.locator(".sample")).toHaveText("OpenStreetMap");
      await isolated.close();
      console.log(engine.name(), "PASS CRM status, slow load and mobile form");
      await click("Thêm");
      await click("Kho kiến thức");
      await click("Nhập tệp");
      const note = "Hướng dẫn khảo sát thử " + code;
      await dialog
        .locator("input[type=file]")
        .setInputFiles({
          name: "qa.md",
          mimeType: "text/markdown",
          buffer: Buffer.from(note + "\n\n" + note),
        });
      await expect(dialog.locator("textarea")).toHaveValue(
        note + "\n\n" + note,
      );
      await save();
      await expect(
        page.getByText(/Đã lưu 1 mục · Bỏ qua 1 mục trùng/),
      ).toBeVisible();
      await page.getByLabel("Tìm trong kho kiến thức").fill(note);
      await expect(page.getByText(note, { exact: true })).toHaveCount(1);
      await click("Thêm gói");
      await dialog.locator("[name=code]").fill("Dịch vụ QA " + code);
      await save();
      await page
        .locator("section.box")
        .filter({ hasText: "Dịch vụ QA " + code })
        .getByText("Thêm ưu đãi")
        .click();
      await dialog.locator("[name=price]").fill("10000");
      await dialog.locator("[name=fee]").fill("0");
      await dialog.locator("[name=area]").fill("ALL");
      await dialog.locator("[name=source]").fill("https://fpt.vn/qa-only");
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
      await dialog.locator("select[name=offer]").selectOption({
        label: "Dịch vụ QA " + code + " · 10.000 ₫ · Mọi vùng",
      });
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
      await click("7 ngày");
      await page.getByLabel("Nguồn cơ hội").selectOption("FIELD");
      await expect(page.getByText("Ngày có hoạt động")).toBeVisible();
      await expect(page.locator(".percent")).toBeVisible();
      await page.getByLabel("Nguồn cơ hội").selectOption("");
      await expect(page.locator(".percent")).toBeVisible();
      await snap("report-phone");
      await click("Khách hàng");
      await page.getByRole("searchbox").fill(code);
      await snap("crm-phone");
      await page.bringToFront();
      await click("Bản đồ");
      await expect(page.getByText("Đã kiểm tra đồng bộ")).toBeVisible({
        timeout: 60000,
      });
      await click("Xem GPS");
      await expect(page.locator(".terrain .hint").first()).toContainText(
        /Không lấy được GPS|không hỗ trợ GPS/i,
        { timeout: 12000 },
      );
      await snap("field-phone");
      const gl2 = await page.evaluate(
        () => !!document.createElement("canvas").getContext("webgl2"),
      );
      console.log(
        engine.name(),
        "WebGL2",
        gl2,
        "map mode",
        await page.locator(".map-label").innerText(),
      );
      if (gl2) await expect(page.locator(".maplibregl-canvas")).toBeVisible();
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await context.setOffline(true);
      await click("Khảo sát ngoại tuyến");
      const batchSize = 20;
      await page.evaluate(() => {
        Object.defineProperty(navigator, "geolocation", {
          configurable: true,
          value: {
            getCurrentPosition: (success) =>
              success({
                coords: {
                  accuracy: 13.2,
                  latitude: -33.123456,
                  longitude: 77.654321,
                },
              }),
          },
        });
      });
      await click("Xem GPS");
      await expect(page.locator(".gps-fix")).toContainText(
        "-33.123456, 77.654321 · ±14 m",
      );
      await click("Ẩn vị trí");
      await expect(page.locator(".gps-fix")).toHaveCount(0);
      const existing = await page
        .locator(".terrain select option")
        .allTextContents();
      const zoneCode = Array.from({ length: 2600 }, (_, i) => {
        const id = (i + Number(code)) % 2600;
        return (
          String.fromCharCode(65 + Math.floor(id / 100)) +
          String(id % 100).padStart(2, "0")
        );
      }).find((k) => !existing.includes("Khu " + k));
      assert.ok(zoneCode);
      for (let n = 0; n < batchSize; n++) {
        if (n > 0)
          await page.locator(".field-map").click({
            position: { x: 36 + (n % 5) * 53, y: 55 + Math.floor(n / 5) * 54 },
          });
        if (await dialog.isVisible()) await click("Đóng");
        await click("Ghi lượt ghé");
        if (n === 0) {
          const zone = dialog.locator("select").first();
          if (await dialog.locator('option[value=""]').count())
            await zone.selectOption("");
          await dialog.locator("[name=area]").fill(zoneCode);
          await click("Nhà mạng và ghi chú");
          await dialog.locator("textarea").fill("Hẹn gọi lại");
        }
        await dialog
          .locator("input[name=code]")
          .fill(String(Number(code) + n).slice(-6));
        await dialog.locator("input[value=INTERNET]").check();
        await save();
        await expect(
          page.getByText(n + 1 + " điểm · " + (n + 1) + " lượt ghé", {
            exact: true,
          }),
        ).toBeVisible();
      }
      const localSafe = await page.evaluate(async () => {
        const db = await new Promise((ok, fail) => {
          const req = indexedDB.open("tsai-pilot-field-v1");
          req.onsuccess = () => ok(req.result);
          req.onerror = fail;
        });
        const rows = await Promise.all(
          Array.from(db.objectStoreNames).map(
            (name) =>
              new Promise((ok, fail) => {
                const req = db.transaction(name).objectStore(name).getAll();
                req.onsuccess = () => ok(req.result);
                req.onerror = fail;
              }),
          ),
        );
        db.close();
        return !/-33\.123456|77\.654321/.test(JSON.stringify(rows));
      });
      assert.ok(localSafe);
      await snap("field-queue");
      if (gl2) await expect(page.locator(".maplibregl-canvas")).toBeVisible();
      await page.reload();
      await click("Khảo sát ngoại tuyến");
      await expect(page.getByText("41 thao tác chờ gửi")).toBeVisible();
      await context.clearCookies();
      await context.setOffline(false);
      await page.locator("#login").fill("fixture");
      await page.locator("#password").fill(password);
      await page.locator(".submit").click();
      await click("Bản đồ");
      await expect(page.getByText("Không có thao tác chờ")).toBeVisible({
        timeout: 60000,
      });
      await click("Đồng bộ");
      await page
        .locator(".terrain select")
        .selectOption({ label: "Khu " + zoneCode });
      await expect(page.getByText("20 điểm · 20 lượt ghé")).toBeVisible();
      await snap("field-synced");
      console.log(
        engine.name(),
        "PASS 20 offline visits, restart, re-login and sync",
      );
      await page
        .locator(".sale-row")
        .filter({ hasText: "Điểm " + code })
        .first()
        .click();
      await click("Sửa lượt ghé");
      const territoryId = await page.locator(".terrain select").inputValue();
      const remoteStatus = await page.evaluate(
        async ({ territoryId, code }) => {
          const get = async (path) => (await fetch("/api/v1/" + path)).json();
          const houses = await get(
            "households?limit=100&territoryId=" + territoryId,
          );
          const house = houses.find((h) => h.label === "Điểm " + code);
          if (
            houses.length !== 20 ||
            house.lat !== 10.78 ||
            house.lng !== 106.7 ||
            house.accuracyM != null ||
            house.positionSource !== "MANUAL"
          )
            throw Error("Unexpected survey data");
          const v = house.visits[0];
          const { csrfToken } = await get("auth/csrf");
          const result = await fetch("/api/v1/field-visits/" + v.id, {
            method: "PATCH",
            headers: {
              "content-type": "application/json",
              "x-csrf-token": csrfToken,
            },
            body: JSON.stringify({
              deviceId: crypto.randomUUID(),
              operationId: crypto.randomUUID(),
              baseVersion: v.version,
              patch: {
                householdId: house.id,
                visitedAt: v.visitedAt,
                interests: v.interests,
                fixtureNote: "",
                providerSelfReported: "UNKNOWN",
                outcome: "NO_ANSWER",
              },
            }),
          });
          return result.status;
        },
        { territoryId, code },
      );
      assert.equal(remoteStatus, 200);
      await dialog.locator("select").first().selectOption("NO_INTEREST");
      await save();
      await click("Giữ bản máy");
      await expect(page.getByText("Không có thao tác chờ")).toBeVisible();
      await expect(
        page
          .locator(".sale-row")
          .filter({ hasText: "Điểm " + code })
          .first(),
      ).toContainText("Chưa có nhu cầu");
      console.log(
        engine.name(),
        "PASS version conflict and explicit resolution",
      );
      // Pace the large offline sync and marketing scenarios across API windows.
      await wait(Math.max(0, started + 63000 - Date.now()));
      await click("Marketing");
      await click("Kênh");
      await page.getByText("Quyền theo kênh").click();
      await expect(page.locator(".channel-status section")).toHaveCount(7);
      await expect(
        page
          .locator(".channel-status section span")
          .filter({ hasText: "Chưa xác minh" }),
      ).toHaveCount(3);
      await snap("m8-permissions");
      await page.getByText("Quyền theo kênh").click();
      await click("Thêm kênh");
      await dialog.locator("[name=code]").fill("Kênh " + code);
      await dialog
        .locator("[name=url]")
        .fill("https://www.facebook.com/qa-only");
      await save();
      await expect(
        page.getByText("Kênh " + code, { exact: true }),
      ).toBeVisible();
      await click("Ảnh");
      await click("Thêm ảnh");
      await dialog
        .locator("input[type=file]")
        .setInputFiles("apps/web/public/icon-192.png");
      await dialog.locator("input[name=rights]").check();
      await dialog.locator("input[name=public]").check();
      const imageResponse = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/v1/media") && r.request().method() === "POST",
      );
      await save();
      await click("Bài viết");
      if (await button("Bật bàn giao thủ công").count()) {
        page.once("dialog", (prompt) => prompt.accept());
        await click("Bật bàn giao thủ công");
        await expect(button("Khóa bàn giao")).toBeVisible();
      }
      await click("Soạn bài");
      const option = dialog
        .locator("[name=account] option")
        .filter({ hasText: code });
      await dialog
        .locator("[name=account]")
        .selectOption(await option.getAttribute("value"));
      await dialog
        .getByLabel("Ảnh công khai")
        .selectOption((await (await imageResponse).json()).id);
      await click("Gợi ý nội dung");
      await expect(dialog.locator("textarea")).toHaveValue(/Wi-Fi/);
      await snap("marketing-compose");
      await save();
      const publication = page
        .locator(".studio .sale-row")
        .filter({ hasText: "Kênh " + code })
        .first();
      await expect(publication).toContainText("Bản nháp");
      await publication.click();
      await click("Đưa vào chờ duyệt");
      await expect(dialog).toHaveCount(0);
      await expect(publication).toContainText("Chờ duyệt");
      await page.evaluate(() => window.scrollTo(0, 0));
      await snap("marketing");
      await publication.click();
      await expect(dialog.getByAltText("Ảnh đính kèm")).toBeVisible();
      await expect(button("Duyệt bản này")).toBeDisabled();
      await dialog.locator("[type=checkbox]").check();
      await click("Duyệt bản này");
      await expect(dialog).toHaveCount(0);
      await publication.click();
      await click("Nhận bài để đăng thủ công");
      await expect(dialog).toHaveCount(0);
      await expect(publication).toContainText("Chờ xác nhận");
      await publication.click();
      await page.evaluate(() =>
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            write: async (items) => {
              await items[0].getType("text/plain");
            },
            writeText: async () => {},
          },
        }),
      );
      await click("Sao chép");
      await expect(dialog.getByRole("status")).toContainText("Đã sao chép");
      await expect(button("Xác nhận thủ công")).toBeDisabled();
      await dialog.locator("[type=checkbox]").check();
      await click("Xác nhận thủ công");
      await expect(dialog).toHaveCount(0);
      await expect(publication).toContainText("Đã xác nhận");
      await click("Thêm");
      await click("Hộp thư");
      await expect(page.locator(".studio")).toContainText("Nhắc trả lời");
      console.log(
        engine.name(),
        "PASS manual channel, template, approval, handoff, copy, explicit confirmation and inbox",
      );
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
      await page
        .getByRole("searchbox")
        .fill(code)
        .catch(async (e) => {
          console.log(
            "CRM state",
            await page.locator("h1").allTextContents(),
            await page.locator("[role=alert]").allTextContents(),
          );
          throw e;
        });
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
      await click("Tài khoản");
      await expect(dialog.getByText("Nhật ký bảo mật")).toBeVisible();
      await expect(dialog.getByText("Rút đồng ý liên hệ")).toBeVisible();
      await snap("privacy");
      await click("Đóng");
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
      // Install a stale start document without touching the browser's offline data.
      await page.evaluate(async () => {
        const key = (await caches.keys()).find((k) =>
          k.startsWith("tsai-public-"),
        );
        const cache = await caches.open(key);
        await cache.put(
          "/",
          new Response("<h1>Old survey</h1>", {
            headers: { "content-type": "text/html" },
          }),
        );
      });
      await page.goto(origin);
      await expect(page.locator("#login")).toBeVisible();
      await page.evaluate(async () => {
        const key = (await caches.keys()).find((k) =>
          k.startsWith("tsai-public-"),
        );
        const cache = await caches.open(key);
        await cache.put("/", await fetch("/index.html"));
      });
      console.log(
        engine.name(),
        "PASS network document supersedes stale PWA shell",
      );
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
      await expect(page.getByText("Khảo sát ngoại tuyến")).toHaveCount(0);
      await context.setOffline(false);
      await page.goto(origin + "/?field-trial=1");
      await expect(page.locator("#login")).toBeVisible();
      await context.setOffline(true);
      await expect(page.locator("h1")).toHaveText("Đang ngoại tuyến");
      await click("Khảo sát ngoại tuyến");
      await expect(
        page.getByText("Vui lòng kết nối và đăng nhập lại."),
      ).toBeVisible();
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
  } finally {
    if (server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
  }
}
