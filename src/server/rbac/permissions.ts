import { db } from "../db";
import type { PermissionKey } from "./catalog";

/** Effective permissions = union of permissions across the user's roles. Always read from the DB. */
export async function getUserPermissions(userId: string): Promise<Set<PermissionKey>> {
  const rows = await db.rolePermission.findMany({
    where: { role: { users: { some: { userId } } } },
    select: { permission: { select: { key: true } } },
  });
  return new Set(rows.map((r) => r.permission.key as PermissionKey));
}

export async function getUserRoleKeys(userId: string): Promise<string[]> {
  const rows = await db.userRole.findMany({ where: { userId }, select: { role: { select: { key: true } } } });
  return rows.map((r) => r.role.key);
}

export async function hasPermission(userId: string, permission: PermissionKey): Promise<boolean> {
  return (await getUserPermissions(userId)).has(permission);
}
