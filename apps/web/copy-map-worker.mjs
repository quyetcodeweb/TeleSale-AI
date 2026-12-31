import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const { version } = require("maplibre-gl/package.json");
const dist = dirname(require.resolve("maplibre-gl/package.json"));
const dest = join("out", "_next", "static", "maplibre-" + version);
await mkdir(dest, { recursive: true });
for (const file of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"])
  await copyFile(join(dist, "dist", file), join(dest, file));
