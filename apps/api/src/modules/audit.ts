import type { Prisma } from "../generated/prisma/client.js";
export function audit(
  tx: Prisma.TransactionClient,
  action:
    | "LOGIN"
    | "LOGOUT"
    | "REVOKE_ALL"
    | "BOOTSTRAP"
    | "SETTINGS"
    | "DISABLE_PUBLISHING",
  requestId: string,
  actorId?: string,
) {
  return tx.auditEvent.create({
    data: { actorId, action, requestId, outcome: actorId ? "OK" : "DENIED" },
  });
}
