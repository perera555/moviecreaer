import { z } from "zod";
import { db } from "../db";
import { env } from "../env";
import { decrypt, encrypt, randomToken, sha256 } from "../crypto";
import { writeAudit, type RequestMeta } from "../audit";
import { sendEmail } from "../mail";
import { getSettings } from "../settings/service";
import { grantSignupBonus } from "../billing/credits";
import { dummyPasswordHash, hashPassword, passwordSchema, verifyPassword } from "./password";
import { newRecoveryCodes, newTotpSecret, normaliseRecoveryCode, totpUri, verifyTotp } from "./totp";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, sliding
export const PENDING_2FA_TTL_MS = 10 * 60 * 1000; // 10 minutes to enter the TOTP code
const SESSION_REFRESH_AFTER_MS = 24 * 60 * 60 * 1000; // extend expiry at most once a day
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
export const MAX_FAILED_LOGINS = 10;
export const LOCKOUT_MS = 15 * 60 * 1000;

export const emailSchema = z
  .email("Enter a valid email address")
  .max(254)
  .transform((e) => e.trim().toLowerCase());

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: z.literal(true, { error: "You must accept the Terms of Service and Privacy Policy" }),
});

// ───────────────────────────── Sessions ─────────────────────────────

async function createSession(userId: string, pending2fa: boolean, meta: RequestMeta): Promise<string> {
  const token = randomToken();
  await db.session.create({
    data: {
      tokenHash: sha256(token),
      userId,
      pending2fa,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
      expiresAt: new Date(Date.now() + (pending2fa ? PENDING_2FA_TTL_MS : SESSION_TTL_MS)),
    },
  });
  return token;
}

export type SessionUser = { id: string; email: string; name: string; emailVerified: boolean; totpEnabled: boolean };

/** Validates a full (non-pending) session token. Returns null if missing, expired, or the account is not active. */
export async function validateSession(token: string | undefined): Promise<{ sessionId: string; user: SessionUser } | null> {
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!session || session.pending2fa) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now || session.user.status !== "ACTIVE") {
    if (session.expiresAt.getTime() <= now) await db.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (now - session.lastSeenAt.getTime() > SESSION_REFRESH_AFTER_MS) {
    await db.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date(now), expiresAt: new Date(now + SESSION_TTL_MS) },
    });
  }
  const u = session.user;
  return {
    sessionId: session.id,
    user: { id: u.id, email: u.email, name: u.name, emailVerified: !!u.emailVerifiedAt, totpEnabled: !!u.totpEnabledAt },
  };
}

export async function revokeSession(token: string): Promise<void> {
  await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
  await db.session.deleteMany({ where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) } });
}

// ───────────────────────────── Registration & verification ─────────────────────────────

async function issueToken(userId: string, type: "EMAIL_VERIFICATION" | "PASSWORD_RESET", ttlMs: number) {
  // Invalidate older unused tokens of the same type.
  await db.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } });
  const token = randomToken();
  await db.authToken.create({ data: { userId, type, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttlMs) } });
  return token;
}

async function sendVerificationEmail(userId: string, email: string) {
  const token = await issueToken(userId, "EMAIL_VERIFICATION", EMAIL_VERIFY_TTL_MS);
  await sendEmail({
    to: email,
    subject: "Verify your CINEFORGE AI email address",
    text: `Confirm your email address to activate your account:\n\n${env().APP_URL}/verify-email?token=${token}\n\nThis link expires in 24 hours. If you did not create an account, ignore this email.`,
  });
}

/**
 * Registers a customer. To avoid revealing which emails are registered, an existing email gets
 * the same response; the account owner receives a notice email instead.
 */
export async function registerCustomer(input: unknown, meta: RequestMeta): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? "form")] ??= issue.message;
    return { ok: false, errors };
  }
  const { name, email, password } = parsed.data;

  // Admin switch (Settings → Access). Checked after validation so the form still shows field errors.
  const settings = await getSettings();
  if (!settings.allowRegistrations || settings.maintenanceMode) {
    return { ok: false, errors: { form: settings.maintenanceMode ? settings.maintenanceMessage : "New registrations are paused. Please try again later." } };
  }

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    // An unverified owner who signs up again most likely lost the first email (or forgot the password
    // they used): send a fresh verification link plus a reset link. The on-screen response stays identical.
    if (!existing.emailVerifiedAt && existing.status === "ACTIVE") {
      const token = await issueToken(existing.id, "EMAIL_VERIFICATION", EMAIL_VERIFY_TTL_MS);
      await sendEmail({
        to: email,
        subject: "Verify your CINEFORGE AI email address",
        text:
          `You already started creating a CINEFORGE AI account with this email address, but it isn't verified yet.\n\n` +
          `Verify it here:\n${env().APP_URL}/verify-email?token=${token}\n\n` +
          `Your password is the one you chose the first time. If you don't remember it, set a new one here (this also verifies your email):\n${env().APP_URL}/forgot-password\n\n` +
          `This link expires in 24 hours. If you did not try to sign up, ignore this email.`,
      });
      await writeAudit({ ...meta, actorId: existing.id, action: "auth.register.repeat_unverified", targetType: "User", targetId: existing.id });
      return { ok: true };
    }
    await sendEmail({
      to: email,
      subject: "Sign-up attempt on CINEFORGE AI",
      text: `Someone tried to create a CINEFORGE AI account with this email address. You already have an account.\n\nSign in: ${env().APP_URL}/login\nForgot your password? ${env().APP_URL}/forgot-password`,
    });
    return { ok: true };
  }

  const customerRole = await db.role.findUnique({ where: { key: "CUSTOMER" } });
  if (!customerRole) throw new Error("CUSTOMER role missing. Run the database seed (npm run db:seed).");

  const passwordHash = await hashPassword(password);
  const user = await db.user.create({
    data: {
      email,
      name,
      passwordHash,
      profile: { create: {} },
      roles: { create: { roleId: customerRole.id } },
      consents: {
        create: [
          { type: "TERMS_OF_SERVICE", granted: true, ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null },
          { type: "PRIVACY_POLICY", granted: true, ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null },
        ],
      },
    },
  });
  await writeAudit({ ...meta, actorId: user.id, action: "auth.register", targetType: "User", targetId: user.id });
  await sendVerificationEmail(user.id, email);
  return { ok: true };
}

