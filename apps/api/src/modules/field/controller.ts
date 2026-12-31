import {
  Module,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Req,
  Query,
  Param,
  Body,
  ParseUUIDPipe,
  ConflictException,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import {
  ApiCreatedResponse,
  ApiCookieAuth,
  ApiOkResponse,
  ApiExtraModels,
} from "@nestjs/swagger";
import { Prisma, type FieldEntity } from "../../generated/prisma/client.js";
import { Database } from "../../db.js";
import { page, Page, requireTrue } from "../crm/core.js";
import { period } from "../reports.js";
import type { Context } from "../security.js";
import { FieldStore, record } from "./store.js";
import {
  Area,
  Point,
  Visit,
  Direct,
  Create,
  Batch,
  Delta,
  FieldQuery,
  Ack,
  type Mutation,
} from "./dto.js";

export function bounds(input: string) {
  const parts = input.split(",");
  requireTrue(
    parts.length === 4 && parts.every((p) => /^-?\d+(\.\d+)?$/.test(p)),
  );
  const [w, s, e, n] = parts.map(Number) as [number, number, number, number];
  requireTrue(
    w >= -180 &&
      s >= -90 &&
      e <= 180 &&
      n <= 90 &&
      e > w &&
      n > s &&
      e - w <= 0.25 &&
      n - s <= 0.25,
  );
  return { w, s, e, n };
}
@ApiCookieAuth()
@ApiExtraModels(Area, Point, Visit)
@Controller()
export class FieldController {
  constructor(
    private store: FieldStore,
    private db: Database,
  ) {}
  @Get("territories")
  areas(@Req() r: Context, @Query() q: Page) {
    return this.db.client.territory.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
    });
  }
  @Get("households")
  async homes(@Req() r: Context, @Query() q: FieldQuery) {
    const ownerId = r.actor.id;
    let ids: string[] | undefined;
    if (q.bbox !== undefined) {
      const { w, s, e, n } = bounds(q.bbox);
      const remote = process.env.DEPLOY_TARGET === "render";
      const table = remote
        ? Prisma.sql`telesales.households`
        : Prisma.sql`public.households`;
      const fn = remote
        ? Prisma.sql`extensions.ST_Intersects`
        : Prisma.sql`public.ST_Intersects`;
      const envelope = remote
        ? Prisma.sql`extensions.ST_MakeEnvelope`
        : Prisma.sql`public.ST_MakeEnvelope`;
      const geo = remote
        ? Prisma.sql`extensions.geography`
        : Prisma.sql`public.geography`;
      const rows = await this.db.client.$queryRaw<
        { id: string }[]
      >`SELECT id FROM ${table} WHERE owner_id=${ownerId}::uuid AND deleted_at IS NULL AND ${fn}(point,${envelope}(${w},${s},${e},${n},4326)::${geo}) LIMIT 1001`;
      requireTrue(rows.length <= 1000);
      ids = rows.map((x) => x.id);
    }
    // Filter by the latest visit before applying the page limit.
    if (q.status) {
      const visits =
        process.env.DEPLOY_TARGET === "render"
          ? Prisma.sql`telesales.field_visits`
          : Prisma.sql`public.field_visits`;
      const matching = await this.db.client.$queryRaw<{ id: string }[]>`
        SELECT id FROM (
          SELECT DISTINCT ON (household_id) household_id AS id, outcome
          FROM ${visits} AS v
          WHERE owner_id=${ownerId}::uuid AND deleted_at IS NULL
          ORDER BY household_id,visited_at DESC,created_at DESC,v.id DESC
        ) latest WHERE outcome::text=${q.status}`;
      const selected = new Set(matching.map((x) => x.id));
      ids = ids ? ids.filter((id) => selected.has(id)) : [...selected];
    }
    return this.db.client.household.findMany({
      ...page(q),
      where: {
        ownerId,
        deletedAt: null,
        territoryId: q.territoryId ?? undefined,
        id: ids ? { in: ids } : undefined,
      },
      include: {
        visits: {
          where: { deletedAt: null },
          orderBy: [
            { visitedAt: "desc" },
            { createdAt: "desc" },
            { id: "desc" },
          ],
          take: 1,
        },
      },
    });
  }
  @Get("field-visits")
  visits(@Req() r: Context, @Query() q: FieldQuery) {
    const range = q.day ? period({ from: q.day, to: q.day }) : null;
    return this.db.client.fieldVisit.findMany({
      ...page(q),
      where: {
        ownerId: r.actor.id,
        deletedAt: null,
        householdId: q.householdId ?? undefined,
        household: { territoryId: q.territoryId ?? undefined, deletedAt: null },
        outcome: q.status ?? undefined,
        interests: q.interest ? { has: q.interest } : undefined,
        visitedAt: range ? { gte: range.start, lt: range.end } : undefined,
      },
      orderBy: [{ visitedAt: "desc" }, { id: "asc" }],
    });
  }
  private async one(req: Context, type: FieldEntity, id: string) {
    const row = await record(this.db.client, req.actor.id, type, id);
    if (!row || row.deletedAt) throw new NotFoundException();
    return row;
  }
  private async single(
    r: Context,
    d: Direct,
    entityType: FieldEntity,
    action: Mutation["action"],
    entityId: string,
  ) {
    const result = await this.store.apply(r, d.deviceId, {
      operationId: d.operationId,
      baseVersion: d.baseVersion,
      patch: d.patch,
      entityId,
      entityType,
      action,
      dependsOn: [],
    });
    if (result.status === "CONFLICT") throw new ConflictException();
    if (result.status === "REJECTED") throw new BadRequestException();
    return result;
  }

  @Get("territories/:id") territory(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.one(r, "TERRITORY", id);
  }
  @Post("territories") @ApiCreatedResponse({ type: Ack }) newTERRITORY(
    @Req() r: Context,
    @Body() d: Create,
  ) {
    return this.single(r, d, "TERRITORY", "CREATE", d.entityId);
  }
  @Patch("territories/:id") @ApiOkResponse({ type: Ack }) editTERRITORY(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Direct,
  ) {
    return this.single(r, d, "TERRITORY", "UPDATE", id);
  }
  @Delete("territories/:id") @ApiOkResponse({ type: Ack }) removeTERRITORY(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Direct,
  ) {
    return this.single(r, d, "TERRITORY", "DELETE", id);
  }

  @Get("households/:id") household(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.one(r, "HOUSEHOLD", id);
  }
  @Post("households") @ApiCreatedResponse({ type: Ack }) newHOUSEHOLD(
    @Req() r: Context,
    @Body() d: Create,
  ) {
    return this.single(r, d, "HOUSEHOLD", "CREATE", d.entityId);
  }
  @Patch("households/:id") @ApiOkResponse({ type: Ack }) editHOUSEHOLD(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Direct,
  ) {
    return this.single(r, d, "HOUSEHOLD", "UPDATE", id);
  }
  @Delete("households/:id") @ApiOkResponse({ type: Ack }) removeHOUSEHOLD(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Direct,
  ) {
    return this.single(r, d, "HOUSEHOLD", "DELETE", id);
  }

  @Get("field-visits/:id") visit(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.one(r, "VISIT", id);
  }
  @Post("field-visits") @ApiCreatedResponse({ type: Ack }) newVISIT(
    @Req() r: Context,
    @Body() d: Create,
  ) {
    return this.single(r, d, "VISIT", "CREATE", d.entityId);
  }
  @Patch("field-visits/:id") @ApiOkResponse({ type: Ack }) editVISIT(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Direct,
  ) {
    return this.single(r, d, "VISIT", "UPDATE", id);
  }
  @Delete("field-visits/:id") @ApiOkResponse({ type: Ack }) removeVISIT(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Direct,
  ) {
    return this.single(r, d, "VISIT", "DELETE", id);
  }
  @Post("sync/push")
  @ApiCreatedResponse({ type: [Ack] })
  async push(@Req() r: Context, @Body() data: Batch) {
    const results: Ack[] = [];
    for (const op of data.operations)
      results.push(await this.store.apply(r, data.deviceId, op));
    return results;
  }
  @Get("sync/pull")
  async pull(@Req() r: Context, @Query() q: Delta) {
    const ownerId = r.actor.id;
    const journal = await this.db.client.changeJournal.findMany({
      where: { ownerId, seq: { gt: BigInt(q.cursor) } },
      take: q.limit + 1,
      orderBy: { seq: "asc" },
    });
    const slice = journal.slice(0, q.limit);
    const ids = (kind: FieldEntity) => ({
      ownerId,
      id: {
        in: slice.filter((x) => x.entityType === kind).map((x) => x.entityId),
      },
    });
    const [areas, homes, visits] = await this.db.client.$transaction([
      this.db.client.territory.findMany({ where: ids("TERRITORY") }),
      this.db.client.household.findMany({ where: ids("HOUSEHOLD") }),
      this.db.client.fieldVisit.findMany({ where: ids("VISIT") }),
    ]);
    const changes = slice.map((e) => {
      const row = { TERRITORY: areas, HOUSEHOLD: homes, VISIT: visits }[
        e.entityType
      ].find((x) => x.id === e.entityId);
      return {
        seq: e.seq.toString(),
        id: e.entityId,
        entityType: e.entityType,
        version: row?.version ?? e.version,
        action: !row || row.deletedAt ? "DELETE" : e.action,
        record: row && !row.deletedAt ? row : undefined,
      };
    });
    return {
      changes,
      nextCursor: changes.at(-1)?.seq ?? q.cursor,
      hasMore: journal.length > q.limit,
    };
  }
}
@Module({ controllers: [FieldController], providers: [FieldStore] })
export class FieldModule {}
