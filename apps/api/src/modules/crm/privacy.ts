import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client.js";
import { Database } from "../../db.js";
import { ContactVault } from "./contact-vault.js";
import type { Tx } from "./core.js";

export function mobileVN(input: string) {
  const compact = input.replace(/[ .()-]/g, "").replace(/^0/, "+84");
  if (!/^\+84[35789]\d{8}$/.test(compact)) throw new BadRequestException();
  return compact;
}
export function contactName(input: string) {
  const value = input.normalize("NFC").trim().replace(/ +/g, " ");
  if (!/^[\p{L}][\p{L}\p{M} .’'-]{0,127}$/u.test(value))
    throw new BadRequestException();
  return value;
}
export type Access = { vault: ContactVault; days: number | null };
type Settings = {
  liveMode: boolean;
  retentionDays: number | null;
  crmKeyId: string | null;
  crmApprovedAt: Date | null;
};
export function keys(env: NodeJS.ProcessEnv) {
  function decode(raw: string | undefined) {
    if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw))
      throw new ServiceUnavailableException();
    const key = Buffer.from(raw, "base64url");
    if (key.toString("base64url") !== raw)
      throw new ServiceUnavailableException();
    return key;
  }
  try {
    return new ContactVault(
      env.CRM_KEY_ID ?? "",
      decode(env.CRM_WRAPPING_KEY),
      decode(env.CRM_LOOKUP_KEY),
    );
  } catch {
    throw new ServiceUnavailableException();
  }
}

export async function cancelFor(tx: Tx, ownerId: string, contactId: string) {
  const where = { ownerId, status: "OPEN" as const, lead: { contactId } };
  const data = { status: "CANCELLED" as const, version: { increment: 1 } };
  await tx.inboxTask.updateMany({ where, data });
  await tx.followUp.updateMany({ where, data });
}
export async function erase(
  tx: Tx,
  ownerId: string,
  row: {
    fixtureName: string;
    id: string;
    doNotContact: boolean;
    contactMethod: "CALL" | "CHAT" | "MEETING";
    retireAt: Date | null;
  },
) {
  const contactId = row.id;
  await cancelFor(tx, ownerId, contactId);
  if (!row.doNotContact)
    await tx.consentEvent.create({
      data: {
        ownerId,
        contactId,
        channel: row.contactMethod,
        action: "WITHDRAWN",
        ...(row.fixtureName.startsWith("CRM-")
          ? { noticeVersion: "CRM-v1" }
          : {}),
      },
    });
  const deletedAt = new Date(),
    version = { increment: 1 };
  await tx.lead.updateMany({
    where: { ownerId, contactId, deletedAt: null },
    data: { deletedAt, version },
  });
  await tx.contact.update({
    where: { id: contactId, ownerId },
    data: {
      deletedAt,
      doNotContact: true,
      fixtureName: "Đã xóa",
      phoneLookup: null,
      identityBox: Prisma.DbNull,
      retireAt: null,
      version,
    },
  });
}

@Injectable()
export class CrmPolicy {
  constructor(private readonly db: Database) {}
  resolve(settings: Settings | null): Access | undefined {
    if (
      !settings ||
      settings.liveMode !== (process.env.LIVE_DATA_ENABLED === "true")
    )
      throw new ServiceUnavailableException();
    if (!settings.liveMode) return undefined;
    if (
      !settings.crmApprovedAt ||
      !settings.crmKeyId ||
      settings.crmKeyId !== process.env.CRM_KEY_ID ||
      (settings.retentionDays !== null && settings.retentionDays < 1)
    )
      throw new ServiceUnavailableException();
    return { vault: keys(process.env), days: settings.retentionDays };
  }
  async expire(ownerId: string, requestId: string) {
    const where = { ownerId, deletedAt: null, retireAt: { lte: new Date() } };
    if (
      !(await this.db.client.contact.findFirst({ where, select: { id: true } }))
    )
      return;
    await this.db.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${ownerId}))`;
        const due = await tx.contact.findMany({
          where,
          select: {
            fixtureName: true,
            id: true,
            doNotContact: true,
            contactMethod: true,
            retireAt: true,
          },
          take: 50,
        });
        for (const row of due) await erase(tx, ownerId, row);
        if (due.length)
          await tx.auditEvent.create({
            data: {
              actorId: ownerId,
              requestId,
              action: "CONTACT_EXPIRE",
              outcome: "OK",
            },
          });
      },
      { timeout: 30000 },
    );
    if (await this.db.client.contact.findFirst({ where, select: { id: true } }))
      throw new ServiceUnavailableException();
  }
}
