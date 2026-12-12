import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import type { Prisma } from "../../generated/prisma/client";

/** Admin customer management. Callers must already have checked the relevant permission. */

export const PAGE_SIZE = 25;

export type CustomerFilter = { q?: string; status?: "ACTIVE" | "SUSPENDED"; page?: number; staff?: boolean };

export async function listUsers(filter: CustomerFilter) {
  const q = filter.q?.trim();
  const where: Prisma.UserWhereInput = {
    status: filter.status ?? { not: "DELETED" },
    ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } : {}),
    ...(filter.staff === undefined ? {} : filter.staff ? { roles: { some: { role: { isStaff: true } } } } : { roles: { none: { role: { isStaff: true } } } }),
  };
  const page = Math.max(1, filter.page ?? 1);
  const [total, users] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, email: true, name: true, status: true, emailVerifiedAt: true, totpEnabledAt: true, lastLoginAt: true, createdAt: true,
        roles: { select: { role: { select: { key: true, name: true, isStaff: true } } } },
        _count: { select: { projects: { where: { deletedAt: null } }, assets: { where: { deletedAt: null } } } },
      },
    }),
  ]);
  return { total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), users };
}

export function getUserDetail(id: string) {
  return db.user.findFirst({
    where: { id, status: { not: "DELETED" } },
    select: {
      id: true, email: true, name: true, status: true, suspendedReason: true, suspendedAt: true, emailVerifiedAt: true,
      totpEnabledAt: true, lastLoginAt: true, failedLoginCount: true, lockedUntil: true, createdAt: true, profile: true, creditBalance: true,
      roles: { select: { role: { select: { id: true, key: true, name: true, isStaff: true } } } },
      _count: { select: { projects: { where: { deletedAt: null } }, assets: { where: { deletedAt: null } }, sessions: true } },
    },
  });
}

export const adminEditSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  companyName: z.string().trim().max(120).optional().transform((v) => v || null),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || /^[A-Z]{2}$/.test(v), "Use a 2-letter country code"),
});

/** Admins may edit only these fields. Email, password and 2FA stay under the customer's control. */
export async function adminEditUser(actorId: string, id: string, input: unknown, meta: RequestMeta) {
  const parsed = adminEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { name, ...profile } = parsed.data;
  const user = await db.user.findFirst({ where: { id, status: { not: "DELETED" } } });
  if (!user) return { ok: false as const, error: "Customer not found" };
  await db.user.update({ where: { id }, data: { name, profile: { upsert: { create: profile, update: profile } } } });
  await writeAudit({ ...meta, actorId, action: "admin.customer.edited", targetType: "User", targetId: id, metadata: { fields: Object.keys(parsed.data) } });
  return { ok: true as const };
}

async function isLastSuperAdmin(userId: string) {
  const supers = await db.userRole.findMany({ where: { role: { key: "SUPER_ADMIN" }, user: { status: "ACTIVE" } }, select: { userId: true } });
  return supers.length === 1 && supers[0]!.userId === userId;
}

/** Suspends an account (reason required) and signs it out everywhere. */
export async function suspendUser(actorId: string, id: string, reason: string, meta: RequestMeta) {
  const r = reason.trim();
  if (r.length < 5) return { ok: false as const, error: "Give a reason (at least 5 characters)" };
  if (id === actorId) return { ok: false as const, error: "You cannot suspend your own account" };
  if (await isLastSuperAdmin(id)) return { ok: false as const, error: "The last active Super Admin cannot be suspended" };
  const user = await db.user.findFirst({ where: { id, status: "ACTIVE" } });
  if (!user) return { ok: false as const, error: "Only active accounts can be suspended" };
  await db.$transaction([
    db.user.update({ where: { id }, data: { status: "SUSPENDED", suspendedReason: r.slice(0, 500), suspendedAt: new Date() } }),
    db.session.deleteMany({ where: { userId: id } }),
  ]);
  await writeAudit({ ...meta, actorId, action: "admin.customer.suspended", targetType: "User", targetId: id, metadata: { reason: r.slice(0, 500) } });
  return { ok: true as const };
}

export async function reactivateUser(actorId: string, id: string, meta: RequestMeta) {
  const res = await db.user.updateMany({ where: { id, status: "SUSPENDED" }, data: { status: "ACTIVE", suspendedReason: null, suspendedAt: null } });
  if (res.count !== 1) return { ok: false as const, error: "Only suspended accounts can be reactivated" };
  await writeAudit({ ...meta, actorId, action: "admin.customer.reactivated", targetType: "User", targetId: id });
  return { ok: true as const };
}

/** Viewing a customer's projects is permitted for support, and always audited. */
export async function viewUserProjects(actorId: string, id: string, meta: RequestMeta) {
  const projects = await db.project.findMany({
    where: { ownerId: id, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: { id: true, title: true, studio: true, visualStyle: true, status: true, updatedAt: true },
  });
  await writeAudit({ ...meta, actorId, action: "admin.customer.projects_viewed", targetType: "User", targetId: id, metadata: { count: projects.length } });
  return projects;
}

// ───────────────────────────── Staff roles ─────────────────────────────

/** Grants a role. Only holders of `roles.manage` (Super Admins) may call this. */
export async function grantRole(actorId: string, userId: string, roleKey: string, meta: RequestMeta) {
  const [role, user] = await Promise.all([
    db.role.findUnique({ where: { key: roleKey } }),
    db.user.findFirst({ where: { id: userId, status: "ACTIVE" } }),
  ]);
  if (!role || !user) return { ok: false as const, error: "User or role not found" };
  if (!user.emailVerifiedAt) return { ok: false as const, error: "The user must verify their email first" };
  await db.userRole.upsert({
    where: { userId_roleId: { userId, roleId: role.id } },
    create: { userId, roleId: role.id, grantedBy: actorId },
    update: {},
  });
  await writeAudit({ ...meta, actorId, action: "rbac.role.granted", targetType: "User", targetId: userId, metadata: { role: roleKey } });
  return { ok: true as const };
}

export async function revokeRole(actorId: string, userId: string, roleKey: string, meta: RequestMeta) {
  if (roleKey === "CUSTOMER") return { ok: false as const, error: "The customer role cannot be removed" };
  if (roleKey === "SUPER_ADMIN" && (await isLastSuperAdmin(userId))) return { ok: false as const, error: "The last active Super Admin cannot be removed" };
  if (roleKey === "SUPER_ADMIN" && userId === actorId) return { ok: false as const, error: "You cannot remove your own Super Admin role" };
  const role = await db.role.findUnique({ where: { key: roleKey } });
  if (!role) return { ok: false as const, error: "Role not found" };
  const res = await db.userRole.deleteMany({ where: { userId, roleId: role.id } });
  if (res.count === 0) return { ok: false as const, error: "The user does not have that role" };
  // Removing a staff role signs the user out of the admin panel immediately.
  await db.session.updateMany({ where: { userId }, data: { adminUnlockedAt: null } });
  await writeAudit({ ...meta, actorId, action: "rbac.role.revoked", targetType: "User", targetId: userId, metadata: { role: roleKey } });
  return { ok: true as const };
}

export function listRoles() {
  return db.role.findMany({
    orderBy: { name: "asc" },
    include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
  });
}
