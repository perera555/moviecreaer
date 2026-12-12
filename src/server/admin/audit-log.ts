import { db } from "../db";
import type { Prisma } from "../../generated/prisma/client";

/** Audit log search for the admin panel and API. Read-only: audit entries are never edited or deleted. */
export type AuditFilter = { action?: string; actor?: string; from?: string; to?: string; page?: number };

export const AUDIT_PAGE_SIZE = 50;

function day(v: string | undefined, endOfDay = false) {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return undefined;
  if (endOfDay) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

export async function searchAudit(f: AuditFilter) {
  const from = day(f.from);
  const to = day(f.to, true);
  const where: Prisma.AuditLogWhereInput = {
    ...(f.action?.trim() ? { action: { startsWith: f.action.trim() } } : {}),
    ...(f.actor?.trim() ? { actor: { email: { contains: f.actor.trim(), mode: "insensitive" } } } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}),
  };
  const page = Math.max(1, f.page ?? 1);
  const [total, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      select: {
        id: true, action: true, targetType: true, targetId: true, ipAddress: true, metadata: true, createdAt: true,
        actor: { select: { email: true } },
      },
    }),
  ]);
  return { total, page, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)), rows };
}
