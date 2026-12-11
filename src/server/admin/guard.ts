import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { getSession } from "../auth/current";
import { isAdminUnlocked } from "../auth/admin-pin";
import { getUserPermissions } from "../rbac/permissions";
import type { PermissionKey } from "../rbac/catalog";
import type { SessionUser } from "../auth/service";

export type AdminContext =
  | { status: "signed-out" }
  | { status: "locked"; user: SessionUser }
  | { status: "ok"; user: SessionUser; sessionId: string; perms: Set<PermissionKey> };

/**
 * Resolves the admin state for this request: signed out, signed in but PIN-locked, or unlocked.
 * Signed-in users without `admin.access` get a 404 (the admin panel's existence isn't revealed).
 */
export const adminContext = cache(async (): Promise<AdminContext> => {
  const session = await getSession();
  if (!session) return { status: "signed-out" };
  const perms = await getUserPermissions(session.user.id);
  if (!perms.has("admin.access")) notFound();
  if (!(await isAdminUnlocked(session.sessionId))) return { status: "locked", user: session.user };
  return { status: "ok", user: session.user, sessionId: session.sessionId, perms };
});

/** For admin pages: requires an unlocked admin session holding `permission`. */
export async function requireAdmin(permission: PermissionKey) {
  const ctx = await adminContext();
  if (ctx.status !== "ok") redirect("/admin");
  if (!ctx.perms.has(permission)) notFound();
  return ctx;
}

/** For admin Server Actions and route handlers: same checks, returns null instead of redirecting. */
export async function adminActor(permission: PermissionKey): Promise<{ id: string; email: string; perms: Set<PermissionKey> } | null> {
  const session = await getSession();
  if (!session) return null;
  const perms = await getUserPermissions(session.user.id);
  if (!perms.has("admin.access") || !perms.has(permission)) return null;
  if (!(await isAdminUnlocked(session.sessionId))) return null;
  return { id: session.user.id, email: session.user.email, perms };
}
