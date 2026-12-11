import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { validateSession, SESSION_TTL_MS, PENDING_2FA_TTL_MS, type SessionUser } from "./service";
import { getUserPermissions } from "../rbac/permissions";
import type { PermissionKey } from "../rbac/catalog";
import type { RequestMeta } from "../audit";

/**
 * Next.js glue for sessions: cookie handling and route guards.
 * The session cookie is HttpOnly, SameSite=Lax and Secure in production. It holds a random token;
 * the database stores only its SHA-256 hash.
 */
export const SESSION_COOKIE = "cf_session";
export const PENDING_2FA_COOKIE = "cf_2fa";

const cookieBase = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/** Carries the "Remember me" choice across the 2FA step. Holds only "1"/"0", never credentials. */
export const REMEMBER_COOKIE = "cf_remember";

/**
 * `remember` = persistent cookie (survives browser restarts, up to the session TTL).
 * Otherwise a browser-session cookie that is dropped when the browser closes.
 */
export async function setSessionCookie(token: string, remember = true) {
  (await cookies()).set(SESSION_COOKIE, token, remember ? { ...cookieBase, maxAge: SESSION_TTL_MS / 1000 } : cookieBase);
}

export async function setPending2faCookie(token: string, remember = true) {
  const store = await cookies();
  store.set(PENDING_2FA_COOKIE, token, { ...cookieBase, maxAge: PENDING_2FA_TTL_MS / 1000 });
  store.set(REMEMBER_COOKIE, remember ? "1" : "0", { ...cookieBase, maxAge: PENDING_2FA_TTL_MS / 1000 });
}

/** Reads and clears the remember choice saved before the 2FA step (defaults to remembering). */
export async function takeRememberChoice(): Promise<boolean> {
  const store = await cookies();
  const value = store.get(REMEMBER_COOKIE)?.value;
  store.delete(REMEMBER_COOKIE);
  return value !== "0";
}

export async function clearAuthCookies() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(PENDING_2FA_COOKIE);
  store.delete(REMEMBER_COOKIE);
}

export async function requestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return { ipAddress: forwarded || h.get("x-real-ip") || null, userAgent: h.get("user-agent") };
}

/** Current session, de-duplicated per request. Returns null when signed out. */
export const getSession = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return validateSession(token);
});

export async function getCurrentUser(): Promise<SessionUser | null> {
  return (await getSession())?.user ?? null;
}

/** Use in pages, layouts and Server Actions that require a signed-in user. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Renders 404 unless the signed-in user holds the permission. A 404 (rather than 403) avoids
 * revealing that an admin route exists. (`forbidden()` is still experimental in Next.js 16.)
 */
export async function requirePermission(permission: PermissionKey): Promise<SessionUser> {
  const user = await requireUser();
  const perms = await getUserPermissions(user.id);
  if (!perms.has(permission)) notFound();
  return user;
}