export async function verifyEmail(token: string, meta: RequestMeta): Promise<boolean> {
  const row = await db.authToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.type !== "EMAIL_VERIFICATION" || row.usedAt || row.expiresAt <= new Date()) return false;
  await db.$transaction([
    db.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    db.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } }),
  ]);
  await writeAudit({ ...meta, actorId: row.userId, action: "auth.email.verified", targetType: "User", targetId: row.userId });
  await grantSignupBonus(row.userId);
  return true;
}

export async function resendVerification(emailInput: string): Promise<void> {
  const email = emailSchema.safeParse(emailInput);
  if (!email.success) return;
  const user = await db.user.findUnique({ where: { email: email.data } });
  if (user && !user.emailVerifiedAt && user.status === "ACTIVE") await sendVerificationEmail(user.id, user.email);
}

// ───────────────────────────── Login ─────────────────────────────

export type LoginResult =
  | { status: "ok"; token: string }
  | { status: "2fa_required"; pendingToken: string }
  | { status: "invalid" | "locked" | "unverified" | "suspended" };

export async function login(emailInput: string, password: string, meta: RequestMeta): Promise<LoginResult> {
  const email = emailSchema.safeParse(emailInput);
  const user = email.success ? await db.user.findUnique({ where: { email: email.data } }) : null;

  if (!user || user.status === "DELETED") {
    await verifyPassword(await dummyPasswordHash(), password); // equalise timing
    await writeAudit({ ...meta, action: "auth.login.failed", metadata: { reason: "unknown_email" } });
    return { status: "invalid" };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await writeAudit({ ...meta, actorId: user.id, action: "auth.login.blocked", metadata: { reason: "locked" } });
    return { status: "locked" };
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    const failed = user.failedLoginCount + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await db.user.update({
      where: { id: user.id },
      data: { failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MS) : null },
    });
    await writeAudit({ ...meta, actorId: user.id, action: lock ? "auth.account.locked" : "auth.login.failed", metadata: { reason: "bad_password" } });
    return { status: lock ? "locked" : "invalid" };
  }

  // The password is correct from here on, so status details can be revealed safely.
  if (user.status === "SUSPENDED") return { status: "suspended" };
  if (!user.emailVerifiedAt) return { status: "unverified" };

  await db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });

  if (user.totpEnabledAt) {
    return { status: "2fa_required", pendingToken: await createSession(user.id, true, meta) };
  }
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await writeAudit({ ...meta, actorId: user.id, action: "auth.login.success" });
  return { status: "ok", token: await createSession(user.id, false, meta) };
}

