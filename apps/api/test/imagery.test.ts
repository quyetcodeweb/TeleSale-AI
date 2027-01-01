import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import sharp from "sharp";
import {
  ImageryController,
  blockRange,
  renderBlock,
} from "../src/modules/field/imagery.js";
test("WorldCover rejects unknown grids and reads only the selected 16-bit RGBNIR block", async () => {
  const images = new ImageryController();
  for (const grid of [
    "0-0-0-0",
    "15-107-12-0",
    "15-107-7-7/test",
    "15-107-1.2-5",
  ])
    await assert.rejects(images.image(grid), /Bad Request/);
  const header = Buffer.alloc(2048);
  header.writeUInt32LE(0x002a4949, 0);
  header.writeUInt32LE(8, 4);
  const tags = [
    [256, 12000],
    [257, 12000],
    [259, 8],
    [277, 4],
    [284, 1],
    [317, 2],
    [322, 1024],
    [323, 1024],
    [258, 180],
    [324, 200],
    [325, 800],
  ];
  header.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, value], index) => {
    header.writeUInt16LE(tag!, 10 + 12 * index);
    header.writeUInt32LE(value!, 18 + 12 * index);
  });
  header.writeBigUInt64LE(0x0010001000100010n, 180);
  header.writeUInt32LE(98765, 208);
  header.writeUInt32LE(987, 808);
  assert.deepEqual(blockRange(header, 2), { start: 98765, size: 987 });
  assert.throws(() => blockRange(header, 144));
  header[0] = 0;
  assert.throws(() => blockRange(header, 2));
  const raw = Buffer.alloc(1024 * 1024 * 8);
  for (let i = 0; i < 1024; i++) raw.writeUInt16LE(3100, i * 8192);
  const result = await renderBlock(deflateSync(raw), 11, 11);
  const out = await sharp(result).raw().toBuffer({ resolveWithObject: true });
  assert.equal(out.info.width, 736);
  assert.equal(out.info.height, 736);
  assert.ok(out.data[300]! > 245 && out.data[301]! < 10);
  await assert.rejects(renderBlock(deflateSync(Buffer.alloc(10)), 0, 0));
});
