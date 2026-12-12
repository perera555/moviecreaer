import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import type { Prisma } from "../../generated/prisma/client";

/**
 * Credits (Phase 9). Every change goes through `applyCredit`, which updates the cached balance and
 * appends a ledger row in the same transaction. The database refuses a negative balance and any edit
 * of a ledger row, so credits can't be double-spent or silently rewritten.
 */

type Tx = Prisma.TransactionClient;
type Reason = "PURCHASE" | "GRANT" | "ADJUSTMENT" | "GENERATION" | "REFUND";

export class InsufficientCredits extends Error {
  constructor(
    public needed: number,
    public balance: number,
  ) {
    super(`This needs ${needed} credits, but you have ${balance}.`);
  }
}

export async function applyCredit(
  tx: Tx,
  e: { userId: string; delta: number; reason: Reason; note?: string | null; jobId?: string | null; orderId?: string | null; actorId?: string | null },
) {
  if (!Number.isInteger(e.delta) || e.delta === 0) throw new Error("Credit change must be a non-zero whole number");
  // Conditional update: only succeeds if the balance stays ≥ 0. The row stays locked until commit.
  const res = await tx.user.updateMany({
    where: { id: e.userId, ...(e.delta < 0 ? { creditBalance: { gte: -e.delta } } : {}) },
    data: { creditBalance: { increment: e.delta } },
  });
  const u = await tx.user.findUnique({ where: { id: e.userId }, select: { creditBalance: true } });
  if (!u) throw new Error("User not found");
  if (res.count !== 1) throw new InsufficientCredits(-e.delta, u.creditBalance);
  return tx.creditLedger.create({
    data: {
      userId: e.userId, delta: e.delta, balanceAfter: u.creditBalance, reason: e.reason, note: e.note?.slice(0, 300) ?? null,
      jobId: e.jobId ?? null, orderId: e.orderId ?? null, actorId: e.actorId ?? null,
    },
  });
}

export async function getBalance(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { creditBalance: true } });
  return u?.creditBalance ?? 0;
}

export async function listLedger(userId: string, page = 1, perPage = 25) {
  const [rows, total] = await Promise.all([
    db.creditLedger.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: (page - 1) * perPage, take: perPage }),
    db.creditLedger.count({ where: { userId } }),
  ]);
  return { rows, total, pages: Math.max(1, Math.ceil(total / perPage)) };
}

/** Refunds whatever a job was charged, exactly once (safe to call repeatedly). */
export async function refundJob(jobId: string, why: string) {
  await db.$transaction(async (tx) => {
    // Lock the job row so two refunders can't both pass the check.
    await tx.$queryRaw`SELECT id FROM "GenerationJob" WHERE id = ${jobId} FOR UPDATE`;
    const job = await tx.generationJob.findUnique({ where: { id: jobId }, select: { ownerId: true, creditsCharged: true } });
    if (!job || job.creditsCharged <= 0) return;
    const already = await tx.creditLedger.findFirst({ where: { jobId, reason: "REFUND" }, select: { id: true } });
    if (already) return;
    await applyCredit(tx, { userId: job.ownerId, delta: job.creditsCharged, reason: "REFUND", jobId, note: why });
  });
}

export const WELCOME_NOTE = "Welcome bonus";

/** Gives the admin-configured welcome credits once per customer, after their email is verified. */
export async function grantSignupBonus(userId: string) {
  const { getSettings } = await import("../settings/service");
  const amount = (await getSettings()).signupBonusCredits;
  if (amount <= 0) return;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const had = await tx.creditLedger.findFirst({ where: { userId, reason: "GRANT", note: WELCOME_NOTE }, select: { id: true } });
    if (had) return;
    await applyCredit(tx, { userId, delta: amount, reason: "GRANT", note: WELCOME_NOTE });
  });
}

// ───────────────────────────── Admin ─────────────────────────────

const grantSchema = z.object({
  amount: z.coerce.number().int().refine((n) => n !== 0, "Enter a non-zero amount").refine((n) => Math.abs(n) <= 1_000_000, "Too large"),
  kind: z.enum(["GRANT", "ADJUSTMENT"]),
  note: z.string().trim().min(3, "Give a reason (it is shown in the customer's history and the audit log)").max(300),
});

