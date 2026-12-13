import "server-only";
import { db } from "../db";
import { randomToken } from "../crypto";
import { writeAudit, type RequestMeta } from "../audit";
import { hashPassword, verifyPassword } from "../auth/password";
import { hasPermission } from "../rbac/permissions";
import { rateLimit } from "../rate-limit";
import { storage } from "../assets/storage";

/**
 * Self-service account deletion (Phase 13, privacy). Needs the current password and typing DELETE.
 *
 * Removed: every uploaded and generated file (from storage), projects, scenes, jobs, characters,
 * profile, sessions, sign-in tokens, recovery codes and 2FA.
 * Kept, de-identified: the account row (email/name replaced) so the credit ledger, orders and audit
 * log stay consistent for accounting and security records. [Retention periods to be confirmed by a lawyer.]
 * Staff accounts can't delete themselves; another administrator removes their roles first.
 */
export type DeleteResult = { ok: true } | { ok: false; error: string };

export async function deleteOwnAccount(userId: string, input: { password: string; confirm: string }, meta: RequestMeta): Promise<DeleteResult> {
  const { allowed } = await rateLimit(`account-delete:${userId}`, 5, 3600);
  if (!allowed) return { ok: false, error: "Too many attempts. Try again in an hour." };
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || user.status === "DELETED") return { ok: false, error: "Account not found" };
  if (input.confirm.trim() !== "DELETE") return { ok: false, error: "Type DELETE to confirm." };
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await writeAudit({ ...meta, actorId: userId, action: "account.delete.failed", metadata: { reason: "password" } });
    return { ok: false, error: "That password is not correct." };
  }
  if (await hasPermission(userId, "admin.access")) {
    return { ok: false, error: "Staff accounts can't be deleted here. Ask another administrator to remove your staff role first." };
  }

  // Files first: once the rows are gone we could no longer find them.
  const files = await db.uploadedAsset.findMany({ where: { ownerId: userId, deletedAt: null }, select: { storageKey: true } });
  for (const f of files) await storage().remove(f.storageKey).catch(() => undefined);

  const placeholderHash = await hashPassword(randomToken(32));
  await db.$transaction([
    db.generationJob.deleteMany({ where: { ownerId: userId } }),
    db.project.deleteMany({ where: { ownerId: userId } }), // scenes cascade
    db.uploadedAsset.deleteMany({ where: { ownerId: userId } }),
    db.character.deleteMany({ where: { ownerId: userId } }),
    db.session.deleteMany({ where: { userId } }),
    db.authToken.deleteMany({ where: { userId } }),
    db.recoveryCode.deleteMany({ where: { userId } }),
    db.customerProfile.deleteMany({ where: { userId } }),
    db.userRole.deleteMany({ where: { userId } }),
    db.user.update({
      where: { id: userId },
      data: {
        email: `deleted-${userId}@deleted.invalid`,
        name: "Deleted user",
        passwordHash: placeholderHash,
        status: "DELETED",
        totpSecretEnc: null,
        totpEnabledAt: null,
        totpLastTimeStep: null,
        suspendedReason: null,
      },
    }),
  ]);
  await writeAudit({ ...meta, actorId: userId, action: "account.deleted", targetType: "User", targetId: userId, metadata: { files: files.length } });
  return { ok: true };
}
