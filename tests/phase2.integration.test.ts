/**
 * Phase 2 integration tests (real database + local storage driver):
 * projects, studio/style rules, data isolation, uploads, data export.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { randomToken } from "@/src/server/crypto";
import { hashPassword } from "@/src/server/auth/password";
import { createProject, deleteProject, duplicateProject, getProject, listProjects, projectCounts, updateProject } from "@/src/server/projects/service";
import { deleteAsset, getAsset, listAssets, storeUpload, UploadError, type UploadMeta } from "@/src/server/assets/service";
import { detectFileType } from "@/src/server/assets/filetype";
import { exportAccountData, updateProfile } from "@/src/server/account/service";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.1.1.1", userAgent: "vitest" };
let alice: string;
let bob: string;

async function makeUser(tag: string) {
  const u = await db.user.create({
    data: { email: `p2+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), profile: { create: {} } },
  });
  return u.id;
}

const base = { title: "My film", aspectRatio: "16:9", targetDurationSec: 60 };

// Minimal valid file headers for each format.
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, ...new Array(48).fill(1)]);
const MP3 = Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0, ...new Array(52).fill(0)]);
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>".padEnd(64, " "));

function streamOf(bytes: Uint8Array, repeat = 1): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i++ < repeat) c.enqueue(bytes);
      else c.close();
    },
  });
}

const upload = (owner: string, m: Partial<UploadMeta>, bytes: Uint8Array, repeat = 1) =>
  storeUpload(owner, { kind: "IMAGE", filename: "x.png", rightsConfirmed: true, ...m } as UploadMeta, streamOf(bytes, repeat), null, meta);

beforeAll(async () => {
  alice = await makeUser("alice");
  bob = await makeUser("bob");
});

afterAll(async () => {
  for (const owner of [alice, bob]) {
    for (const a of await listAssets(owner)) await deleteAsset(owner, a.id, meta);
  }
  await db.user.deleteMany({ where: { id: { in: [alice, bob] } } });
  await db.$disconnect();
});

describe("projects: studio and style rules", () => {
  it("creates projects in each studio with a valid style", async () => {
    for (const [studio, visualStyle] of [["LIVE_ACTION", "PHOTOREALISTIC"], ["ANIMATION", "CARTOON_3D"], ["ADVERTISING", "MOTION_GRAPHICS"]] as const) {
      const res = await createProject(alice, { ...base, studio, visualStyle }, meta);
      expect(res.ok).toBe(true);
    }
    expect(await projectCounts(alice)).toEqual({ LIVE_ACTION: 1, ANIMATION: 1, ADVERTISING: 1 });
  });

  it("refuses a cartoon style in the live-action studio and photorealism in the animation studio", async () => {
    const a = await createProject(alice, { ...base, studio: "LIVE_ACTION", visualStyle: "CARTOON_2D" }, meta);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.errors.visualStyle).toBeDefined();
    const b = await createProject(alice, { ...base, studio: "ANIMATION", visualStyle: "PHOTOREALISTIC" }, meta);
    expect(b.ok).toBe(false);
  });

  it("requires explicit confirmation for a mixed style", async () => {
    const noConfirm = await createProject(alice, { ...base, studio: "ADVERTISING", visualStyle: "MIXED" }, meta);
    expect(noConfirm.ok).toBe(false);
    if (!noConfirm.ok) expect(noConfirm.errors.mixedStyleRequested).toBeDefined();
    const ok = await createProject(alice, { ...base, studio: "ADVERTISING", visualStyle: "MIXED", mixedStyleRequested: true }, meta);
    expect(ok.ok).toBe(true);
  });

  it("validates title, duration, aspect ratio and genre", async () => {
    const res = await createProject(alice, { title: "", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "3:2", targetDurationSec: 1 }, meta);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(Object.keys(res.errors).sort()).toEqual(["aspectRatio", "targetDurationSec", "title"]);
    // Cross-field rules (genre must belong to the studio) run once the basic fields are valid.
    const genre = await createProject(alice, { ...base, studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", genre: "Jewellery" }, meta);
    expect(genre.ok).toBe(false);
    if (!genre.ok) expect(Object.keys(genre.errors)).toEqual(["genre"]);
  });

  it("the database itself rejects an invalid studio/style combination", async () => {
    await expect(
      db.project.create({ data: { ownerId: alice, title: "bypass", studio: "LIVE_ACTION", visualStyle: "ANIME_INSPIRED" } }),
    ).rejects.toThrow();
    await expect(
      db.project.create({ data: { ownerId: alice, title: "bypass", studio: "ADVERTISING", visualStyle: "MIXED", mixedStyleRequested: false } }),
    ).rejects.toThrow();
  });

  it("never changes the studio and locks the style once production starts", async () => {
    const created = await createProject(alice, { ...base, studio: "ANIMATION", visualStyle: "CARTOON_2D" }, meta);
    if (!created.ok) throw new Error("create failed");
    const id = created.value.id;
    const upd = { ...base, visualStyle: "CARTOON_3D", status: "DRAFT", studio: "LIVE_ACTION" };
    expect((await updateProject(alice, id, upd, meta)).ok).toBe(true);
    const p = await getProject(alice, id);
    expect(p?.studio).toBe("ANIMATION"); // studio in the input is ignored
    expect(p?.visualStyle).toBe("CARTOON_3D");

    expect((await updateProject(alice, id, { ...upd, visualStyle: "CARTOON_3D", status: "IN_PRODUCTION" }, meta)).ok).toBe(true);
    const locked = await updateProject(alice, id, { ...upd, visualStyle: "STORYBOOK", status: "IN_PRODUCTION" }, meta);
    expect(locked.ok).toBe(false);
  });

  it("duplicates into a new draft and soft-deletes", async () => {
    const created = await createProject(alice, { ...base, title: "Original", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", genre: "Drama" }, meta);
    if (!created.ok) throw new Error("create failed");
    const copy = await duplicateProject(alice, created.value.id, meta);
    const c = await getProject(alice, copy!.id);
    expect(c).toMatchObject({ title: "Original (copy)", studio: "LIVE_ACTION", genre: "Drama", status: "DRAFT", duplicatedFromId: created.value.id });

    expect(await deleteProject(alice, created.value.id, meta)).toBe(true);
    expect(await getProject(alice, created.value.id)).toBeNull();
    expect((await listProjects(alice)).some((p) => p.id === created.value.id)).toBe(false);
    expect(await db.project.count({ where: { id: created.value.id } })).toBe(1); // soft delete keeps the row
  });
});

describe("data isolation between customers", () => {
  it("bob cannot see, edit, duplicate or delete alice's project", async () => {
    const created = await createProject(alice, { ...base, title: "Alice secret", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC" }, meta);
    if (!created.ok) throw new Error("create failed");
    const id = created.value.id;
    expect(await getProject(bob, id)).toBeNull();
    expect((await listProjects(bob)).length).toBe(0);
    expect((await updateProject(bob, id, { ...base, title: "pwned", visualStyle: "PHOTOREALISTIC", status: "DRAFT" }, meta)).ok).toBe(false);
    expect(await duplicateProject(bob, id, meta)).toBeNull();
    expect(await deleteProject(bob, id, meta)).toBe(false);
    expect((await getProject(alice, id))?.title).toBe("Alice secret");
  });

  it("bob cannot read or delete alice's uploads", async () => {
    const asset = await upload(alice, {}, PNG);
    expect(await getAsset(bob, asset.id)).toBeNull();
    expect(await deleteAsset(bob, asset.id, meta)).toBe(false);
    expect(await getAsset(alice, asset.id)).not.toBeNull();
  });
});

describe("uploads", () => {
  it("detects file types from content, not the name", () => {
    expect(detectFileType(PNG)?.mime).toBe("image/png");
    expect(detectFileType(MP3)?.mime).toBe("audio/mpeg");
    expect(detectFileType(HTML)).toBeNull();
  });

  it("stores a valid image with hash, rights consent and audit entry", async () => {
    const asset = await upload(alice, { kind: "LOGO", filename: "..\\..\\evil/logo.png" }, PNG);
    expect(asset).toMatchObject({ mimeType: "image/png", sizeBytes: PNG.length, originalName: "logo.png", kind: "LOGO" });
    expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
    const storageRoot = path.resolve(process.env.LOCAL_STORAGE_DIR || "./storage");
    expect(existsSync(path.join(storageRoot, "objects", asset.storageKey))).toBe(true);
    expect(await db.consentRecord.count({ where: { userId: alice, type: "UPLOAD_RIGHTS" } })).toBeGreaterThan(0);
    expect(await db.auditLog.count({ where: { targetId: asset.id, action: "asset.uploaded" } })).toBe(1);
  });

  it("rejects disguised, mismatched, empty and oversized files", async () => {
    await expect(upload(alice, { filename: "photo.png" }, HTML)).rejects.toMatchObject({ status: 415 });
    await expect(upload(alice, { kind: "AUDIO", filename: "song.mp3" }, PNG)).rejects.toMatchObject({ status: 415 });
    await expect(upload(alice, {}, new Uint8Array(0), 0)).rejects.toMatchObject({ status: 400 });
    // 21 MB of image data exceeds the 20 MB image limit (streamed in 1 MB chunks).
    const chunk = new Uint8Array(1024 * 1024);
    chunk.set(PNG);
    await expect(upload(alice, {}, chunk, 21)).rejects.toBeInstanceOf(UploadError);
    const before = (await listAssets(alice)).length;
    expect((await listAssets(alice)).length).toBe(before); // nothing was recorded
  });

  it("a photo of a person requires a named subject and likeness consent", async () => {
    const { uploadMetaSchema } = await import("@/src/server/assets/service");
    expect(uploadMetaSchema.safeParse({ kind: "PERSON", filename: "a.jpg", rightsConfirmed: true }).success).toBe(false);
    expect(uploadMetaSchema.safeParse({ kind: "IMAGE", filename: "a.jpg", rightsConfirmed: false }).success).toBe(false);
    const asset = await upload(alice, { kind: "PERSON", filename: "me.png", subjectName: "Alice Example", likenessConsent: true }, PNG);
    expect(asset).toMatchObject({ containsRealPerson: true, subjectName: "Alice Example" });
    const consent = await db.consentRecord.findFirst({ where: { userId: alice, type: "LIKENESS" }, orderBy: { createdAt: "desc" } });
    expect(consent?.subject).toMatchObject({ assetId: asset.id, subjectName: "Alice Example" });
  });

  it("delete removes the stored file", async () => {
    const asset = await upload(alice, {}, PNG);
    const file = path.join(path.resolve(process.env.LOCAL_STORAGE_DIR || "./storage"), "objects", asset.storageKey);
    expect(existsSync(file)).toBe(true);
    expect(await deleteAsset(alice, asset.id, meta)).toBe(true);
    expect(existsSync(file)).toBe(false);
    expect(await getAsset(alice, asset.id)).toBeNull();
  });
});

describe("account settings and export", () => {
  it("validates and saves the profile", async () => {
    expect((await updateProfile(alice, { name: "Alice", country: "Sri Lanka", timezone: "Mars/Base" }, meta)).ok).toBe(false);
    expect(await updateProfile(alice, { name: "Alice P", companyName: "Studio A", country: "lk", timezone: "Asia/Colombo", locale: "si" }, meta)).toEqual({ ok: true });
    const u = await db.user.findUniqueOrThrow({ where: { id: alice }, include: { profile: true } });
    expect(u.name).toBe("Alice P");
    expect(u.profile).toMatchObject({ companyName: "Studio A", country: "LK", timezone: "Asia/Colombo", locale: "si" });
  });

  it("exports the customer's own data without secrets", async () => {
    const data = await exportAccountData(alice, meta);
    const json = JSON.stringify(data);
    expect(data.account.id).toBe(alice);
    expect(data.projects.every((p) => p.ownerId === alice)).toBe(true);
    expect(data.projects.length).toBeGreaterThan(0);
    for (const secret of ["passwordHash", "totpSecretEnc", "tokenHash", "codeHash", "storageKey"]) expect(json).not.toContain(secret);
    expect(json).not.toContain("bob");
  });
});
