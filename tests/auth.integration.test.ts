/**
 * Integration tests against the real PostgreSQL database in DATABASE_URL (run `npm run db:dev`,
 * `npm run db:migrate` and `npm run db:seed` first). Each run uses unique email addresses.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { randomToken, sha256 } from "@/src/server/crypto";
import {
  beginTotpSetup,
  completeTwoFactor,
  confirmTotpSetup,
  login,
  MAX_FAILED_LOGINS,
  registerCustomer,
  requestPasswordReset,
  resetPassword,
  revokeSession,
  validateSession,
  verifyEmail,
} from "@/src/server/auth/service";
import { currentTotp } from "@/src/server/auth/totp";
import { getUserPermissions, hasPermission } from "@/src/server/rbac/permissions";
import { isAdminUnlocked, verifyAdminPin, ADMIN_PIN_MAX_ATTEMPTS } from "@/src/server/auth/admin-pin";
import { rateLimit } from "@/src/server/rate-limit";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: `10.0.0.${Math.floor(Math.random() * 250)}`, userAgent: "vitest" };
const PASSWORD = "Correct-Horse-42";
const emails: string[] = [];
const mkEmail = (tag: string) => {
  const e = `test+${tag}-${run}@example.test`;
  emails.push(e);
  return e;
};

/** Pulls the token out of the newest dev-outbox email for an address. */
async function tokenFromOutbox(email: string, path: string): Promise<string> {
  const msg = await db.emailOutbox.findFirstOrThrow({ where: { to: email }, orderBy: { createdAt: "desc" } });
  const m = msg.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`));
  if (!m?.[1]) throw new Error(`No ${path} link in email to ${email}`);
  return m[1];
}

async function registeredVerifiedUser(tag: string) {
  const email = mkEmail(tag);
  const res = await registerCustomer({ name: `User ${tag}`, email, password: PASSWORD, acceptTerms: true }, meta);
  expect(res.ok).toBe(true);
  expect(await verifyEmail(await tokenFromOutbox(email, "/verify-email"), meta)).toBe(true);
  return db.user.findUniqueOrThrow({ where: { email } });
}

beforeAll(async () => {
  const customerRole = await db.role.findUnique({ where: { key: "CUSTOMER" } });
  if (!customerRole) throw new Error("Seed missing: run `npm run db:seed` before the integration tests.");
});

afterAll(async () => {
  await db.emailOutbox.deleteMany({ where: { to: { in: emails } } });
  await db.user.deleteMany({ where: { email: { in: emails } } });
  await db.$disconnect();
});

describe("registration and email verification", () => {
  it("registers a customer with CUSTOMER role, profile and consent records", async () => {
    const email = mkEmail("reg");
    const res = await registerCustomer({ name: "Reg User", email: email.toUpperCase(), password: PASSWORD, acceptTerms: true }, meta);
    expect(res).toEqual({ ok: true });

    const user = await db.user.findUniqueOrThrow({
      where: { email },
      include: { roles: { include: { role: true } }, profile: true, consents: true },
    });
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.roles.map((r) => r.role.key)).toEqual(["CUSTOMER"]);
    expect(user.profile).not.toBeNull();
    expect(user.consents.map((c) => c.type).sort()).toEqual(["PRIVACY_POLICY", "TERMS_OF_SERVICE"]);
    expect(await db.auditLog.count({ where: { action: "auth.register", targetId: user.id } })).toBe(1);
  });

  it("rejects invalid input with field errors", async () => {
    const res = await registerCustomer({ name: "", email: "nope", password: "weak", acceptTerms: false }, meta);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(Object.keys(res.errors).sort()).toEqual(["acceptTerms", "email", "name", "password"]);
  });

  it("signing up again while unverified sends a fresh, working verification link (password unchanged)", async () => {
    const email = mkEmail("again");
    await registerCustomer({ name: "A", email, password: PASSWORD, acceptTerms: true }, meta);
    const second = await registerCustomer({ name: "A", email, password: "Different-Passw0rd!", acceptTerms: true }, meta);
    expect(second).toEqual({ ok: true });
    expect(await db.user.count({ where: { email } })).toBe(1);
    const latest = await db.emailOutbox.findFirstOrThrow({ where: { to: email }, orderBy: { createdAt: "desc" } });
    expect(latest.subject).toMatch(/Verify your/);
    expect(latest.text).toMatch(/forgot-password/);
    expect(await verifyEmail(await tokenFromOutbox(email, "/verify-email"), meta)).toBe(true);
    expect((await login(email, "Different-Passw0rd!", meta)).status).toBe("invalid");
    expect((await login(email, PASSWORD, meta)).status).toBe("ok");
  });

  it("does not reveal existing emails (same response, notice email sent)", async () => {
    const email = mkEmail("dup");
    await registerCustomer({ name: "A", email, password: PASSWORD, acceptTerms: true }, meta);
    await verifyEmail(await tokenFromOutbox(email, "/verify-email"), meta);
    const second = await registerCustomer({ name: "B", email, password: PASSWORD, acceptTerms: true }, meta);
    expect(second).toEqual({ ok: true });
    expect(await db.user.count({ where: { email } })).toBe(1);
    const latest = await db.emailOutbox.findFirstOrThrow({ where: { to: email }, orderBy: { createdAt: "desc" } });
    expect(latest.subject).toMatch(/Sign-up attempt/);
  });

  it("blocks login until verified, and verification tokens are single-use", async () => {
    const email = mkEmail("verify");
    await registerCustomer({ name: "V", email, password: PASSWORD, acceptTerms: true }, meta);
    expect((await login(email, PASSWORD, meta)).status).toBe("unverified");
    const token = await tokenFromOutbox(email, "/verify-email");
    expect(await verifyEmail(token, meta)).toBe(true);
    expect(await verifyEmail(token, meta)).toBe(false);
    expect(await verifyEmail("bogus", meta)).toBe(false);
    expect((await login(email, PASSWORD, meta)).status).toBe("ok");
  });
});

describe("login and sessions", () => {
  it("creates a hashed session that validates and can be revoked", async () => {
    const user = await registeredVerifiedUser("sess");
    const res = await login(user.email, PASSWORD, meta);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(await db.session.count({ where: { tokenHash: res.token } })).toBe(0); // raw token never stored
    expect(await db.session.count({ where: { tokenHash: sha256(res.token) } })).toBe(1);

    const s = await validateSession(res.token);
    expect(s?.user.id).toBe(user.id);
    await revokeSession(res.token);
    expect(await validateSession(res.token)).toBeNull();
    expect(await validateSession(undefined)).toBeNull();
    expect(await validateSession("random-garbage")).toBeNull();
  });

  it("returns the same result for unknown email and wrong password", async () => {
    const user = await registeredVerifiedUser("enum");
    expect((await login("nobody-" + run + "@example.test", PASSWORD, meta)).status).toBe("invalid");
    expect((await login(user.email, "Wrong-Password-1", meta)).status).toBe("invalid");
  });

  it(`locks the account after ${MAX_FAILED_LOGINS} failed attempts, even for the right password`, async () => {
    const user = await registeredVerifiedUser("lock");
    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i++) expect((await login(user.email, "Wrong-Password-1", meta)).status).toBe("invalid");
    expect((await login(user.email, "Wrong-Password-1", meta)).status).toBe("locked");
    expect((await login(user.email, PASSWORD, meta)).status).toBe("locked");
  });

  it("rejects suspended accounts and invalidates their existing sessions", async () => {
    const user = await registeredVerifiedUser("susp");
    const res = await login(user.email, PASSWORD, meta);
    if (res.status !== "ok") throw new Error("expected ok");
    await db.user.update({ where: { id: user.id }, data: { status: "SUSPENDED" } });
    expect(await validateSession(res.token)).toBeNull();
    expect((await login(user.email, PASSWORD, meta)).status).toBe("suspended");
  });

  it("treats expired sessions as signed out", async () => {
    const user = await registeredVerifiedUser("exp");
    const res = await login(user.email, PASSWORD, meta);
    if (res.status !== "ok") throw new Error("expected ok");
    await db.session.update({ where: { tokenHash: sha256(res.token) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await validateSession(res.token)).toBeNull();
  });
});

describe("two-factor authentication", () => {
  it("enrols, requires the second step, accepts TOTP and recovery codes once", async () => {
    const user = await registeredVerifiedUser("2fa");
    const { secret } = await beginTotpSetup(user.id);
    const stored = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.totpSecretEnc).not.toContain(secret); // encrypted at rest

    const enrol = await confirmTotpSetup(user.id, await currentTotp(secret), meta);
    expect(enrol.ok).toBe(true);
    if (!enrol.ok) return;
    expect(enrol.recoveryCodes).toHaveLength(10);

    // Password alone is no longer enough.
    const step1 = await login(user.email, PASSWORD, meta);
    expect(step1.status).toBe("2fa_required");
    if (step1.status !== "2fa_required") return;
    expect(await validateSession(step1.pendingToken)).toBeNull(); // pending session grants nothing

    expect((await completeTwoFactor(step1.pendingToken, "000000", meta)).status).toBe("invalid");

    // Recovery code works once.
    const rc = enrol.recoveryCodes[0]!;
    const done = await completeTwoFactor(step1.pendingToken, rc, meta);
    expect(done.status).toBe("ok");
    if (done.status !== "ok") return;
    expect((await validateSession(done.token))?.user.totpEnabled).toBe(true);
    expect((await completeTwoFactor(step1.pendingToken, rc, meta)).status).toBe("expired"); // pending session consumed

    const again = await login(user.email, PASSWORD, meta);
    if (again.status !== "2fa_required") throw new Error("expected 2fa");
    expect((await completeTwoFactor(again.pendingToken, rc, meta)).status).toBe("invalid"); // code already used
  });
});

describe("password reset", () => {
  it("resets via emailed single-use token and revokes existing sessions", async () => {
    const user = await registeredVerifiedUser("reset");
    const before = await login(user.email, PASSWORD, meta);
    if (before.status !== "ok") throw new Error("expected ok");

    await requestPasswordReset(user.email, meta);
    const token = await tokenFromOutbox(user.email, "/reset-password");
    expect((await resetPassword(token, "weak", meta)).ok).toBe(false);
    expect(await resetPassword(token, "New-Password-777", meta)).toEqual({ ok: true });
    expect((await resetPassword(token, "Another-Password-1", meta)).ok).toBe(false);

    expect(await validateSession(before.token)).toBeNull();
    expect((await login(user.email, PASSWORD, meta)).status).toBe("invalid");
    expect((await login(user.email, "New-Password-777", meta)).status).toBe("ok");
  });

  it("silently ignores unknown emails", async () => {
    const outboxBefore = await db.emailOutbox.count();
    await requestPasswordReset(`ghost-${run}@example.test`, meta);
    expect(await db.emailOutbox.count()).toBe(outboxBefore);
  });
});

describe("RBAC and admin PIN", () => {
  it("customers have no admin permissions; seeded Super Admin has all", async () => {
    const user = await registeredVerifiedUser("rbac");
    expect((await getUserPermissions(user.id)).size).toBe(0);
    expect(await hasPermission(user.id, "admin.access")).toBe(false);

    const superRole = await db.role.findUniqueOrThrow({ where: { key: "SUPER_ADMIN" }, include: { permissions: true } });
    expect(superRole.permissions.length).toBe(await db.permission.count());
  });

  it("unlocks the admin panel only with the correct PIN and rate-limits guessing", async () => {
    if (!process.env.ADMIN_PIN) throw new Error("Set ADMIN_PIN in .env to run this test");
    const user = await registeredVerifiedUser("pin");
    const res = await login(user.email, PASSWORD, meta);
    if (res.status !== "ok") throw new Error("expected ok");
    const sessionId = (await validateSession(res.token))!.sessionId;

    expect(await isAdminUnlocked(sessionId)).toBe(false);
    const wrong = process.env.ADMIN_PIN === "0000" ? "1111" : "0000";
    expect(await verifyAdminPin(user.id, sessionId, wrong, meta)).toEqual({ ok: false, reason: "invalid" });
    expect(await verifyAdminPin(user.id, sessionId, process.env.ADMIN_PIN, meta)).toEqual({ ok: true });
    expect(await isAdminUnlocked(sessionId)).toBe(true);

    // Exhaust the per-session limit: even the correct PIN is refused afterwards.
    for (let i = 2; i < ADMIN_PIN_MAX_ATTEMPTS; i++) await verifyAdminPin(user.id, sessionId, wrong, meta);
    expect((await verifyAdminPin(user.id, sessionId, process.env.ADMIN_PIN, meta)).ok).toBe(false);
    expect(await db.auditLog.count({ where: { actorId: user.id, action: "admin.pin.failed" } })).toBeGreaterThan(0);
  });
});

describe("rate limiter", () => {
  it("allows up to the limit in a window, then blocks", async () => {
    const key = `test:${run}:${Math.random()}`;
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await rateLimit(key, 3, 60)).allowed);
    expect(results).toEqual([true, true, true, false]);
    await db.rateLimitBucket.delete({ where: { key } });
  });
});
