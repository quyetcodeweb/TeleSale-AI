import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  NotFoundException,
  Patch,
  Post,
  Req,
} from "@nestjs/common";
import { ApiCookieAuth, ApiProperty, ApiOkResponse } from "@nestjs/swagger";
import { IsInt, Min, Max } from "class-validator";
import { Database } from "../db.js";
import { disableManual } from "./marketing/publishing.js";
import { audit, AuditController } from "./audit.js";
import { Current, type Actor, type Context } from "./security.js";
class Limit {
  @ApiProperty({ minimum: 0, maximum: 100 })
  @IsInt()
  @Min(0)
  @Max(100)
  aiDailyLimit!: number;
}
class Settings extends Limit {
  @ApiProperty() liveMode!: boolean;
  @ApiProperty() publishingEnabled!: boolean;
  @ApiProperty() timezone!: string;
  @ApiProperty() mapProvider!: string;
}
const select = {
  timezone: true,
  liveMode: true,
  publishingEnabled: true,
  aiDailyLimit: true,
  mapProvider: true,
};
@Controller("settings")
@ApiCookieAuth()
export class SettingsController {
  constructor(private readonly db: Database) {}
  @Get()
  @ApiOkResponse({ type: Settings })
  async get(@Current() actor: Actor) {
    const row = await this.db.client.ownerSettings.findUnique({
      where: { ownerId: actor.id },
      select,
    });
    if (!row) throw new NotFoundException();
    return row;
  }
  @Patch()
  @ApiOkResponse({ type: Settings })
  update(@Current() actor: Actor, @Body() body: Limit, @Req() req: Context) {
    return this.change(actor, req.requestId, {
      aiDailyLimit: body.aiDailyLimit,
    });
  }
  @Post("publishing/disable")
  @HttpCode(200)
  @ApiOkResponse({ type: Settings })
  disable(@Current() actor: Actor, @Req() req: Context) {
    return this.change(actor, req.requestId, { publishingEnabled: false });
  }
  private change(
    actor: Actor,
    requestId: string,
    data: { aiDailyLimit: number } | { publishingEnabled: false },
  ) {
    return this.db.client.$transaction(async (tx) => {
      if ("publishingEnabled" in data) {
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${actor.id}))`;
        await disableManual(tx, actor.id);
      }
      const result = await tx.ownerSettings.updateMany({
        where: { ownerId: actor.id },
        data,
      });
      if (!result.count) throw new NotFoundException();
      await audit(
        tx,
        "aiDailyLimit" in data ? "SETTINGS" : "DISABLE_PUBLISHING",
        requestId,
        actor.id,
      );
      return tx.ownerSettings.findUniqueOrThrow({
        where: { ownerId: actor.id },
        select,
      });
    });
  }
}
@Module({ controllers: [SettingsController, AuditController] })
export class SettingsModule {}
