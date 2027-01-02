import {
  Injectable,
  SetMetadata,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
  createParamDecorator,
  type ExecutionContext,
  type CanActivate,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { createHash, randomBytes } from "node:crypto";
import { parse } from "cookie";
import type { Request } from "express";
import { Database } from "../db.js";
import { runtime } from "../config.js";
import { CrmPolicy, type Access } from "./crm/privacy.js";

export const Public = () => SetMetadata("public", true);
export const SESSION = "__Host-tsai";
export const CSRF = "__Host-csrf";
export const cookieOptions = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "lax",
} as const;
export const token = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export type Actor = { id: string; sessionId: string; loginName: string };
export type Context = Request & {
  actor: Actor;
  requestId: string;
  crm?: Access;
};
export const Current = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<Context>().actor,
);

@Injectable()
export class SecurityGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: Database,
    private readonly policy: CrmPolicy,
  ) {}
  private windowStart = Date.now();
  private count = 0;
  private probes = 0;
  private logins = 0;
  private submissions = 0;
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Context>();
    const cookies = parse(req.headers.cookie ?? "");
    if (Date.now() - this.windowStart >= 60000) {
      this.windowStart = Date.now();
      this.count = 0;
      this.probes = 0;
      this.logins = 0;
      this.submissions = 0;
    }
    // Keep Render's probes independent from the owner's API request budget.
    const probe = this.reflector.get<boolean>("probe", ctx.getClass());
    if ((probe ? ++this.probes : ++this.count) > 240)
      throw new HttpException("rate", 429);
    if (!this.reflector.get<boolean>("public", ctx.getHandler())) {
      const raw = cookies[SESSION];
      if (!raw) throw new UnauthorizedException();
      const session = await this.db.client.session.findUnique({
        where: { tokenDigest: digest(raw) },
        include: {
          user: {
            select: {
              status: true,
              loginName: true,
              settings: {
                select: {
                  liveMode: true,
                  retentionDays: true,
                  crmKeyId: true,
                  crmApprovedAt: true,
                },
              },
            },
          },
        },
      });
      if (
        !session ||
        session.revokedAt ||
        session.expiresAt <= new Date() ||
        session.user.status !== "ACTIVE"
      )
        throw new UnauthorizedException();
      req.actor = {
        id: session.userId,
        sessionId: session.id,
        loginName: session.user.loginName,
      };
      if (ctx.getHandler().name !== "logout") {
        const access = this.policy.resolve(session.user.settings);
        if (access) Object.defineProperty(req, "crm", { value: access });
      }
    }
    if (!["GET", "HEAD"].includes(req.method)) {
      if (
        req.headers.origin !== runtime().APP_ORIGIN ||
        !cookies[CSRF] ||
        cookies[CSRF] !== req.headers["x-csrf-token"]
      )
        throw new ForbiddenException();
      if (!req.actor) {
        const limited =
          ctx.getHandler().name === "submit"
            ? ++this.submissions > 6
            : ++this.logins > 5;
        if (limited) throw new HttpException("rate", 429);
      }
    }
    if (req.crm) await this.policy.expire(req.actor.id, req.requestId);
    return true;
  }
}
