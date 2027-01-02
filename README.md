# TeleSales AI

## Bản đồ và hồ sơ cá nhân

Tìm ghim theo tên có dấu hoặc không dấu. Khi có GPS, chọn **Gần tôi** để sắp xếp theo khoảng cách đường thẳng. Nút khung ngắm dưới nút thu nhỏ hiển thị tất cả ghim phù hợp.

Hồ sơ riêng cho phép lưu thông tin được phép sử dụng và sửa ghim khi chưa bật tư vấn. Hồ sơ này không tự cấp quyền liên hệ hay xuất Excel. Rút đồng ý sẽ xóa ghim và khảo sát.

Trong **Kho kiến thức → Nhập tệp**, chọn TXT hoặc Markdown UTF-8 tối đa 12 KB. Xem lại văn bản trước khi lưu. Tối đa 20 mục mỗi lần, mỗi mục tối đa 800 ký tự. Dòng trống phân tách các mục. Mục trùng trong cùng chủ đề được bỏ qua. Nội dung lưu ở chế độ nội bộ, chưa xác minh.

M8 dành cho một chủ tài khoản. Next.js xuất giao diện tĩnh, NestJS phục vụ giao diện và REST API cùng nguồn HTTPS. PostgreSQL, PostGIS và Prisma quản lý dữ liệu. CRM riêng cần cấu hình khóa và quyền phù hợp. Tiếp nhận hồ sơ công khai và tự động đăng bài vẫn tắt.

Trong Bản đồ, bấm **Vị trí của tôi** để đo tối đa 12 giây. Nếu sai số trên 35 m, chạm bản đồ để đặt ghim chính xác hơn. Khi tạo hồ sơ, kiểm tra tên đường và số nhà trước khi lưu. Lớp vệ tinh dùng ảnh Sentinel-2 năm 2021 và đường, viền nhà từ OpenFreeMap khi có dữ liệu. Chọn ghim rồi xác nhận để mở ảnh vệ tinh trong Google Maps.

Sau khi chuẩn bị DB thử và trình duyệt, chạy `pnpm verify:local` để kiểm tra bản dựng, PostGIS, CRM mã hóa bằng khóa tạm và các luồng trình duyệt. Chỉ dùng dữ liệu giả trong môi trường phát triển.

## 1. Công cụ

Node 24.24.0, pnpm 12.31.0, PostgreSQL 18 có PostGIS 3.7 và chứng chỉ HTTPS cục bộ cho localhost. Trong PowerShell tại thư mục gốc, nếu đã dùng công cụ cục bộ của workspace, thêm chúng vào PATH cho phiên hiện tại.

```powershell
$env:PATH = "$PWD\.tools\node_modules\node-win-x64\bin;$PWD\.tools\node_modules\@pnpm\exe.win32-x64;$env:PATH"
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:CHECKPOINT_DISABLE = '1'
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm --filter @tsai/api generate
pnpm check
node scripts/licenses.mjs
node scripts/check-export.mjs
```

Nếu clone mới, cài đúng Node và pnpm trước bước trên. `.tools` và `.local` là thư mục riêng tại máy, không lưu trong Git. Không sao chép thư mục dữ liệu của một cluster khác. `pnpm check` chạy lint, typecheck, test và build. `generate` tạo Prisma Client sau khi cài mới hoặc đổi schema.

## 2. DB thử và TLS

**Workspace đã chuẩn bị** dùng cụm độc lập tại `.local/pgdata`. Kiểm tra trước khi khởi động, chỉ chạy lệnh start nếu cụm chưa chạy. Không dùng dịch vụ PostgreSQL có sẵn trên cổng 5432.

```powershell
.tools\pgsql\bin\pg_ctl.exe status -D .local/pgdata
.tools\pgsql\bin\pg_ctl.exe start -D .local/pgdata -l .local/postgres.log -w
```

