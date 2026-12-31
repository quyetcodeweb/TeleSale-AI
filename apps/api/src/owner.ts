import { randomUUID } from "node:crypto";
import { hash, argon2id } from "argon2";
import { connect } from "./db.js";
import { audit } from "./modules/audit.js";
import { localDatabase } from "./config.js";

const result = localDatabase.safeParse(process.env.MIGRATION_URL);
if (!result.success) throw new Error("Thiếu cấu hình DB cục bộ.");
const url = result.data;
const db = connect(url);
try {
  if (process.argv[2] === "status") {
    if ((await db.user.count()) === 0) process.exitCode = 3;
  } else if (process.argv[2] === "create") {
    const loginName = process.env.OWNER_LOGIN;
    const password = process.env.OWNER_PASSPHRASE;
    delete process.env.OWNER_PASSPHRASE;
    if (
      !loginName ||
      !/^[a-z0-9_-]{3,32}$/.test(loginName) ||
      !password ||
      password.trim().length < 16 ||
      password.length > 128
    )
      throw Error();
    const passwordHash = await hash(password, { type: argon2id });
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { loginName, passwordHash, settings: { create: {} } },
      });
      await audit(tx, "BOOTSTRAP", randomUUID(), user.id);
    });
  } else if (process.argv[2] === "revoke") {
    await db.$transaction(async (tx) => {
      const owner = await tx.user.findFirstOrThrow();
      await tx.session.updateMany({
        where: { userId: owner.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await audit(tx, "REVOKE_ALL", randomUUID(), owner.id);
    });
  } else throw Error();
  if (process.argv[2] !== "status")
    console.log("Đã cập nhật tài khoản cục bộ.");
} catch {
  console.error(
    "Không thể thực hiện. Kiểm tra DB, tài khoản hiện có và yêu cầu mật khẩu.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
