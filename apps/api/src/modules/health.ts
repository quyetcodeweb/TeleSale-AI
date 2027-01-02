import {
  Controller,
  SetMetadata,
  Get,
  Module,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ApiOkResponse, ApiProperty } from "@nestjs/swagger";
import { Database } from "../db.js";
import { Public } from "./security.js";
export class Health {
  @ApiProperty({ enum: ["ok"] }) status!: "ok";
}
@SetMetadata("probe", true)
@Controller()
class HealthController {
  constructor(private readonly db: Database) {}
  @Public() @Get("health") @ApiOkResponse({ type: Health }) health(): Health {
    return { status: "ok" };
  }
  @Public() @Get("ready") @ApiOkResponse({ type: Health }) async ready() {
    try {
      await this.db.checkReady();
      return this.health();
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
@Module({ controllers: [HealthController] })
export class HealthModule {}
