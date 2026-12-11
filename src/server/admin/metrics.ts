import { statfs } from "node:fs/promises";
import path from "node:path";
import { db } from "../db";

/**
 * Admin dashboard metrics from real data only. Items that depend on later phases (revenue,
 * subscriptions, generation jobs, provider costs) are returned as `null` and shown as
 * "Not available yet", never as invented numbers.
 */
export async function getAdminMetrics() {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const [totalCustomers, activeCustomers30d, newRegistrations7d, suspended, projectsByStudio, assets, failedLogins24h, dbOk] = await Promise.all([
    db.user.count({ where: { status: { not: "DELETED" }, roles: { none: { role: { isStaff: true } } } } }),
    db.user.count({ where: { status: "ACTIVE", lastLoginAt: { gte: new Date(now - 30 * day) }, roles: { none: { role: { isStaff: true } } } } }),
    db.user.count({ where: { createdAt: { gte: new Date(now - 7 * day) }, status: { not: "DELETED" } } }),
    db.user.count({ where: { status: "SUSPENDED" } }),
    db.project.groupBy({ by: ["studio"], where: { deletedAt: null }, _count: { _all: true } }),
    db.uploadedAsset.aggregate({ where: { deletedAt: null }, _sum: { sizeBytes: true }, _count: { _all: true } }),
    db.auditLog.count({ where: { action: "auth.login.failed", createdAt: { gte: new Date(now - day) } } }),
    db.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`.then(() => true).catch(() => false),
  ]);

  let disk: { freeBytes: number; totalBytes: number } | null = null;
  try {
    const s = await statfs(path.resolve(/*turbopackIgnore: true*/ process.env.LOCAL_STORAGE_DIR || "."));
    disk = { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
  } catch {
    disk = null;
  }

  const studio = { LIVE_ACTION: 0, ANIMATION: 0, ADVERTISING: 0 };
  for (const r of projectsByStudio) studio[r.studio] = r._count._all;

  return {
    totalCustomers,
    activeCustomers30d,
    newRegistrations7d,
    suspended,
    projects: studio,
    storage: { files: assets._count._all, bytes: assets._sum.sizeBytes ?? 0, disk },
    failedLogins24h,
    health: { database: dbOk },
    // Later phases:
    activeSubscriptions: null,
    revenue: null,
    creditPurchases: null,
    generationJobs: null,
    providerCosts: null,
  };
}
