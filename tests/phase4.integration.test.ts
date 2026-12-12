/**
 * Phase 4 integration tests (real database + local storage): video generation jobs, availability
 * rules, spending limits, the worker's submit → poll → store cycle, cancellation and failures.
 *
 * A stand-in adapter implements the adapter contract so the pipeline is tested without calling (or
 * paying) a real provider. It is registered only inside this test process.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { encrypt, randomToken } from "@/src/server/crypto";
import { env } from "@/src/server/env";
import { hashPassword } from "@/src/server/auth/password";
import { registerVideoAdapter, unregisterVideoAdapter, type VideoAdapter, type VideoRequest } from "@/src/server/ai/adapters";
import { cancelJob, generationAvailability, listProjectJobs, quoteCredits, requestVideo, runWorkerTick } from "@/src/server/ai/jobs";
import { getSettings, updateSettings, type PlatformSettings } from "@/src/server/settings/service";
import { deleteAsset, listAssets } from "@/src/server/assets/service";
import { adminCreditChange } from "@/src/server/billing/credits";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.4.4.4", userAgent: "vitest" };
const providerKey = `p4-test-${run}`;
const MP4 = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, ...new Array(52).fill(0)]);

let customer: string;
let staff: string;
let projectId: string;
let modelId: string;
let providerId: string;
let saved: PlatformSettings;
const submitted: VideoRequest[] = [];
let polls = 0;
let failNext = false;

const adapter: VideoAdapter = {
  key: providerKey,
  async testConnection() {
    return { ok: true, detail: "test" };
  },
  async submit(req) {
    submitted.push(req);
    return { providerJobId: `pj-${submitted.length}` };
  },
  async poll() {
    polls++;
    if (failNext) return { state: "failed", error: "Provider rejected the prompt" };
    return polls % 2 === 1 ? { state: "running", progress: 40 } : { state: "succeeded", output: { bytes: MP4, mimeType: "video/mp4" } };
  },
  support(model) {
    return { supported: model === "vid-1", referenceImages: 4, firstFrame: true, aspectRatios: ["16:9"], minDurationSec: 2, maxDurationSec: 10, notes: [] };
  },
};

async function user(tag: string, role: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: role } });
  const u = await db.user.create({
    data: { email: `p4+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } },
  });
  return u.id;
}

/** Runs worker steps until no job needs work (bounded). */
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
  const p = await db.project.create({
    data: { ownerId: customer, title: "Tea hills", description: "A sunrise walk through misty tea hills.", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "16:9", targetDurationSec: 30 },
  });
  projectId = p.id;
  // The service never lets a provider become ACTIVE without a real adapter test; set it directly here.
  const provider = await db.aIProvider.create({
    data: {
      key: providerKey, name: "Test video", kind: "VIDEO", status: "ACTIVE", commercialUse: "ALLOWED", approved: true,
      termsUrl: "https://example.test/terms", lastVerifiedAt: new Date(), apiKeyEnc: encrypt("sk-test", env().ENCRYPTION_KEY), apiKeyLast4: "test",
    },
  });
  providerId = provider.id;
  const m = await db.aIModel.create({
    data: { providerId, key: "vid-1", name: "Vid 1", capabilities: ["IMAGE_TO_VIDEO"], styles: [], resolutions: ["1080p"], aspectRatios: ["16:9"], maxDurationSec: 10, creditCost: 5, costUnit: "second", enabled: true, approved: true },
  });
  modelId = m.id;
  // Phase 9: customers pay credits for generation.
  await adminCreditChange(staff, customer, { amount: 1000, kind: "GRANT", note: "Test credits" }, meta);
});

afterAll(async () => {
  unregisterVideoAdapter(providerKey);
  await updateSettings(staff, saved, meta);
  for (const a of await listAssets(customer)) await deleteAsset(customer, a.id, meta);
  await db.aIProvider.deleteMany({ where: { id: providerId } });
  await db.user.deleteMany({ where: { id: { in: [customer, staff] } } });
  await db.$disconnect();
});

