import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiProperty, ApiOkResponse, ApiCookieAuth } from "@nestjs/swagger";
import { IsString, Length, Matches } from "class-validator";
import type { Response } from "express";
import { parse } from "cookie";
import { verify } from "argon2";
import { Database } from "../db.js";
import { audit } from "./audit.js";
import {
  Public,
  Current,
  CSRF,
  SESSION,
  token,
  digest,
  cookieOptions,
  type Context,
  type Actor,
} from "./security.js";

class LoginInput {
  @ApiProperty() @Matches(/^[a-z0-9_-]{3,32}$/) loginName!: string;
  @ApiProperty({ writeOnly: true })
  @IsString()
  @Length(1, 128)
  password!: string;
}
class Profile {
  @ApiProperty() loginName!: string;
}
class Challenge {
  @ApiProperty() csrfToken!: string;
}
@Controller("auth")
class AuthController {
  constructor(private readonly db: Database) {}
  @Get("csrf")
  @Public()
  @ApiOkResponse({ type: Challenge })
  challenge(@Req() req: Context, @Res({ passthrough: true }) res: Response) {
    const current = parse(req.headers.cookie ?? "")[CSRF];
    const csrfToken =
      current && /^[\w-]{43}$/.test(current) ? current : token();
    res.cookie(CSRF, csrfToken, cookieOptions);
    return { csrfToken };
  }
  @Post("login")
  @Public()
  @HttpCode(200)
  @ApiOkResponse({ type: Profile })
  async login(
    @Body() input: LoginInput,
    @Req() req: Context,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.db.client.user.findFirst();
    if (
      !owner ||
      !(await verify(owner.passwordHash, input.password)) ||
      input.loginName !== owner.loginName ||
      owner.status !== "ACTIVE"
    ) {
      await audit(this.db.client, "LOGIN", req.requestId);
      throw new UnauthorizedException();
    }
    const raw = token();
    const maxAge = 12 * 60 * 60 * 1000;
    const previous = parse(req.headers.cookie ?? "")[SESSION];
    await this.db.client.$transaction(async (tx) => {
      if (previous)
        await tx.session.updateMany({
          where: {
            userId: owner.id,
            tokenDigest: digest(previous),
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      await tx.session.create({
        data: {
          userId: owner.id,
          tokenDigest: digest(raw),
          expiresAt: new Date(Date.now() + maxAge),
        },
      });
      await audit(tx, "LOGIN", req.requestId, owner.id);
    });
    res.cookie(SESSION, raw, { ...cookieOptions, maxAge });
    res.clearCookie(CSRF, cookieOptions);
    return { loginName: owner.loginName };
  }
  @Get("me")
  @ApiCookieAuth()
  @ApiOkResponse({ type: Profile })
  me(@Current() actor: Actor) {
    return { loginName: actor.loginName };
  }
  @Post("logout")
  @ApiCookieAuth()
  @HttpCode(204)
  async logout(
    @Current() actor: Actor,
    @Req() req: Context,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.db.client.$transaction(async (tx) => {
      await tx.session.update({
        where: { id: actor.sessionId, userId: actor.id },
        data: { revokedAt: new Date() },
      });
      await audit(tx, "LOGOUT", req.requestId, actor.id);
    });
    res.clearCookie(SESSION, cookieOptions);
    res.clearCookie(CSRF, cookieOptions);
  }
}
@Module({ controllers: [AuthController] })
export class AuthModule {}
