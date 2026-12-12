/**
 * Phase 6 integration tests (real database + local storage):
 * - Studio presets are valid for their studio (style, genre, shape) and can create a project.
 * - Characters: create/edit/delete with ownership checks (only own uploaded photos, max 4).
 * - Casting: only own characters; the AI Creative Director receives the cast photos first, labelled with
 *   the character's name, plus the preset's scene structure (stand-in writing AI; no paid call).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { encrypt, randomToken } from "@/src/server/crypto";
import { env } from "@/src/server/env";
import { hashPassword } from "@/src/server/auth/password";
import { registerLlmAdapter, unregisterLlmAdapter, type LlmAdapter, type StructuredRequest } from "@/src/server/ai/llm";
import { planScenes } from "@/src/server/ai/director";
import { createProject, duplicateProject } from "@/src/server/projects/service";
import { GENRES, isStyleAllowed } from "@/src/server/projects/styles";
import { PRESETS, getPreset, presetGuidance, presetsFor } from "@/src/server/studios/presets";
import { deleteCharacter, listCharacters, saveCharacter, setProjectCast, MAX_CAST } from "@/src/server/studios/characters";
import { deleteAsset, listAssets, streamToStorage } from "@/src/server/assets/service";
import { getSettings, updateSettings, type PlatformSettings } from "@/src/server/settings/service";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.6.6.6", userAgent: "vitest" };
const llmKey = `p6-llm-${run}`;
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

let customer: string, stranger: string, staff: string, llmProviderId: string;
let mePhoto: string, dogPhoto: string, strangerPhoto: string, aiPhoto: string;
let saved: PlatformSettings;
const calls: StructuredRequest<never>[] = [];

const llm: LlmAdapter = {
  key: llmKey,
  async testConnection() {
    return { ok: true, detail: "ok" };
  },
  async structured(req) {
    calls.push(req as never);
    return {
      data: req.schema.parse({
        photoAnalysis: "Photo 1 shows Maya; photo 2 shows Biscuit the dog; photo 3 is a beach.",
        scenes: [
          { title: "Maya arrives", prompt: "Maya walks onto the beach at sunrise", narration: null, photos: [1], mode: "REFERENCE", durationSec: 5 },
          { title: "Biscuit runs", prompt: "Biscuit the dog runs along the waves", narration: null, photos: [2, 3], mode: "REFERENCE", durationSec: 5 },
        ],
      }),
      servedBy: "stand-in",
    };
  },
};

async function user(tag: string, role: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: role } });
  const u = await db.user.create({
    data: { email: `p6+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } },
  });
  return u.id;
}

async function photo(owner: string, kind: "PERSON" | "IMAGE", project: string | null, generated = false) {
  const s = await streamToStorage(owner, kind, new Response(PNG).body!, PNG.length);
  const a = await db.uploadedAsset.create({
    data: {
      ownerId: owner, projectId: project, kind, originalName: `${kind}.png`, mimeType: s.mime, sizeBytes: s.size, sha256: s.sha256,
      storageDriver: s.driver, storageKey: s.storageKey, rightsConfirmedAt: new Date(), generated,
      containsRealPerson: kind === "PERSON", subjectName: kind === "PERSON" ? "Maya" : null,
    },
  });
  return a.id;
}

beforeAll(async () => {
  saved = await getSettings();
  customer = await user("customer", "CUSTOMER");
  stranger = await user("stranger", "CUSTOMER");
  staff = await user("staff", "ADMIN");
  await updateSettings(staff, { ...saved, customerGenerationEnabled: true }, meta);
  mePhoto = await photo(customer, "PERSON", null);
  dogPhoto = await photo(customer, "IMAGE", null);
  strangerPhoto = await photo(stranger, "PERSON", null);
  aiPhoto = await photo(customer, "IMAGE", null, true);
  registerLlmAdapter(llm);
  const lp = await db.aIProvider.create({
    data: { key: llmKey, name: "A P6 Writer", kind: "LLM", status: "ACTIVE", commercialUse: "ALLOWED", approved: true, termsUrl: "https://example.test/t", lastVerifiedAt: new Date(), apiKeyEnc: encrypt("k", env().ENCRYPTION_KEY), apiKeyLast4: "---k" },
  });
  llmProviderId = lp.id;
  await db.aIModel.create({
    data: { providerId: lp.id, key: "writer-p6", name: "A P6 Writer 1", capabilities: ["LLM", "VISION"], styles: [], resolutions: [], aspectRatios: [], creditCost: null, costUnit: "plan", enabled: true, approved: true },
  });
});

afterAll(async () => {
  unregisterLlmAdapter(llmKey);
  await updateSettings(staff, saved, meta);
  for (const u of [customer, stranger]) for (const a of await listAssets(u)) await deleteAsset(u, a.id, meta);
  await db.aIProvider.deleteMany({ where: { id: llmProviderId } });
  await db.user.deleteMany({ where: { id: { in: [customer, stranger, staff] } } });
  await db.$disconnect();
});

describe("studio presets", () => {
  it("every preset is valid for its own studio", () => {
    expect(new Set(PRESETS.map((p) => p.key)).size).toBe(PRESETS.length);
    for (const p of PRESETS) {
      expect(isStyleAllowed(p.studio, p.visualStyle), p.key).toBe(true);
      if (p.genre) expect(GENRES[p.studio], p.key).toContain(p.genre);
      expect(p.structure.length, p.key).toBeGreaterThan(1);
      expect(presetGuidance(p)).toContain(p.structure[0]);
    }
    for (const s of ["LIVE_ACTION", "ANIMATION", "ADVERTISING"] as const) expect(presetsFor(s).length).toBeGreaterThan(0);
  });

  it("creates a project from a preset and refuses a preset from another studio", async () => {
    const p = getPreset("product-ad")!;
    const base = { title: "Ad", description: "An ad for my tea", studio: p.studio, visualStyle: p.visualStyle, aspectRatio: p.aspectRatio, targetDurationSec: p.lengthSec, genre: p.genre };
    const ok = await createProject(customer, { ...base, presetKey: p.key }, meta);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect((await db.project.findUniqueOrThrow({ where: { id: ok.value.id } })).presetKey).toBe("product-ad");

    const bad = await createProject(customer, { ...base, presetKey: "travel-movie" }, meta);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.presetKey).toBeDefined();
  });
});

describe("characters", () => {
  let maya: string, biscuit: string;

  it("keeps only the customer's own uploaded photos (never another customer's or AI-generated ones)", async () => {
    const r = await saveCharacter(customer, null, { name: "Maya", description: "Woman, long black hair, red dress", assetIds: [mePhoto, strangerPhoto, aiPhoto] }, meta);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    maya = r.id;
    const c = await db.character.findUniqueOrThrow({ where: { id: maya } });
    expect(c.assetIds).toEqual([mePhoto]);
  });

  it("validates name and photo count", async () => {
    const r = await saveCharacter(customer, null, { name: " ", assetIds: [] }, meta);
    expect(r.ok).toBe(false);
    const many = await saveCharacter(customer, null, { name: "Too many", assetIds: ["a", "b", "c", "d", "e"] }, meta);
    expect(many.ok).toBe(false);
  });

  it("another customer cannot edit or delete it", async () => {
    const edit = await saveCharacter(stranger, maya, { name: "Hacked", assetIds: [] }, meta);
    expect(edit.ok).toBe(false);
    expect(await deleteCharacter(stranger, maya, meta)).toBe(false);
    expect((await db.character.findUniqueOrThrow({ where: { id: maya } })).name).toBe("Maya");
    expect(await listCharacters(stranger)).toHaveLength(0);
  });

  it("casts own characters only, and the Creative Director sees them first with their names", async () => {
    const b = await saveCharacter(customer, null, { name: "Biscuit", description: "Small golden dog", assetIds: [dogPhoto] }, meta);
    if (!b.ok) throw new Error("save failed");
    biscuit = b.id;
    const strangerChar = await saveCharacter(stranger, null, { name: "Not yours", assetIds: [strangerPhoto] }, meta);
    if (!strangerChar.ok) throw new Error("save failed");

    const proj = await db.project.create({
      data: { ownerId: customer, title: "Beach day", description: "Maya and her dog Biscuit spend a day at the beach.", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "16:9", targetDurationSec: 10, presetKey: "travel-movie" },
    });
    await photo(customer, "IMAGE", proj.id); // the project's own beach photo (Photo 3)
    expect(await setProjectCast(customer, proj.id, [maya, strangerChar.id, biscuit], meta)).toBe(true);
    expect((await db.project.findUniqueOrThrow({ where: { id: proj.id } })).characterIds).toEqual([maya, biscuit]);
    expect(await setProjectCast(stranger, proj.id, [strangerChar.id], meta)).toBe(false);

    calls.length = 0;
    expect(await planScenes(customer, proj.id, meta)).toEqual({ ok: true, scenes: 2 });
    const req = calls.at(-1)!;
    expect(req.images?.map((i) => i.label)).toEqual([
      'Photo 1 (person, character "Maya" (customer-authorised person))',
      'Photo 2 (image, character "Biscuit")',
      "Photo 3 (image)",
    ]);
    expect(req.text).toContain("- Maya: Woman, long black hair, red dress (photos 1)");
    expect(req.text).toContain("Template: Travel movie");

    const scenes = await db.scene.findMany({ where: { projectId: proj.id }, orderBy: { position: "asc" } });
    expect(scenes[0].referenceAssetIds).toEqual([mePhoto]);
    // No connected video model takes reference images here, so scenes start from the first photo instead.
    expect(scenes[1].imageMode).toBe("FIRST_FRAME");
    expect(scenes[1].referenceAssetIds).toEqual([dogPhoto]);
    expect(req.text).toContain("cannot use photos as character references");

    // Duplicating keeps the preset and cast; deleting a character removes it from casts.
    const copy = await duplicateProject(customer, proj.id, meta);
    expect((await db.project.findUniqueOrThrow({ where: { id: copy!.id } })).characterIds).toEqual([maya, biscuit]);
    expect(await deleteCharacter(customer, biscuit, meta)).toBe(true);
    expect((await db.project.findUniqueOrThrow({ where: { id: proj.id } })).characterIds).toEqual([maya]);
    expect((await db.project.findUniqueOrThrow({ where: { id: copy!.id } })).characterIds).toEqual([maya]);
  });

  it(`limits a cast to ${MAX_CAST} characters`, async () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_CAST + 2; i++) {
      const r = await saveCharacter(customer, null, { name: `Extra ${i}`, assetIds: [] }, meta);
      if (r.ok) ids.push(r.id);
    }
    const res = await createProject(customer, { title: "Cast", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "16:9", targetDurationSec: 30, characterIds: ids }, meta);
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    expect((await db.project.findUniqueOrThrow({ where: { id: res.value.id } })).characterIds).toHaveLength(MAX_CAST);
  });
});