describe("availability", () => {
  it("is unavailable while no adapter is installed, even with an approved ACTIVE provider", async () => {
    const a = await generationAvailability(staff, 30);
    expect(a.ok && a.models.some((m) => m.id === modelId)).toBe(false);
  });

  it("is closed to customers until the admin enables it; staff can test", async () => {
    registerVideoAdapter(adapter);
    await updateSettings(staff, { ...saved, customerGenerationEnabled: false }, meta);
    const c = await generationAvailability(customer, 30);
    expect(c.ok).toBe(false);
    const s = await generationAvailability(staff, 30);
    expect(s.ok).toBe(true);
  });

  it("quotes per-second credits for the clamped length", async () => {
    expect(quoteCredits({ creditCost: 5, costUnit: "second" }, 10)).toBe(50);
    expect(quoteCredits({ creditCost: 20, costUnit: "clip" }, 10)).toBe(20);
    expect(quoteCredits({ creditCost: null, costUnit: null }, 10)).toBeNull();
    await updateSettings(staff, { ...saved, customerGenerationEnabled: true, dailyGenerationLimit: 2 }, meta);
    const a = await generationAvailability(customer, 30);
    expect(a.ok && a.models.find((m) => m.id === modelId)?.credits).toBe(50); // 10s max × 5
  });
});

describe("jobs", () => {
  it("only the owner can request a video for a project", async () => {
    const other = await requestVideo(staff, projectId, modelId, meta);
    expect(other.ok).toBe(false);
  });

  it("queues, submits with the idea, polls and stores the result as the customer's video", async () => {
    const res = await requestVideo(customer, projectId, modelId, meta);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const job = await db.generationJob.findUniqueOrThrow({ where: { id: res.id } });
    expect(job).toMatchObject({ status: "QUEUED", durationSec: 10, creditCost: 50, aspectRatio: "16:9", providerKey });

    await drain();
    expect(submitted.at(-1)).toMatchObject({ apiKey: "sk-test", model: "vid-1", prompt: "A sunrise walk through misty tea hills.", durationSec: 10 });
    const done = await db.generationJob.findUniqueOrThrow({ where: { id: res.id }, include: { resultAsset: true } });
    expect(done.status).toBe("SUCCEEDED");
    expect(done.progress).toBe(100);
    expect(done.resultAsset).toMatchObject({ ownerId: customer, projectId, kind: "VIDEO", mimeType: "video/mp4", generated: true });
    expect((await listProjectJobs(customer, projectId))[0]!.id).toBe(res.id);
  });

  it("records provider failures with the reason", async () => {
    failNext = true;
    const res = await requestVideo(customer, projectId, modelId, meta);
    if (!res.ok) throw new Error(res.error);
    await drain();
    const job = await db.generationJob.findUniqueOrThrow({ where: { id: res.id } });
    expect(job.status).toBe("FAILED");
    expect(job.error).toBe("Provider rejected the prompt");
    failNext = false;
  });

  it("enforces the daily limit for customers", async () => {
    const res = await requestVideo(customer, projectId, modelId, meta);
    expect(res).toEqual({ ok: false, error: "You've reached today's generation limit. Try again tomorrow." });
  });

  it("cancels a queued job, and the worker leaves it alone", async () => {
    await updateSettings(staff, { ...saved, customerGenerationEnabled: true, dailyGenerationLimit: 10 }, meta);
    const res = await requestVideo(customer, projectId, modelId, meta);
    if (!res.ok) throw new Error(res.error);
    expect((await cancelJob(customer, res.id, meta)).ok).toBe(true);
    expect((await cancelJob(customer, res.id, meta)).ok).toBe(false);
    const before = submitted.length;
    await drain();
    expect(submitted.length).toBe(before);
    expect((await db.generationJob.findUniqueOrThrow({ where: { id: res.id } })).status).toBe("CANCELLED");
  });

  it("fails a job cleanly if its provider is disabled meanwhile", async () => {
    const res = await requestVideo(customer, projectId, modelId, meta);
    if (!res.ok) throw new Error(res.error);
    await db.aIProvider.update({ where: { id: providerId }, data: { status: "DISABLED" } });
    await drain();
    const job = await db.generationJob.findUniqueOrThrow({ where: { id: res.id } });
    expect(job.status).toBe("FAILED");
    expect(job.error).toMatch(/no longer available/);
    await db.aIProvider.update({ where: { id: providerId }, data: { status: "ACTIVE" } });
  });

  it("the database refuses impossible job values", async () => {
    await expect(
      db.generationJob.create({ data: { ownerId: customer, projectId, providerKey, modelKey: "x", kind: "VIDEO", prompt: "x", aspectRatio: "16:9", durationSec: 0 } }),
    ).rejects.toThrow();
  });
});
