import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ServiceUnavailableException,
  StreamableFile,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOkResponse } from "@nestjs/swagger";
import { inflate } from "node:zlib";
import { promisify } from "node:util";
import sharp from "sharp";

const decompress = promisify(inflate);
const side = 1024;
const bytes = side * side * 8;
const invalid = () => {
  throw Error("Unavailable imagery");
};
async function range(url: string, start: number, size: number) {
  if (!Number.isInteger(start) || start < 0 || size < 1 || size > bytes + 65536)
    return invalid();
  const end = start + size - 1;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(16000),
    redirect: "error",
    headers: { Range: "bytes=" + start + "-" + end },
  });
  if (
    response.status !== 206 ||
    Number(response.headers.get("content-length")) !== size ||
    !response.headers
      .get("content-range")
      ?.startsWith("bytes " + start + "-" + end + "/")
  ) {
    await response.body?.cancel();
    return invalid();
  }
  return Buffer.from(await response.arrayBuffer());
}

// Narrow reader for WorldCover v200 RGBNIR, not a general TIFF upload parser.
// Only read the index and one 1024x1024 block, never the entire degree mosaic.
export function blockRange(header: Buffer, index: number) {
  if (
    header.toString("hex", 0, 4) !== "49492a00" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= 144
  )
    return invalid();
  const offset = header.readUInt32LE(4);
  const tags = new Map<number, number>();
  for (let i = 0; i < header.readUInt16LE(offset); i++) {
    const entry = offset + 2 + 12 * i;
    tags.set(header.readUInt16LE(entry), header.readUInt32LE(entry + 8));
  }
  if (
    tags.get(256) !== 12000 ||
    tags.get(257) !== 12000 ||
    tags.get(259) !== 8 ||
    tags.get(277) !== 4 ||
    tags.get(284) !== 1 ||
    tags.get(317) !== 2 ||
    tags.get(322) !== side ||
    tags.get(323) !== side ||
    header.readBigUInt64LE(tags.get(258)!) !== 0x0010001000100010n
  )
    return invalid();
  return {
    start: header.readUInt32LE(tags.get(324)! + index * 4),
    size: header.readUInt32LE(tags.get(325)! + index * 4),
  };
}
const colors = Uint8Array.from({ length: 65536 }, (_, value) =>
  value === 65535
    ? 0
    : Math.min(255, Math.round(255 * Math.pow(value / 3100, 0.7))),
);
export async function renderBlock(data: Buffer, row: number, column: number) {
  const raw = await decompress(data, { maxOutputLength: bytes });
  if (raw.length !== bytes) return invalid();
  const width = Math.min(side, 12000 - column * side),
    height = Math.min(side, 12000 - row * side);
  const pixels = Buffer.alloc(width * height * 3);
  // Undo horizontal differencing on each little-endian RGB sample. Skip NIR.
  let out = 0;
  for (let y = 0; y < height; y++) {
    let r = 0,
      g = 0,
      b = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * side + x) * 8;
      r = (r + raw.readUInt16LE(i)) & 65535;
      g = (g + raw.readUInt16LE(i + 2)) & 65535;
      b = (b + raw.readUInt16LE(i + 4)) & 65535;
      pixels[out++] = colors[r]!;
      pixels[out++] = colors[g]!;
      pixels[out++] = colors[b]!;
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 85 })
    .toBuffer();
}
export async function satellite(
  north: number,
  east: number,
  row: number,
  column: number,
) {
  const code = "N" + String(north).padStart(2, "0");
  const url =
    "https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/" +
    code +
    "/ESA_WorldCover_10m_2021_v200_" +
    code +
    "E" +
    east +
    "_S2RGBNIR.tif";
  const { start, size } = blockRange(
    await range(url, 0, 8192),
    row * 12 + column,
  );
  return renderBlock(await range(url, start, size), row, column);
}

@ApiCookieAuth()
@Controller("imagery")
export class ImageryController {
  private active = 0;
  private queue: (() => void)[] = [];
  private blocks = new Map<string, Promise<Buffer>>();
  @Get(":grid")
  @ApiOkResponse({
    content: { "image/jpeg": { schema: { type: "string", format: "binary" } } },
  })
  async image(@Param("grid") grid: string) {
    // Public regional image blocks only. Never accept coordinates, URLs or byte offsets.
    if (
      !/^(?:[8-9]|1\d|2[0-3])-1(?:0[2-9]|1[0-7])-(?:\d|1[01])-(?:\d|1[01])$/.test(
        grid,
      )
    )
      throw new BadRequestException();
    try {
      let work = this.blocks.get(grid);
      if (!work) {
        if (this.queue.length >= 10) throw new ServiceUnavailableException();
        const [n, e, r, c] = grid.split("-").map(Number);
        work = this.load(n!, e!, r!, c!);
        this.blocks.set(grid, work);
        if (this.blocks.size > 20)
          this.blocks.delete(this.blocks.keys().next().value!);
      }
      return new StreamableFile(await work, { type: "image/jpeg" });
    } catch {
      this.blocks.delete(grid);
      throw new ServiceUnavailableException();
    }
  }
  private async load(n: number, e: number, r: number, c: number) {
    if (this.active >= 2)
      await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active++;
    try {
      return await satellite(n, e, r, c);
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}