/** Admin gift (GRANT, positive only) or correction (ADJUSTMENT, +/-). Always audited with a reason. */
export async function adminCreditChange(actorId: string, userId: string, input: unknown, meta: RequestMeta) {
  const parsed = grantSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? "form")] ??= i.message;
    return { ok: false as const, errors };
  }
  const { amount, kind, note } = parsed.data;
  if (kind === "GRANT" && amount < 0) return { ok: false as const, errors: { amount: "A gift must be positive. Use an adjustment to remove credits." } };
  if (!(await db.user.findUnique({ where: { id: userId }, select: { id: true } }))) return { ok: false as const, errors: { form: "Customer not found" } };
  try {
    const row = await db.$transaction((tx) => applyCredit(tx, { userId, delta: amount, reason: kind, note, actorId }));
    await writeAudit({ ...meta, actorId, action: `credits.${kind.toLowerCase()}`, targetType: "User", targetId: userId, metadata: { amount, balanceAfter: row.balanceAfter, note } });
    return { ok: true as const, balance: row.balanceAfter };
  } catch (e) {
    if (e instanceof InsufficientCredits) return { ok: false as const, errors: { amount: `The customer only has ${e.balance} credits.` } };
    throw e;
  }
}

/** Totals for the admin Payments & credits page. */
export async function creditStats(days = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [circulating, spent, refunded] = await Promise.all([
    db.user.aggregate({ _sum: { creditBalance: true } }),
    db.creditLedger.aggregate({ where: { reason: "GENERATION", createdAt: { gte: since } }, _sum: { delta: true } }),
    db.creditLedger.aggregate({ where: { reason: "REFUND", createdAt: { gte: since } }, _sum: { delta: true } }),
  ]);
  return {
    circulating: circulating._sum.creditBalance ?? 0,
    spent: Math.abs(spent._sum.delta ?? 0),
    refunded: refunded._sum.delta ?? 0,
  };
}

// ───────────────────────────── Packs ─────────────────────────────

export const packSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  credits: z.coerce.number().int().min(1).max(10_000_000),
  // Price per currency in major units as typed by the admin (e.g. 9.99); stored as minor units.
  prices: z.record(z.string().regex(/^[A-Z]{3}$/), z.coerce.number().min(0).max(100_000_000)),
  active: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(1000),
});

/** Currencies without minor units (no cents). */
const ZERO_DECIMAL = new Set(["JPY", "KRW"]);
export const toMinor = (cur: string, major: number) => Math.round(major * (ZERO_DECIMAL.has(cur) ? 1 : 100));
export const fromMinor = (cur: string, minor: number) => minor / (ZERO_DECIMAL.has(cur) ? 1 : 100);

export function formatMoney(cur: string, minor: number, locale = "en") {
  return new Intl.NumberFormat(locale, { style: "currency", currency: cur }).format(fromMinor(cur, minor));
}

export function listPacks(activeOnly = false) {
  return db.creditPack.findMany({ where: activeOnly ? { active: true } : {}, orderBy: [{ sortOrder: "asc" }, { credits: "asc" }] });
}

export async function savePack(actorId: string, packId: string | null, input: unknown, meta: RequestMeta) {
  const parsed = packSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? "form")] ??= i.message;
    return { ok: false as const, errors };
  }
  const { prices, ...rest } = parsed.data;
  const minor = Object.fromEntries(Object.entries(prices).map(([c, v]) => [c, toMinor(c, v)]));
  if (Object.keys(minor).length === 0) return { ok: false as const, errors: { prices: "Set a price in at least one currency" } };
  const pack = packId
    ? await db.creditPack.update({ where: { id: packId }, data: { ...rest, prices: minor } })
    : await db.creditPack.create({ data: { ...rest, prices: minor } });
  await writeAudit({ ...meta, actorId, action: packId ? "credits.pack.updated" : "credits.pack.created", targetType: "CreditPack", targetId: pack.id, metadata: { credits: pack.credits, prices: minor } });
  return { ok: true as const, id: pack.id };
}

export async function deletePack(actorId: string, packId: string, meta: RequestMeta) {
  const res = await db.creditPack.deleteMany({ where: { id: packId } });
  if (res.count !== 1) return { ok: false as const, error: "Pack not found" };
  await writeAudit({ ...meta, actorId, action: "credits.pack.deleted", targetType: "CreditPack", targetId: packId });
  return { ok: true as const };
}