**Máy mới** cần một cluster dùng riêng cho dự án trên 127.0.0.1. Có thể dùng image `postgis/postgis:18-3.7` khi Docker khả dụng. Tạo các DB trống `ts_dev`, `ts_test` và `ts_restore` bằng tài khoản migration được phép bật PostGIS. Tạo role LOGIN `ts_app` chỉ có quyền kết nối ban đầu, mật khẩu ngẫu nhiên riêng, không phải chủ database. Tham khảo bước DB trong [CI](.github/workflows/ci.yml). Dùng chứng chỉ tin cậy cho localhost và khóa PEM ở `.local/dev.crt`, `.local/dev.key`. Không tự thêm chứng chỉ vào kho tin cậy của hệ điều hành.

Trong `.local` tạo từng cặp tệp sau cho các profile dev, test, restore. Thay phần giữ chỗ bằng giá trị trên máy. Tên DB khớp profile. Mẫu đầy đủ các cờ ở [.env.example](.env.example). Các cờ bị khóa false.

```dotenv
# dev.env
DATABASE_URL=postgresql://ts_app:<encoded-password>@127.0.0.1:55483/ts_dev
APP_ORIGIN=https://localhost:3443
TLS_CERT=../../.local/dev.crt
TLS_KEY=../../.local/dev.key

# dev-migrate.env
MIGRATION_URL=postgresql://<migration-role>:<encoded-password>@127.0.0.1:55483/ts_dev
```

Các đường dẫn TLS tính từ apps/api. Chỉ dùng local, không bật cổng ra LAN hoặc public internet. URL không có tham số truy vấn. Tài khoản migration không đi vào tiến trình chạy ứng dụng.

## 3. Chạy ứng dụng

```powershell
node scripts/local.mjs dev migrate
node scripts/local.mjs dev grant
.\scripts\init-owner.ps1
node scripts/local.mjs dev start
```

Bước tạo owner chỉ chạy một lần. Chọn bí danh 3–32 ký tự thường ASCII, số, dấu gạch dưới hoặc gạch ngang. Nhập passphrase riêng 16–128 ký tự tại prompt ẩn trên máy. Không đưa mật khẩu vào lệnh, Git hoặc chat. Mở [ứng dụng](https://localhost:3443) và kiểm tra [readiness](https://localhost:3443/api/v1/ready). Trình duyệt có thể chưa tin cậy chứng chỉ tự ký của máy thử. Dùng chứng chỉ đã được duyệt để kiểm thử PWA. Không tắt kiểm tra TLS toàn máy.

Ctrl+C dừng Nest. Lệnh `node scripts/local.mjs dev owner revoke` thu hồi mọi phiên. Khi không dùng nữa, dừng riêng DB thử bằng `.tools\pgsql\bin\pg_ctl.exe stop -D .local/pgdata -m fast`.

## 4. Kiểm thử dữ liệu giả

```powershell
node scripts/local.mjs test migrate
node scripts/local.mjs test grant
node scripts/local.mjs test integration
```

Integration chỉ dùng `ts_test`, tạo hoặc cập nhật mật khẩu ngẫu nhiên cho owner fixture và vô hiệu hóa phiên thử. Không cấp URL của hệ thống thật. [OpenAPI](packages/contracts/openapi.json) và kiểu dùng chung được tạo lại bằng `node scripts/local.mjs test contracts` sau build. Không mở Swagger UI công khai. Khi thay đổi migration, backup DB thử bằng pg_dump và thử pg_restore vào DB trống độc lập, so sánh ràng buộc, số bản ghi và PostGIS. Không reset DB đang dùng.

Kiểm thử trình duyệt dùng Playwright với Chromium và WebKit. Chạy sau integration trên máy có `.local/test.env`, `.local/test-migrate.env` và chứng chỉ thử.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\.tools\browsers"
pnpm exec playwright install chromium --only-shell webkit
node scripts/e2e.mjs
node scripts/local.mjs test owner revoke
```

E2E đổi mật khẩu ngẫu nhiên cho fixture trong ts_test, thử cả khi giảm chuyển động, tạo ảnh trong test-results và dừng tiến trình thử cổng 35443. Cấu hình tin cậy thử nghiệm chỉ có hiệu lực trong trình duyệt của bài kiểm tra. Khi máy chủ Wi-Fi hoạt động, chạy `node scripts/check-iphone.mjs` để kiểm tra HTTPS từ chính máy tính.
