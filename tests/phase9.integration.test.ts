/**
 * Phase 9 integration tests (real database): credit ledger safety, charging and refunds for AI jobs,
 * admin gifts/corrections, welcome bonus, credit packs and the payment flow with a stand-in TEST gateway
 * (registered only in this process; no real payment provider is called).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { encrypt, randomToken } from "@/src/server/crypto";
import { env } from "@/src/server/env";
import { hashPassword } from "@/src/server/auth/password";
import { registerVideoAdapter, unregisterVideoAdapter, type VideoAdapter } from "@/src/server/ai/adapters";
import { cancelJob, requestVideo, runWorkerTick } from "@/src/server/ai/jobs";
import {
  adminCreditChange, applyCredit, formatMoney, getBalance, grantSignupBonus, InsufficientCredits, listLedger, refundJob, savePack, WELCOME_NOTE,
} from "@/src/server/billing/credits";
import { completeOrder, registerPaymentGateway, startPurchase, unregisterPaymentGateway, type PaymentGateway } from "@/src/server/billing/payments";
import { getSettings, updateSettings, type PlatformSettings } from "@/src/server/settings/service";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.9.9.9", userAgent: "vitest" };
const providerKey = `p9-video-${run}`;

let customer: string, staff: string, projectId: string, modelId: string, providerId: string, packId: string;
let saved: PlatformSettings;
let failNext = false;

const video: VideoAdapter = {
  key: providerKey,
  async testConnection() {
    return { ok: true, detail: "ok" };
  },
  async submit() {
    return { providerJobId: `p9-${randomToken(4)}` };
  },
  async poll() {
    return failNext ? { state: "failed", error: "Provider error" } : { state: "succeeded", output: { bytes: Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, ...new Array(56).fill(0)]), mimeType: "video/mp4" } };
  },
  support() {
    return { supported: true, referenceImages: 4, firstFrame: true, aspectRatios: ["16:9"], minDurationSec: 2, maxDurationSec: 10, notes: [] };
  },
};

const testGateway: PaymentGateway = {
  key: `p9-gw-${run}`,
  name: "Test gateway",
  testMode: true,
  async createCheckout(order) {
    return { redirectUrl: `https://checkout.example.test/${order.id}`, gatewayRef: `ref-${order.id}` };
  },
};

async function user(tag: string, role: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: role } });
  const u = await db.user.create({
    data: { email: `p9+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } },
  });
  return u.id;
}

async function drain() {
  for (let i = 0; i < 10; i++) {
    await db.generationJob.updateMany({ where: { status: { in: ["QUEUED", "RUNNING"] } }, data: { lockedUntil: null } });
    if (!(await runWorkerTick())) return;
  }
}

beforeAll(async () => {
  saved = await getSettings();
  customer = await user("customer", "CUSTOMER");
  staff = await user("staff", "ADMIN");
  await updateSettings(staff, { ...saved, customerGenerationEnabled: true, dailyGenerationLimit: 50 }, meta);
  projectId = (
    await db.project.create({ data: { ownerId: customer, title: "Credits", description: "A short test video about credits.", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", targetDurationSec: 10 } })
  ).id;
  const p = await db.aIProvider.create({
    data: { key: providerKey, name: "Video", kind: "VIDEO", status: "ACTIVE", commercialUse: "ALLOWED", approved: true, termsUrl: "https://example.test/t", lastVerifiedAt: new Date(), apiKeyEnc: encrypt("k", env().ENCRYPTION_KEY), apiKeyLast4: "k" },
  });
  providerId = p.id;
  modelId = (
    await db.aIModel.create({
      data: { providerId, key: "m", name: "M", capabilities: ["TEXT_TO_VIDEO"], styles: [], resolutions: [], aspectRatios: ["16:9"], maxDurationSec: 10, creditCost: 3, costUnit: "second", enabled: true, approved: true },
    })
  ).id;
  registerVideoAdapter(video);
});

afterAll(async () => {
  unregisterVideoAdapter(providerKey);
  unregisterPaymentGateway(testGateway.key);
  await updateSettings(staff, saved, meta);
  if (packId) await db.creditPack.deleteMany({ where: { id: packId } });
  await db.aIProvider.deleteMany({ where: { id: providerId } });
  await db.user.deleteMany({ where: { id: { in: [customer, staff] } } });
  await db.$disconnect();
});

describe("ledger safety", () => {
  it("never lets a balance go below zero", async () => {
    await expect(db.$transaction((tx) => applyCredit(tx, { userId: customer, delta: -1, reason: "GENERATION" }))).rejects.toBeInstanceOf(InsufficientCredits);
    await expect(db.user.update({ where: { id: customer }, data: { creditBalance: -5 } })).rejects.toThrow();
    expect(await getBalance(customer)).toBe(0);
  });

  it("ledger rows can't be edited", async () => {
    const r = await adminCreditChange(staff, customer, { amount: 10, kind: "GRANT", note: "Thanks for testing" }, meta);
    expect(r).toEqual({ ok: true, balance: 10 });
    const row = (await listLedger(customer)).rows[0];
    await expect(db.creditLedger.update({ where: { id: row.id }, data: { delta: 9999 } })).rejects.toThrow(/append-only/);
  });

  it("admin changes need a reason, gifts must be positive, and corrections can't overdraw", async () => {
    expect((await adminCreditChange(staff, customer, { amount: 5, kind: "GRANT", note: "" }, meta)).ok).toBe(false);
    expect((await adminCreditChange(staff, customer, { amount: -5, kind: "GRANT", note: "nope" }, meta)).ok).toBe(false);
    const over = await adminCreditChange(staff, customer, { amount: -500, kind: "ADJUSTMENT", note: "too much" }, meta);
    expect(over.ok).toBe(false);
    const fix = await adminCreditChange(staff, customer, { amount: -4, kind: "ADJUSTMENT", note: "Correction" }, meta);
    expect(fix).toEqual({ ok: true, balance: 6 });
    expect(await db.auditLog.count({ where: { targetId: customer, action: { startsWith: "credits." } } })).toBe(2);
  });

  it("deleting a staff account keeps their ledger entries (only the staff link is cleared)", async () => {
    const temp = await user(`temp-${randomToken(2).toLowerCase()}`, "ADMIN");
    await adminCreditChange(temp, customer, { amount: 1, kind: "GRANT", note: "From temp staff" }, meta);
    await db.user.delete({ where: { id: temp } });
    const row = await db.creditLedger.findFirstOrThrow({ where: { userId: customer, note: "From temp staff" } });
    expect(row.actorId).toBeNull();
    expect(row.delta).toBe(1);
    await adminCreditChange(staff, customer, { amount: -1, kind: "ADJUSTMENT", note: "Undo temp gift" }, meta);
  });
});

describe("paying for AI videos", () => {
  it("refuses a video the customer can't afford, without creating a job", async () => {
    const before = await db.generationJob.count({ where: { ownerId: customer } });
    const res = await requestVideo(customer, projectId, modelId, meta); // 10s × 3 = 30 credits, balance 6
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/needs 30 credits, but you have 6/);
    expect(await db.generationJob.count({ where: { ownerId: customer } })).toBe(before);
  });

  it("charges exactly the quoted credits when the video is queued", async () => {
    await adminCreditChange(staff, customer, { amount: 100, kind: "GRANT", note: "Top-up" }, meta);
    const res = await requestVideo(customer, projectId, modelId, meta);
    if (!res.ok) throw new Error(res.error);
    const job = await db.generationJob.findUniqueOrThrow({ where: { id: res.id } });
    expect(job).toMatchObject({ creditCost: 30, creditsCharged: 30 });
    expect(await getBalance(customer)).toBe(76);
    await drain();
    expect((await db.generationJob.findUniqueOrThrow({ where: { id: res.id } })).status).toBe("SUCCEEDED");
    expect(await getBalance(customer)).toBe(76); // success: no refund
  });

  it("refunds a failed video exactly once", async () => {
    failNext = true;
    const res = await requestVideo(customer, projectId, modelId, meta);
    if (!res.ok) throw new Error(res.error);
    expect(await getBalance(customer)).toBe(46);
    await drain();
    failNext = false;
    expect((await db.generationJob.findUniqueOrThrow({ where: { id: res.id } })).status).toBe("FAILED");
    expect(await getBalance(customer)).toBe(76);
    await refundJob(res.id, "again");
    expect(await getBalance(customer)).toBe(76);
    expect(await db.creditLedger.count({ where: { jobId: res.id, reason: "REFUND" } })).toBe(1);
  });

  it("refunds a cancelled video", async () => {
    const res = await requestVideo(customer, projectId, modelId, meta);
    if (!res.ok) throw new Error(res.error);
    expect(await getBalance(customer)).toBe(46);
    expect((await cancelJob(customer, res.id, meta)).ok).toBe(true);
    expect(await getBalance(customer)).toBe(76);
  });

  it("doesn't charge staff test generations", async () => {
    const staffProject = await db.project.create({ data: { ownerId: staff, title: "S", description: "Staff test video idea.", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", targetDurationSec: 5 } });
    const res = await requestVideo(staff, staffProject.id, modelId, meta);
    if (!res.ok) throw new Error(res.error);
    expect((await db.generationJob.findUniqueOrThrow({ where: { id: res.id } })).creditsCharged).toBe(0);
    await cancelJob(staff, res.id, meta);
  });

  it("customers can't use a model without a price", async () => {
    await db.aIModel.update({ where: { id: modelId }, data: { creditCost: null } });
    const res = await requestVideo(customer, projectId, modelId, meta);
    expect(res.ok).toBe(false);
    await db.aIModel.update({ where: { id: modelId }, data: { creditCost: 3 } });
  });
});

describe("welcome bonus", () => {
  it("is given once, only when configured", async () => {
    const before = await getBalance(customer);
    await grantSignupBonus(customer); // setting is 0 by default
    expect(await getBalance(customer)).toBe(before);
    await updateSettings(staff, { ...(await getSettings()), signupBonusCredits: 25 }, meta);
    await grantSignupBonus(customer);
    await grantSignupBonus(customer);
    expect(await getBalance(customer)).toBe(before + 25);
    expect(await db.creditLedger.count({ where: { userId: customer, note: WELCOME_NOTE } })).toBe(1);
  });
});

describe("packs and payments", () => {
  it("stores pack prices in minor units per currency", async () => {
    const res = await savePack(staff, null, { name: `Starter ${run}`, credits: 500, prices: { USD: "9.99", LKR: "3000" }, active: true, sortOrder: 1 }, meta);
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    packId = res.id;
    const pack = await db.creditPack.findUniqueOrThrow({ where: { id: packId } });
    expect(pack.prices).toEqual({ USD: 999, LKR: 300000 });
    expect(formatMoney("USD", 999)).toBe("$9.99");
  });

  it("refuses to take payment while no gateway is connected", async () => {
    const res = await startPurchase(customer, packId, "USD", "http://localhost:3000", meta);
    expect(res.ok).toBe(false);
    expect(await db.creditOrder.count({ where: { userId: customer } })).toBe(0);
  });

  it("can't switch live payments on with no live gateway", async () => {
    const res = await updateSettings(staff, { ...(await getSettings()), paymentsLive: true }, meta);
    expect(res.ok).toBe(false);
    registerPaymentGateway(testGateway); // test-mode gateway still isn't enough for live
    const again = await updateSettings(staff, { ...(await getSettings()), paymentsLive: true }, meta);
    expect(again.ok).toBe(false);
  });

  it("a test-mode purchase adds credits once, only after a verified completion with the right amount", async () => {
    const res = await startPurchase(customer, packId, "USD", "http://localhost:3000", meta);
    expect(res).toMatchObject({ ok: true });
    const order = await db.creditOrder.findFirstOrThrow({ where: { userId: customer }, orderBy: { createdAt: "desc" } });
    expect(order).toMatchObject({ status: "PENDING", credits: 500, amountMinor: 999, currency: "USD", testMode: true });
    const before = await getBalance(customer);

    expect((await completeOrder(testGateway.key, order.gatewayRef!, { amountMinor: 999, currency: "USD" })).ok).toBe(true);
    expect(await completeOrder(testGateway.key, order.gatewayRef!, { amountMinor: 999, currency: "USD" })).toEqual({ ok: true, already: true });
    expect(await getBalance(customer)).toBe(before + 500);

    await startPurchase(customer, packId, "USD", "http://localhost:3000", meta);
    const second = await db.creditOrder.findFirstOrThrow({ where: { userId: customer, status: "PENDING" } });
    const bad = await completeOrder(testGateway.key, second.gatewayRef!, { amountMinor: 1, currency: "USD" });
    expect(bad.ok).toBe(false);
    expect((await db.creditOrder.findUniqueOrThrow({ where: { id: second.id } })).status).toBe("FAILED");
    expect(await getBalance(customer)).toBe(before + 500);
  });

  it("refuses a currency the pack isn't sold in", async () => {
    const res = await startPurchase(customer, packId, "AUD", "http://localhost:3000", meta);
    expect(res.ok).toBe(false);
  });
});
