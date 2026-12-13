/**
 * Phase 7 integration tests (real database + local storage, stand-in voice service; no paid call):
 * voice-over per scene with narration, credit charge + refund on failure, ownership, subtitles,
 * and the admin connection test routed to the voice adapter.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { encrypt, randomToken } from "@/src/server/crypto";
import { env } from "@/src/server/env";
import { hashPassword } from "@/src/server/auth/password";
import { registerVoiceAdapter, unregisterVoiceAdapter, type VoiceAdapter, type SpeechRequest } from "@/src/server/ai/voice";
import { clearVoiceCache, makeVoiceover, movieSubtitles, quoteVoiceover, voiceAvailability, voiceCredits } from "@/src/server/ai/voiceover";
import { testProviderConnection } from "@/src/server/admin/providers";
import { adminCreditChange, getBalance } from "@/src/server/billing/credits";
import { deleteAsset, listAssets } from "@/src/server/assets/service";
import { getSettings, updateSettings, type PlatformSettings } from "@/src/server/settings/service";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.7.7.7", userAgent: "vitest" };
const voiceKey = `p7-voice-${run}`;
// Minimal MPEG audio frame header (0xFFFB) so the stored file is detected as audio/mpeg.
const MP3 = Uint8Array.from([0xff, 0xfb, 0x90, 0x64, ...new Array(60).fill(0)]);

let customer: string, stranger: string, staff: string, providerId: string, modelId: string, projectId: string;
let saved: PlatformSettings;
const spoken: SpeechRequest[] = [];
let failNext = false;

const voice: VoiceAdapter = {
  key: voiceKey,
  async testConnection(apiKey) {
    return apiKey === "good" ? { ok: true, detail: "plan ok" } : { ok: false, error: "bad key" };
  },
  async listVoices() {
    return [{ id: "voice-anna", name: "Anna", labels: { gender: "female" }, previewUrl: null }];
  },
  async speak(req) {
    spoken.push(req);
    if (failNext) {
      failNext = false;
      throw new Error("provider down");
    }
    const words = req.text.split(" ").map((t, i) => ({ text: t, start: i * 0.4, end: i * 0.4 + 0.35 }));
    return { bytes: MP3, mimeType: "audio/mpeg", durationSec: words.at(-1)!.end, words };
  },
};

async function user(tag: string, role: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: role } });
  return (
    await db.user.create({
      data: { email: `p7+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } },
    })
  ).id;
}

beforeAll(async () => {
  saved = await getSettings();
  customer = await user("customer", "CUSTOMER");
  stranger = await user("stranger", "CUSTOMER");
  staff = await user("staff", "ADMIN");
  await updateSettings(staff, { ...saved, customerGenerationEnabled: true }, meta);
  registerVoiceAdapter(voice);
  clearVoiceCache();
  const p = await db.aIProvider.create({
    data: {
      key: voiceKey, name: "Voice", kind: "VOICE", status: "TESTING", commercialUse: "ALLOWED", approved: true, termsUrl: "https://example.test/t",
      lastVerifiedAt: new Date(), apiKeyEnc: encrypt("good", env().ENCRYPTION_KEY), apiKeyLast4: "good",
      models: { create: { key: "v-model", name: "Voice model", capabilities: ["TTS"], styles: [], resolutions: [], aspectRatios: [], creditCost: 8, costUnit: "1k_chars", enabled: true, approved: true } },
    },
    include: { models: true },
  });
  providerId = p.id;
  modelId = p.models[0].id;
  const proj = await db.project.create({
    data: {
      ownerId: customer, title: "Ella trip", description: "Travel film", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "16:9", targetDurationSec: 15,
      scenes: {
        create: [
          { position: 1, title: "Arrive", prompt: "Arriving at Ella", narration: "Welcome to Ella.", durationSec: 5, plannedBy: "customer" },
          { position: 2, title: "Hills", prompt: "Tea hills", narration: null, durationSec: 5, plannedBy: "customer" },
          { position: 3, title: "Bridge", prompt: "Nine Arch Bridge", narration: "The train arrives.", durationSec: 5, plannedBy: "customer" },
        ],
      },
    },
  });
  projectId = proj.id;
  await adminCreditChange(staff, customer, { amount: 100, kind: "GRANT", note: "Test credits" }, meta);
});

afterAll(async () => {
  unregisterVoiceAdapter(voiceKey);
  await updateSettings(staff, saved, meta);
  for (const a of await listAssets(customer)) await deleteAsset(customer, a.id, meta);
  await db.aIProvider.deleteMany({ where: { id: providerId } });
  await db.user.deleteMany({ where: { id: { in: [customer, stranger, staff] } } });
  await db.$disconnect();
});

describe("voice-over", () => {
  it("prices per 1,000 characters, rounded up, at least 1 credit", () => {
    expect(voiceCredits({ creditCost: 8, costUnit: "1k_chars" }, 16)).toBe(1);
    expect(voiceCredits({ creditCost: 8, costUnit: "1k_chars" }, 1500)).toBe(12);
    expect(voiceCredits({ creditCost: null, costUnit: "1k_chars" }, 10)).toBeNull();
  });

  it("is unavailable until the voice provider is ACTIVE", async () => {
    expect((await voiceAvailability(customer)).ok).toBe(false);
    const t = await testProviderConnection(staff, providerId, meta);
    expect(t.ok).toBe(true);
    expect((await db.aIProvider.findUniqueOrThrow({ where: { id: providerId } })).status).toBe("ACTIVE");
    expect((await voiceAvailability(customer)).ok).toBe(true);
  });

  it("quotes only scenes with narration", async () => {
    expect(await quoteVoiceover(customer, projectId, modelId)).toEqual({ scenes: 2, chars: 34, credits: 1 });
    expect(await quoteVoiceover(stranger, projectId, modelId)).toBeNull();
  });

  it("refuses another customer's project and unknown voices", async () => {
    expect(await makeVoiceover(stranger, projectId, { modelId, voiceId: "voice-anna", language: "en" }, meta)).toEqual({ ok: false, error: "Project not found" });
    const r = await makeVoiceover(customer, projectId, { modelId, voiceId: "nope", language: "en" }, meta);
    expect(r.ok).toBe(false);
  });

  it("makes audio + subtitles per scene, charges credits, refunds a failed scene", async () => {
    const before = await getBalance(customer);
    failNext = true; // first scene fails at the provider
    spoken.length = 0;
    const r = await makeVoiceover(customer, projectId, { modelId, voiceId: "voice-anna", language: "si" }, meta);
    expect(r).toEqual({ ok: true, made: 1, failed: 1 });
    expect(spoken.map((s) => [s.text, s.languageCode, s.voiceId])).toEqual([
      ["Welcome to Ella.", "si", "voice-anna"],
      ["The train arrives.", "si", "voice-anna"],
    ]);
    // 1 credit per scene charged, the failed scene refunded.
    expect(await getBalance(customer)).toBe(before - 1);

    const scenes = await db.scene.findMany({ where: { projectId }, orderBy: { position: "asc" } });
    expect(scenes[0].voiceAssetId).toBeNull();
    expect(scenes[2].voiceAssetId).not.toBeNull();
    expect(scenes[2].voiceText).toBe("The train arrives.");
    const audio = await db.uploadedAsset.findUniqueOrThrow({ where: { id: scenes[2].voiceAssetId! } });
    expect(audio).toMatchObject({ kind: "AUDIO", mimeType: "audio/mpeg", generated: true, ownerId: customer });
    expect((await db.project.findUniqueOrThrow({ where: { id: projectId } })).voiceLanguage).toBe("si");

    // Retry makes only the missing one.
    spoken.length = 0;
    expect(await makeVoiceover(customer, projectId, { modelId, voiceId: "voice-anna", language: "si" }, meta)).toEqual({ ok: true, made: 1, failed: 0 });
    expect(spoken.map((s) => s.text)).toEqual(["Welcome to Ella."]);
  });

  it("builds whole-movie subtitles with scene offsets (owner only)", async () => {
    const vtt = await movieSubtitles(customer, projectId);
    expect(vtt).toContain("00:00:00.000 --> 00:00:01.150\nWelcome to Ella.");
    expect(vtt).toContain("00:00:10.000 --> 00:00:11.150\nThe train arrives.");
    expect(await movieSubtitles(stranger, projectId)).toBeNull();
  });
});
