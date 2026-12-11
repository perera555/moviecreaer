import { db } from "../db";
import { env } from "../env";
import { safeEqual, sha256 } from "../crypto";
import { rateLimit } from "../rate-limit";
import { writeAudit, type RequestMeta } from "../audit";

/** How long one PIN entry keeps the admin panel unlocked for that session. */
export const ADMIN_UNLOCK_TTL_MS = 12 * 60 * 60 * 1000;
export const ADMIN_PIN_MAX_ATTEMPTS = 5;
export const ADMIN_PIN_WINDOW_SECONDS = 15 * 60;

export function adminPinConfigured(): boolean {
  return !!env().ADMIN_PIN;
}

export async function isAdminUnlocked(sessionId: string): Promise<boolean> {
  const s = await db.session.findUnique({ where: { id: sessionId }, select: { adminUnlockedAt: true } });
  return !!s?.adminUnlockedAt && Date.now() - s.adminUnlockedAt.getTime() < ADMIN_UNLOCK_TTL_MS;
}

export type PinResult = { ok: true } | { ok: false; reason: "not_configured" | "invalid" | "rate_limited" };

/**
 * Verifies the admin PIN for a session. The caller must already have checked that the user holds
 * `admin.access`. Attempts are rate-limited per session and per IP, and every attempt is audited.
 */
export async function verifyAdminPin(userId: string, sessionId: string, pin: string, meta: RequestMeta): Promise<PinResult> {
  const configured = env().ADMIN_PIN;
  if (!configured) return { ok: false, reason: "not_configured" };

  const bySession = await rateLimit(`admin-pin:s:${sessionId}`, ADMIN_PIN_MAX_ATTEMPTS, ADMIN_PIN_WINDOW_SECONDS);
  const byIp = await rateLimit(`admin-pin:ip:${sha256(meta.ipAddress ?? "unknown")}`, ADMIN_PIN_MAX_ATTEMPTS * 2, ADMIN_PIN_WINDOW_SECONDS);
  if (!bySession.allowed || !byIp.allowed) {
    await writeAudit({ ...meta, actorId: userId, action: "admin.pin.rate_limited" });
    return { ok: false, reason: "rate_limited" };
  }

  // Compare hashes so the comparison is constant-time regardless of input length.
  if (!safeEqual(sha256(pin.trim()), sha256(configured))) {
    await writeAudit({ ...meta, actorId: userId, action: "admin.pin.failed" });
    return { ok: false, reason: "invalid" };
  }

  await db.session.update({ where: { id: sessionId }, data: { adminUnlockedAt: new Date() } });
  await writeAudit({ ...meta, actorId: userId, action: "admin.pin.unlocked" });
  return { ok: true };
}

export async function lockAdmin(sessionId: string): Promise<void> {
  await db.session.update({ where: { id: sessionId }, data: { adminUnlockedAt: null } });
}
