import { db } from "./db";
import type { Prisma } from "../generated/prisma/client";

export type RequestMeta = { ipAddress?: string | null; userAgent?: string | null };

export type AuditEntry = RequestMeta & {
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
};

/** Append-only audit trail. Never put passwords, tokens or secrets in `metadata`. */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent?.slice(0, 500) ?? null,
      ...(entry.metadata !== undefined ? { metadata: entry.metadata } : {}),
    },
  });
}
