import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Request, Response, NextFunction } from "express";

const hash = (input: string | Buffer) =>
  createHash("sha256").update(input).digest("base64");
export function serveWeb(app: NestExpressApplication) {
  const dir = resolve("../web/out");
  const html = readFileSync(join(dir, "index.html"), "utf8");
  const landing = readFileSync(join(dir, "tu-van/index.html"), "utf8");
  const scripts = Array.from(
    (html + landing).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi),
    (m) => m[1],
  ).filter(Boolean);
  const hashes = scripts.map((script) => "'sha256-" + hash(script!) + "'");
  const policy = [
    "default-src 'self'",
    "script-src 'self' " + hashes.join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "connect-src 'self' https://tile.openstreetmap.org https://tiles.openfreemap.org",
    "worker-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
  const files = new Set([
    "/manifest.webmanifest",
    "/signal.svg",
    "/tide.svg",
    "/icon-192.png",
    "/icon-512.png",
    "/apple-touch-icon.png",
  ]);
  for (const item of readdirSync(join(dir, "_next/static"), {
    recursive: true,
    encoding: "utf8",
  })) {
    if (/\.(js|mjs|css|woff2)$/.test(item))
      files.add("/_next/static/" + item.replaceAll("\\", "/"));
  }
  const assets = ["/", ...files];
  const worker = readFileSync(join(dir, "sw.js"), "utf8");
  const version = hash(
    html +
      worker +
      assets
        .map((file) =>
          file === "/" ? "" : hash(readFileSync(join(dir, file))),
        )
        .join("|"),
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!["HEAD", "GET"].includes(req.method)) return next();
    if (
      req.path === "/" ||
      req.path === "/index.html" ||
      req.path === "/tu-van" ||
      req.path === "/tu-van/"
    ) {
      res.setHeader("Content-Security-Policy", policy);
      res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
      res.setHeader("Cache-Control", "no-cache");
      return res
        .type("html")
        .send(req.path.startsWith("/tu-van") ? landing : html);
    }
    if (req.path === "/sw.js") {
      res
        .type("js")
        .send(
          worker
            .replace("__ASSETS__", JSON.stringify(assets))
            .replace("__VERSION__", version),
        );
      return;
    }
    if (files.has(req.path)) {
      res.setHeader(
        "Cache-Control",
        req.path.startsWith("/_next/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      );
      return res.sendFile(join(dir, req.path));
    }
    next();
  });
}
