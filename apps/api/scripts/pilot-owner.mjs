// Run on the owner's machine only. Do not put admin access into a web service.
import { randomUUID } from "node:crypto";
import { hash, argon2id } from "argon2";
import pg from "pg";
import { pooler } from "../dist/cloud.js";

const candidate = pooler("postgres").safeParse(process.env.PILOT_ADMIN_URL);
if (
  !candidate.success ||
  new URL(candidate.data).username !==
    "postgres." + process.env.PILOT_PROJECT_REF
) {
  throw new Error("Cần URL session pooler của dự án thử đã duyệt.");
}
const client = new pg.Client({
  connectionString: candidate.data,
  connectionTimeoutMillis: 8000,
  ssl: {
    rejectUnauthorized: true,
    ca: process.env.SUPABASE_CA?.replaceAll("\\n", "\n"),
  },
});
try {
  const action = process.argv[2];
  await client.connect();
  await client.query("BEGIN");
  let id;
  if (action === "create") {
    const login = process.env.OWNER_LOGIN,
      secret = process.env.OWNER_PASSPHRASE;
    delete process.env.OWNER_PASSPHRASE;
    if (
      !login ||
      !/^[a-z0-9_-]{3,32}$/.test(login) ||
      !secret ||
      secret.trim().length < 16 ||
      secret.length > 128
    )
      throw Error();
    const result = await client.query(
      "INSERT INTO telesales.users(login_name,password_hash,updated_at) VALUES ($1,$2,now()) RETURNING id",
      [login, await hash(secret, { type: argon2id })],
    );
    id = result.rows[0].id;
    await client.query(
      "INSERT INTO telesales.owner_settings(owner_id,updated_at) VALUES ($1,now())",
      [id],
    );
  } else if (action === "revoke") {
    const owner = await client.query("SELECT id FROM telesales.users");
    if (owner.rowCount !== 1) throw Error();
    id = owner.rows[0].id;
    await client.query(
      "UPDATE telesales.sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
      [id],
    );
  } else throw Error();
  await client.query(
    "INSERT INTO telesales.audit_events(actor_id,action,outcome,request_id) VALUES ($1,$2,'OK',$3)",
    [id, action === "create" ? "BOOTSTRAP" : "REVOKE_ALL", randomUUID()],
  );
  await client.query("COMMIT");
  console.log("Đã cập nhật tài khoản thử nghiệm.");
} catch {
  await client.query("ROLLBACK").catch(() => {});
  console.error(
    "Không thể cập nhật tài khoản. Kiểm tra quyền, kết nối và điều kiện khởi tạo.",
  );
  process.exitCode = 1;
} finally {
  await client.end();
}
