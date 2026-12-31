import "reflect-metadata";
import { writeFile } from "node:fs/promises";
import { createApp, specification } from "./app.js";
const app = await createApp();
try {
  await writeFile(
    "../../packages/contracts/openapi.json",
    JSON.stringify(specification(app), null, 2) + "\n",
  );
} finally {
  await app.close();
}
