import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";

export const profileSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  companyName: z.string().trim().max(120).optional().transform((v) => v || null),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || /^[A-Z]{2}$/.test(v), "Use a 2-letter country code, e.g. LK"),
  timezone: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || Intl.supportedValuesOf("timeZone").includes(v), "Choose a valid time zone"),
  locale: z.enum(["en", "si", "ta", "hi"]).default("en"),
});

export function getProfile(userId: string) {
  return db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, email: true, createdAt: true, profile: true },
  });
}

export async function updateProfile(
  userId: string,
  input: unknown,
  meta: RequestMeta,
): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? "form")] ??= i.message;
    return { ok: false, errors };
  }
  const { name, ...profile } = parsed.data;
  await db.user.update({
    where: { id: userId },
    data: { name, profile: { upsert: { create: profile, update: profile } } },
  });
  await writeAudit({ ...meta, actorId: userId, action: "account.profile.updated" });
  return { ok: true };
}

/**
 * Personal-data export (data portability / access request). Contains the customer's own records.
 * Secrets (password hash, TOTP secret, token hashes, recovery codes) are never included.
 */
export async function exportAccountData(userId: string, meta: RequestMeta) {
  const [user, projects, assets, consents, sessions, activity, acceptances] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, name: true, status: true, emailVerifiedAt: true, totpEnabledAt: true, lastLoginAt: true, createdAt: true, profile: true, roles: { select: { role: { select: { key: true } } } } },
    }),
    db.project.findMany({ where: { ownerId: userId, deletedAt: null } }),
    db.uploadedAsset.findMany({
      where: { ownerId: userId, deletedAt: null },
      select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true, sha256: true, rightsConfirmedAt: true, containsRealPerson: true, subjectName: true, createdAt: true },
    }),
    db.consentRecord.findMany({ where: { userId }, select: { type: true, granted: true, subject: true, ipAddress: true, createdAt: true } }),
    db.session.findMany({ where: { userId, pending2fa: false }, select: { ipAddress: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true } }),
    db.auditLog.findMany({ where: { actorId: userId }, orderBy: { createdAt: "desc" }, take: 1000, select: { action: true, ipAddress: true, createdAt: true } }),
    db.legalAcceptance.findMany({ where: { userId }, select: { createdAt: true, version: { select: { version: true, document: { select: { slug: true, title: true } } } } } }),
  ]);
  await writeAudit({ ...meta, actorId: userId, action: "account.data.exported" });
  return {
    exportedAt: new Date().toISOString(),
    format: "CINEFORGE AI account export v1",
    note: "Uploaded files are not embedded. Download them individually from the media library.",
    account: { ...user, roles: user.roles.map((r) => r.role.key) },
    projects,
    assets,
    consents,
    sessions,
    activity,
    legalAcceptances: acceptances,
  };
}
