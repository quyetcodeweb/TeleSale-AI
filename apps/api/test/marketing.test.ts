import "reflect-metadata";
import { test } from "node:test";
import assert from "node:assert/strict";
import { generate } from "../src/modules/marketing/content.js";
test("content gateway enforces quota, fallback and source binding without network", async () => {
  const template = {
    caption: "Nội dung thử",
    cta: "Tư vấn",
    sourceIds: [],
    hashtags: [],
    warnings: [],
  };
  let count = 0;
  const fake = {
    generate: async () => {
      count++;
      return JSON.stringify(template);
    },
  };
  assert.equal((await generate(fake, "", template, 0)).status, "TEMPLATE");
  assert.equal(count, 0);
  assert.equal((await generate(fake, "", template, 1)).status, "GENERATED");
  for (const result of [
    "bad",
    JSON.stringify({
      ...template,
      sourceIds: ["00897920-7512-43ac-a7ff-b9a44cefc371"],
    }),
    JSON.stringify({ ...template, caption: "Gọi 0000000000" }),
  ]) {
    assert.equal(
      (await generate({ generate: async () => result }, "", template, 1))
        .status,
      "FALLBACK",
    );
  }
  assert.equal(
    (
      await generate(
        {
          generate: async () => {
            throw Error("429");
          },
        },
        "",
        template,
        1,
      )
    ).status,
    "FALLBACK",
  );
});
