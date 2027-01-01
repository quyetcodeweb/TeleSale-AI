import {
  Module,
  ValidationPipe,
  Catch,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { randomUUID } from "node:crypto";
import { CrmPolicy } from "./modules/crm/privacy.js";
type ServerOptions = { key: Buffer; cert: Buffer };
import type { Response, NextFunction } from "express";
import helmet from "helmet";
import { DashboardModule } from "./modules/dashboard.js";
import { SalesModule } from "./modules/sales.js";
import { MarketingModule } from "./modules/marketing/module.js";
import { FieldModule } from "./modules/field/controller.js";
import { sameWifi, runtime } from "./config.js";
import { DatabaseModule } from "./db.js";
import { HealthModule } from "./modules/health.js";
import { SettingsModule } from "./modules/settings.js";
import { AuthModule } from "./modules/auth.js";
import { SecurityGuard, SESSION, type Context } from "./modules/security.js";

const errors: Record<number, [string, string]> = {
  400: ["BAD_INPUT", "Kiểm tra lại dữ liệu đã nhập."],
  401: [
    "UNAUTHORIZED",
    "Thông tin đăng nhập không đúng hoặc phiên đã hết hạn.",
  ],
  403: ["FORBIDDEN", "Yêu cầu không được phép. Hãy tải lại trang."],
  404: ["NOT_FOUND", "Không tìm thấy mục này."],
  409: ["CONFLICT", "Dữ liệu đã thay đổi."],
  413: ["TOO_LARGE", "Dữ liệu vượt giới hạn."],
  429: ["RATE_LIMIT", "Quá nhiều yêu cầu. Thử lại sau một phút."],
  503: ["UNAVAILABLE", "Chưa kết nối được dịch vụ."],
};
@Catch()
class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp(),
      res = http.getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const [code, message] = errors[status] ?? [
      "SERVER_ERROR",
      "Có lỗi khi xử lý yêu cầu.",
    ];
    if (status === 429) res.setHeader("Retry-After", "60");
    res
      .status(status)
      .json({ code, message, requestId: http.getRequest<Context>().requestId });
  }
}
@Module({
  imports: [
    DatabaseModule,
    HealthModule,
    AuthModule,
    SettingsModule,
    DashboardModule,
    SalesModule,
    FieldModule,
    MarketingModule,
  ],
  providers: [CrmPolicy, { provide: APP_GUARD, useClass: SecurityGuard }],
})
class AppModule {}
export async function createApp(httpsOptions?: ServerOptions) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    httpsOptions,
    logger: false,
    abortOnError: false,
  });
  app.setGlobalPrefix("api/v1");
  app.disable("x-powered-by");
  const config = runtime();
  const render = "RENDER" in config;
  app.use(helmet(render ? {} : { strictTransportSecurity: false }));
  app.use((req: Context, res: Response, next: NextFunction) => {
    req.requestId = randomUUID();
    res.setHeader("X-Request-Id", req.requestId);
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  if (render || config.WIFI_PREVIEW === "true") {
    const origin = new URL(config.APP_ORIGIN);
    app.use((req: Context, res: Response, next: NextFunction) => {
      if (
        !(
          render &&
          req.method === "GET" &&
          ["/api/v1/health", "/api/v1/ready"].includes(req.path)
        ) &&
        (req.headers.host !== origin.host ||
          (!render &&
            !sameWifi(origin.hostname, req.socket.remoteAddress ?? "")))
      ) {
        res.status(403).json({
          code: "FORBIDDEN",
          message: "Yêu cầu ngoài phạm vi thử nghiệm.",
          requestId: req.requestId,
        });
        return;
      }
      next();
    });
  }
  app.useBodyParser("json", { limit: "16kb", strict: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ErrorFilter());
  return app;
}
export function specification(app: NestExpressApplication) {
  const doc = new DocumentBuilder()
    .setTitle("TeleSales AI")
    .setVersion("1.0")
    .setDescription(
      "HTTPS cục bộ. Lấy CSRF qua GET /api/v1/auth/csrf trước mỗi thao tác ghi. Gửi cùng cookie, Origin và header x-csrf-token.",
    )
    .addCookieAuth(SESSION)
    .build();
  return SwaggerModule.createDocument(app, doc);
}
