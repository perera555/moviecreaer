/**
 * Phase 5 integration tests (real database + local storage):
 * - Runway request bodies match the official API shapes (no network call, no cost).
 * - Admin connection test uses the provider adapter and makes the provider ACTIVE only on success.
 * - AI Creative Director: photos + idea → scene plan (stand-in writing AI; no paid call), validation of
 *   the AI's output, scene editing with ownership checks, and scene-by-scene generation with photo references.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { encrypt, randomToken } from "@/src/server/crypto";
import { env } from "@/src/server/env";
import { hashPassword } from "@/src/server/auth/password";
import { registerVideoAdapter, unregisterVideoAdapter, type VideoAdapter, type VideoRequest } from "@/src/server/ai/adapters";
import { buildRunwayBody, runwayAdapter } from "@/src/server/ai/adapters/runway";
import { registerLlmAdapter, unregisterLlmAdapter, type LlmAdapter, type StructuredRequest } from "@/src/server/ai/llm";
import { runWorkerTick } from "@/src/server/ai/jobs";
import { deleteScene, directorAvailability, generateScenes, listScenes, planScenes, quoteScenes, saveScene } from "@/src/server/ai/director";
import { testProviderConnection } from "@/src/server/admin/providers";
import { getSettings, updateSettings, type PlatformSettings } from "@/src/server/settings/service";
import { deleteAsset, listAssets, streamToStorage } from "@/src/server/assets/service";
import { adminCreditChange } from "@/src/server/billing/credits";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.5.5.5", userAgent: "vitest" };
const videoKey = `p5-video-${run}`;
const llmKey = `p5-llm-${run}`;
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
const MP4 = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, ...new Array(52).fill(0)]);

let customer: string, stranger: string, staff: string;
let projectId: string, videoModelId: string, videoProviderId: string, llmProviderId: string;
let personPhoto: string, beachPhoto: string, strangerPhoto: string;
let saved: PlatformSettings;
const submitted: VideoRequest[] = [];
const llmCalls: StructuredRequest<never>[] = [];
let llmReply: unknown;

const video: VideoAdapter = {
  key: videoKey,
  async testConnection(apiKey) {
    return apiKey === "good-key" ? { ok: true, detail: "fine" } : { ok: false, error: "key rejected" };
  },
  async submit(req) {
    submitted.push(req);
    return { providerJobId: `p5-${submitted.length}` };
  },
  async poll() {
    return { state: "succeeded", output: { bytes: MP4, mimeType: "video/mp4" } };
  },
  support(model) {
    return { supported: model === "ref-model", referenceImages: 4, firstFrame: true, aspectRatios: ["16:9", "9:16"], minDurationSec: 3, maxDurationSec: 10, notes: ["likeness not guaranteed"] };
  },
};

const llm: LlmAdapter = {
  key: llmKey,
  async testConnection() {
    return { ok: true, detail: "ok" };
  },
  async structured(req) {
    llmCalls.push(req as never);
    return { data: req.schema.parse(llmReply), servedBy: "stand-in-model" };
  },
};

async function user(tag: string, role: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: role } });
  const u = await db.user.create({
    data: { email: `p5+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } },
  });
  return u.id;
}

async function photo(owner: string, kind: "PERSON" | "IMAGE", project: string | null) {
  const s = await streamToStorage(owner, kind, new Response(PNG).body!, PNG.length);
  const a = await db.uploadedAsset.create({
    data: {
      ownerId: owner, projectId: project, kind, originalName: `${kind}.png`, mimeType: s.mime, sizeBytes: s.size, sha256: s.sha256,
      storageDriver: s.driver, storageKey: s.storageKey, rightsConfirmedAt: new Date(),
      containsRealPerson: kind === "PERSON", subjectName: kind === "PERSON" ? "Me" : null,
    },
  });
  return a.id;
}

async function drain() {
  for (let i = 0; i < 20; i++) {
    await db.generationJob.updateMany({ where: { status: { in: ["QUEUED", "RUNNING"] } }, data: { lockedUntil: null } });
    if (!(await runWorkerTick())) return;
  }
}

beforeAll(async () => {
  saved = await getSettings();
  customer = await user("customer", "CUSTOMER");
  stranger = await user("stranger", "CUSTOMER");
  staff = await user("staff", "ADMIN");
  await updateSettings(staff, { ...saved, customerGenerationEnabled: true, dailyGenerationLimit: 20 }, meta);
  const p = await db.project.create({
    data: { ownerId: customer, title: "Beach holiday", description: "A cinematic travel movie of me enjoying a tropical beach holiday.", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "16:9", targetDurationSec: 20 },
  });
  projectId = p.id;
  personPhoto = await photo(customer, "PERSON", projectId);
  beachPhoto = await photo(customer, "IMAGE", projectId);
  strangerPhoto = await photo(stranger, "PERSON", null);

  const vp = await db.aIProvider.create({
    data: { key: videoKey, name: "Video", kind: "VIDEO", status: "TESTING", commercialUse: "ALLOWED", approved: true, termsUrl: "https://example.test/t", lastVerifiedAt: new Date(), apiKeyEnc: encrypt("good-key", env().ENCRYPTION_KEY), apiKeyLast4: "-key" },
  });
  videoProviderId = vp.id;
  videoModelId = (
    await db.aIModel.create({
      data: { providerId: vp.id, key: "ref-model", name: "Ref model", capabilities: ["IMAGE_TO_VIDEO", "TEXT_TO_VIDEO"], styles: [], resolutions: ["720p"], aspectRatios: ["16:9"], maxDurationSec: 10, creditCost: 12, costUnit: "second", enabled: true, approved: true },
    })
  ).id;
  const lp = await db.aIProvider.create({
    data: { key: llmKey, name: "Writer", kind: "LLM", status: "ACTIVE", commercialUse: "ALLOWED", approved: true, termsUrl: "https://example.test/t", lastVerifiedAt: new Date(), apiKeyEnc: encrypt("llm-key", env().ENCRYPTION_KEY), apiKeyLast4: "-key" },
  });
  llmProviderId = lp.id;
  await db.aIModel.create({
    data: { providerId: lp.id, key: "writer-1", name: "Writer 1", capabilities: ["LLM", "VISION"], styles: [], resolutions: [], aspectRatios: [], creditCost: 2, costUnit: "plan", enabled: true, approved: true },
  });
  // Phase 9: customers pay credits for planning and generation.
  await adminCreditChange(staff, customer, { amount: 5000, kind: "GRANT", note: "Test credits" }, meta);
});

afterAll(async () => {
  unregisterVideoAdapter(videoKey);
  unregisterLlmAdapter(llmKey);
  await updateSettings(staff, saved, meta);
  for (const u of [customer, stranger]) for (const a of await listAssets(u)) await deleteAsset(u, a.id, meta);
  await db.aIProvider.deleteMany({ where: { id: { in: [videoProviderId, llmProviderId] } } });
  await db.user.deleteMany({ where: { id: { in: [customer, stranger, staff] } } });
  await db.$disconnect();
});

describe("Runway adapter (request shapes from the official API reference)", () => {
  const base: VideoRequest = { apiKey: "x", model: "kling_4", prompt: "Me walking on a beach at sunset", aspectRatio: "16:9", durationSec: 6, images: [], imageMode: "REFERENCE" };

  it("uses photos as character references for new scenes (kling_4 text_to_video + references)", () => {
    const r = buildRunwayBody(base, ["data:image/png;base64,AAA", "data:image/png;base64,BBB"]);
    expect(r.path).toBe("/v1/text_to_video");
    expect(r.body).toEqual({ model: "kling_4", promptText: base.prompt, ratio: "1280:720", duration: 6, references: [{ uri: "data:image/png;base64,AAA" }, { uri: "data:image/png;base64,BBB" }] });
  });

  it("brings a photo to life as the first frame (gen4.5 image_to_video)", () => {
    const r = buildRunwayBody({ ...base, model: "gen4.5", imageMode: "FIRST_FRAME", durationSec: 30, aspectRatio: "9:16" }, ["data:image/png;base64,AAA"]);
    expect(r.path).toBe("/v1/image_to_video");
    expect(r.body).toEqual({ model: "gen4.5", promptText: base.prompt, ratio: "720:1280", duration: 10, promptImage: [{ uri: "data:image/png;base64,AAA", position: "first" }] });
  });

  it("refuses what the model can't do instead of guessing", () => {
    expect(() => buildRunwayBody({ ...base, model: "gen4.5" }, ["data:x"])).toThrow(/character references/);
    expect(() => buildRunwayBody({ ...base, model: "gen4.5", aspectRatio: "1:1" }, [])).toThrow(/without a photo/);
    expect(() => buildRunwayBody({ ...base, model: "mystery" }, [])).toThrow(/isn't supported/);
    expect(runwayAdapter.support("mystery").supported).toBe(false);
    expect(runwayAdapter.support("kling_4").notes.join(" ")).toMatch(/not guaranteed/);
  });
});

describe("connection test", () => {
  it("activates a provider only after its adapter's real test succeeds", async () => {
    registerVideoAdapter(video);
    registerLlmAdapter(llm);
    const ok = await testProviderConnection(staff, videoProviderId, meta);
    expect(ok.ok).toBe(true);
    expect((await db.aIProvider.findUniqueOrThrow({ where: { id: videoProviderId } })).status).toBe("ACTIVE");

    await db.aIProvider.update({ where: { id: videoProviderId }, data: { apiKeyEnc: encrypt("bad-key", env().ENCRYPTION_KEY) } });
    const bad = await testProviderConnection(staff, videoProviderId, meta);
    expect(bad).toEqual({ ok: false, message: "key rejected" });
    expect((await db.aIProvider.findUniqueOrThrow({ where: { id: videoProviderId } })).status).toBe("TESTING");

    await db.aIProvider.update({ where: { id: videoProviderId }, data: { apiKeyEnc: encrypt("good-key", env().ENCRYPTION_KEY) } });
    expect((await testProviderConnection(staff, videoProviderId, meta)).ok).toBe(true);
  });
});

describe("AI Creative Director", () => {
  it("is available once a writing AI is connected and approved", async () => {
    const a = await directorAvailability(customer);
    expect(a).toEqual({ ok: true, model: "Writer 1", credits: 2, builtIn: false });
  });

  it("sends the customer's photos to the writing AI and saves a validated scene plan", async () => {
    llmReply = {
      photoAnalysis: "Photo 1 shows you smiling in a blue shirt. Photo 2 is a palm-lined beach.",
      scenes: [
        { title: "Arrival", prompt: "The person from photo 1 in a blue shirt walks onto a white-sand beach, tracking shot.", narration: "Finally, paradise.", photos: [1, 2], mode: "REFERENCE", durationSec: 6 },
        { title: "Waves", prompt: "Slow aerial over turquoise waves at golden hour.", narration: null, photos: [], mode: "NONE", durationSec: 99 },
        { title: "Sunset", prompt: "The beach from photo 2 comes alive as the sun sets, gentle dolly-in.", narration: null, photos: [2, 7], mode: "FIRST_FRAME", durationSec: 5 },
      ],
    };
    const res = await planScenes(customer, projectId, meta);
    expect(res).toEqual({ ok: true, scenes: 3 });

    const call = llmCalls.at(-1)!;
    expect(call.apiKey).toBe("llm-key");
    expect(call.model).toBe("writer-1");
    expect(call.images).toHaveLength(2);
    expect(call.images[0].label).toMatch(/Photo 1 \(person, shows the customer-authorised person "Me"\)/);
    expect(call.text).toMatch(/tropical beach holiday/);
    expect(call.system).toMatch(/never a slideshow/);

    const scenes = await listScenes(customer, projectId);
    expect(scenes.map((s) => [s.position, s.title, s.imageMode, s.durationSec])).toEqual([
      [1, "Arrival", "REFERENCE", 6],
      [2, "Waves", "NONE", 10], // clamped to the model's maximum
      [3, "Sunset", "FIRST_FRAME", 5],
    ]);
    expect(scenes[0].referenceAssetIds).toEqual([personPhoto, beachPhoto]);
    expect(scenes[2].referenceAssetIds).toEqual([beachPhoto]); // invalid photo number 7 dropped
    expect(scenes[0].plannedBy).toBe(`${llmKey}/stand-in-model`);
    expect((await db.project.findUniqueOrThrow({ where: { id: projectId } })).photoAnalysis).toMatch(/blue shirt/);
  });

  it("rejects a plan for someone else's project", async () => {
    expect((await planScenes(stranger, projectId, meta)).ok).toBe(false);
  });

  it("lets the customer edit a scene but never reference another customer's photo", async () => {
    const [first] = await listScenes(customer, projectId);
    const res = await saveScene(customer, projectId, first.id, {
      title: "Arrival (edited)", prompt: "The person from photo 1 runs into the sea laughing, handheld camera.", narration: "",
      durationSec: 7, imageMode: "REFERENCE", referenceAssetIds: [personPhoto, strangerPhoto],
    }, meta);
    expect(res.ok).toBe(true);
    const edited = (await listScenes(customer, projectId))[0];
    expect(edited).toMatchObject({ title: "Arrival (edited)", durationSec: 7, narration: null });
    expect(edited.referenceAssetIds).toEqual([personPhoto]);
    expect((await saveScene(stranger, projectId, first.id, { title: "x", prompt: "xxxxxxxxxxxx", durationSec: 5, imageMode: "NONE", referenceAssetIds: [] }, meta)).ok).toBe(false);
  });

  it("quotes the whole movie before anything is generated", async () => {
    const model = await db.aIModel.findUniqueOrThrow({ where: { id: videoModelId }, include: { provider: true } });
    const scenes = await listScenes(customer, projectId);
    expect(quoteScenes(model, scenes)).toBe((7 + 10 + 5) * 12);
  });

  it("generates every scene as its own AI clip using the photos as references", async () => {
    const res = await generateScenes(customer, projectId, videoModelId, "missing", meta);
    expect(res).toEqual({ ok: true, queued: 3 });
    await drain();
    const byTitle = Object.fromEntries(submitted.slice(-3).map((r) => [r.prompt.slice(0, 20), r]));
    const arrival = Object.values(byTitle).find((r) => r.prompt.includes("runs into the sea"))!;
    expect(arrival.imageMode).toBe("REFERENCE");
    expect(arrival.images).toHaveLength(1);
    const sunset = Object.values(byTitle).find((r) => r.prompt.includes("sun sets"))!;
    expect(sunset.imageMode).toBe("FIRST_FRAME");
    const waves = Object.values(byTitle).find((r) => r.prompt.includes("aerial"))!;
    expect(waves.images).toHaveLength(0);

    const scenes = await listScenes(customer, projectId);
    for (const s of scenes) expect(s.jobs[0]).toMatchObject({ status: "SUCCEEDED", sceneId: s.id });
    // Original photos stay in the media library next to the generated clips.
    const assets = await listAssets(customer, undefined, projectId);
    expect(assets.filter((a) => !a.generated).map((a) => a.id).sort()).toEqual([personPhoto, beachPhoto].sort());
    expect(assets.filter((a) => a.generated)).toHaveLength(3);
  });

  it("replaces one scene without touching the others", async () => {
    expect((await generateScenes(customer, projectId, videoModelId, "missing", meta)).ok).toBe(false); // all done
    const [first] = await listScenes(customer, projectId);
    const res = await generateScenes(customer, projectId, videoModelId, first.id, meta);
    expect(res).toEqual({ ok: true, queued: 1 });
    await drain();
    const again = await listScenes(customer, projectId);
    expect(again[0].jobs.filter((j) => j.status === "SUCCEEDED")).toHaveLength(2);
    expect(again[1].jobs).toHaveLength(1);
  });

  it("deletes a scene and closes the gap in the order", async () => {
    const scenes = await listScenes(customer, projectId);
    expect((await deleteScene(customer, projectId, scenes[1].id, meta)).ok).toBe(true);
    expect((await listScenes(customer, projectId)).map((s) => s.position)).toEqual([1, 2]);
  });

  it("the database refuses invalid scenes", async () => {
    await expect(db.scene.create({ data: { projectId, position: 9, title: "x", prompt: "x", durationSec: 0, plannedBy: "t" } })).rejects.toThrow();
    await expect(db.scene.create({ data: { projectId, position: 9, title: "x", prompt: "x", durationSec: 3, plannedBy: "t", imageMode: "SLIDESHOW" } })).rejects.toThrow();
  });
});