/** Second login step. Accepts a 6-digit TOTP code or a single-use recovery code. */
export async function completeTwoFactor(
  pendingToken: string,
  code: string,
  meta: RequestMeta,
): Promise<{ status: "ok"; token: string } | { status: "invalid" | "expired" }> {
  const pending = await db.session.findUnique({ where: { tokenHash: sha256(pendingToken) }, include: { user: true } });
  if (!pending || !pending.pending2fa || pending.expiresAt <= new Date() || pending.user.status !== "ACTIVE") {
    return { status: "expired" };
  }
  const user = pending.user;
  if (!user.totpSecretEnc || !user.totpEnabledAt) return { status: "expired" };

  let accepted = false;
  const trimmed = code.trim();
  if (/^\d{6}$/.test(trimmed)) {
    const secret = decrypt(user.totpSecretEnc, env().ENCRYPTION_KEY);
    const res = await verifyTotp(secret, trimmed, user.totpLastTimeStep);
    if (res.ok) {
      accepted = true;
      await db.user.update({ where: { id: user.id }, data: { totpLastTimeStep: res.timeStep } });
    }
  } else {
    const hash = sha256(normaliseRecoveryCode(trimmed));
    const used = await db.recoveryCode.updateMany({
      where: { userId: user.id, codeHash: hash, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (used.count === 1) {
      accepted = true;
      await writeAudit({ ...meta, actorId: user.id, action: "auth.2fa.recovery_code_used" });
    }
  }

  if (!accepted) {
    await writeAudit({ ...meta, actorId: user.id, action: "auth.2fa.failed" });
    return { status: "invalid" };
  }

  await db.session.delete({ where: { id: pending.id } });
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await writeAudit({ ...meta, actorId: user.id, action: "auth.login.success", metadata: { twoFactor: true } });
  return { status: "ok", token: await createSession(user.id, false, meta) };
}

// ───────────────────────────── Password reset ─────────────────────────────

export async function requestPasswordReset(emailInput: string, meta: RequestMeta): Promise<void> {
  const email = emailSchema.safeParse(emailInput);
  if (!email.success) return;
  const user = await db.user.findUnique({ where: { email: email.data } });
  if (!user || user.status !== "ACTIVE") return; // same response either way
  const token = await issueToken(user.id, "PASSWORD_RESET", PASSWORD_RESET_TTL_MS);
  await sendEmail({
    to: user.email,
    subject: "Reset your CINEFORGE AI password",
    text: `Use this link to choose a new password:\n\n${env().APP_URL}/reset-password?token=${token}\n\nThe link expires in 1 hour. If you did not request this, ignore this email; your password is unchanged.`,
  });
  await writeAudit({ ...meta, actorId: user.id, action: "auth.password.reset_requested" });
}

export async function resetPassword(
  token: string,
  newPassword: string,
  meta: RequestMeta,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const pw = passwordSchema.safeParse(newPassword);
  if (!pw.success) return { ok: false, error: pw.error.issues[0]?.message ?? "Invalid password" };
  const row = await db.authToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.type !== "PASSWORD_RESET" || row.usedAt || row.expiresAt <= new Date()) {
    return { ok: false, error: "This reset link is invalid or has expired. Request a new one." };
  }
  const passwordHash = await hashPassword(pw.data);
  await db.$transaction([
    db.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    // Completing a reset proves control of the email address, so it also verifies it.
    db.user.update({
      where: { id: row.userId },
      data: { passwordHash, failedLoginCount: 0, lockedUntil: null, emailVerifiedAt: new Date() },
    }),
    db.session.deleteMany({ where: { userId: row.userId } }),
  ]);
  await writeAudit({ ...meta, actorId: row.userId, action: "auth.password.reset" });
  await grantSignupBonus(row.userId);
  return { ok: true };
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  keepSessionId: string,
  meta: RequestMeta,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) return { ok: false, error: "Current password is incorrect" };
  const pw = passwordSchema.safeParse(newPassword);
  if (!pw.success) return { ok: false, error: pw.error.issues[0]?.message ?? "Invalid password" };
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(pw.data) } });
  await revokeAllSessions(userId, keepSessionId);
  await writeAudit({ ...meta, actorId: userId, action: "auth.password.changed" });
  return { ok: true };
}

// ───────────────────────────── Two-factor setup ─────────────────────────────

/** Starts TOTP enrolment. The secret is stored encrypted but 2FA is not enabled until confirmed. */
export async function beginTotpSetup(userId: string): Promise<{ secret: string; uri: string }> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.totpEnabledAt) throw new Error("Two-factor authentication is already enabled");
  const secret = newTotpSecret();
  await db.user.update({ where: { id: userId }, data: { totpSecretEnc: encrypt(secret, env().ENCRYPTION_KEY), totpLastTimeStep: null } });
  return { secret, uri: totpUri(secret, user.email) };
}

export async function confirmTotpSetup(
  userId: string,
  code: string,
  meta: RequestMeta,
): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false; error: string }> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.totpEnabledAt) return { ok: false, error: "Two-factor authentication is already enabled" };
  if (!user.totpSecretEnc) return { ok: false, error: "Start the setup again" };
  const res = await verifyTotp(decrypt(user.totpSecretEnc, env().ENCRYPTION_KEY), code.trim(), null);
  if (!res.ok) return { ok: false, error: "That code is not valid. Check your authenticator app's time and try again." };
  const codes = newRecoveryCodes();
  await db.$transaction([
    db.recoveryCode.deleteMany({ where: { userId } }),
    db.recoveryCode.createMany({ data: codes.hashes.map((codeHash) => ({ userId, codeHash })) }),
    db.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date(), totpLastTimeStep: res.timeStep } }),
  ]);
  await writeAudit({ ...meta, actorId: userId, action: "auth.2fa.enabled" });
  return { ok: true, recoveryCodes: codes.plain };
}

export async function disableTotp(
  userId: string,
  password: string,
  meta: RequestMeta,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, password))) return { ok: false, error: "Password is incorrect" };
  await db.$transaction([
    db.recoveryCode.deleteMany({ where: { userId } }),
    db.user.update({ where: { id: userId }, data: { totpSecretEnc: null, totpEnabledAt: null, totpLastTimeStep: null } }),
  ]);
  await writeAudit({ ...meta, actorId: userId, action: "auth.2fa.disabled" });
  return { ok: true };
}
