/**
 * Phase 11 (social): platform format checks, caption limits, and private share links
 * (rights confirmation, only the project's finished files, revoke, expiry, deleted projects).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { randomToken } from "@/src/server/crypto";
import { hashPassword } from "@/src/server/auth/password";
import { storeUpload } from "@/src/server/assets/service";
import { storage } from "@/src/server/assets/storage";
import { captionProblems, checkFit, countHashtags, PLATFORMS } from "@/src/server/social/platforms";
import { createShareLink, listShareLinks, openShare, revokeShareLink, sharedAsset } from "@/src/server/social/share";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.11.11.11", userAgent: "vitest" };
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
const MP3 = Uint8Array.from([0xff, 0xfb, 0x90, 0x64, ...new Array(60).fill(0)]);

let owner: string, other: string, projectId: string, emptyProject: string, videoId: string, voiceId: string, privatePhoto: string;

const stream = (b: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(b);
      c.close();
    },
  });

async function user(tag: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: "CUSTOMER" } });
  return (await db.user.create({ data: { email: `p11+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } } })).id;
}

const p = (key: string) => PLATFORMS.find((x) => x.key === key)!;

beforeAll(async () => {
  owner = await user("owner");
  other = await user("other");
  // Stand-in "generated video": any stored file works for access checks.
  videoId = (await storeUpload(owner, { kind: "IMAGE", filename: "clip.png", rightsConfirmed: true }, stream(PNG), PNG.length, meta)).id;
  voiceId = (await storeUpload(owner, { kind: "AUDIO", filename: "voice.mp3", rightsConfirmed: true }, stream(MP3), MP3.length, meta)).id;
  privatePhoto = (await storeUpload(owner, { kind: "IMAGE", filename: "private.png", rightsConfirmed: true }, stream(PNG), PNG.length, meta)).id;
  const proj = await db.project.create({
    data: {
      ownerId: owner, title: "Shared trip", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "9:16", targetDurationSec: 10,
      scenes: { create: [{ position: 1, title: "One", prompt: "Scene one prompt", durationSec: 5, plannedBy: "customer", voiceAssetId: voiceId }] },
    },
    include: { scenes: true },
  });
  projectId = proj.id;
  await db.generationJob.create({
    data: { ownerId: owner, projectId, sceneId: proj.scenes[0].id, providerKey: "test", modelKey: "m", kind: "VIDEO", prompt: "x", inputAssetIds: [], aspectRatio: "9:16", durationSec: 5, status: "SUCCEEDED", resultAssetId: videoId },
  });
  emptyProject = (await db.project.create({ data: { ownerId: owner, title: "Empty", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", targetDurationSec: 10 } })).id;
});

afterAll(async () => {
  for (const u of [owner, other]) {
    for (const f of await db.uploadedAsset.findMany({ where: { ownerId: u } })) await storage().remove(f.storageKey).catch(() => undefined);
  }
  await db.user.deleteMany({ where: { id: { in: [owner, other] } } });
  await db.$disconnect();
});

describe("platform checks", () => {
  it("flags shape and length problems", () => {
    expect(checkFit(p("tiktok"), "9:16", 30).ok).toBe(true);
    expect(checkFit(p("youtube"), "9:16", 30).problems[0]).toMatch(/prefers 16:9/);
    expect(checkFit(p("facebook-reels"), "9:16", 120).problems[0]).toMatch(/longer/);
  });

  it("counts hashtags in any script and checks caption limits", () => {
    expect(countHashtags("Trip #Ella #ශ්‍රීලංකා #tea_hills not#tag?")).toBe(4);
    expect(captionProblems(p("instagram-reels"), "x".repeat(2201))[0]).toMatch(/too long/);
    expect(captionProblems(p("instagram-reels"), Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" "))[0]).toMatch(/hashtags/);
    expect(captionProblems(p("tiktok"), "Hello #world")).toEqual([]);
  });
});

describe("share links", () => {
  it("needs the rights confirmation, a finished scene and ownership", async () => {
    expect((await createShareLink(owner, projectId, { rightsConfirmed: false, days: 7 }, meta)).ok).toBe(false);
    expect((await createShareLink(owner, projectId, { rightsConfirmed: true, days: 3 }, meta)).ok).toBe(false);
    expect((await createShareLink(owner, emptyProject, { rightsConfirmed: true, days: 7 }, meta)).ok).toBe(false);
    expect((await createShareLink(other, projectId, { rightsConfirmed: true, days: 7 }, meta)).ok).toBe(false);
  });

  it("lets anyone with the link watch only that movie's finished files", async () => {
    const res = await createShareLink(owner, projectId, { rightsConfirmed: true, days: 7 }, meta);
    if (!res.ok) throw new Error(res.error);
    const stored = await db.shareLink.findFirstOrThrow({ where: { projectId } });
    expect(stored.tokenHash).not.toContain(res.token); // only the hash is stored

    const share = await openShare(res.token);
    expect(share?.title).toBe("Shared trip");
    expect(share?.clips).toEqual([expect.objectContaining({ id: videoId, voiceId })]);
    expect(await sharedAsset(res.token, videoId)).not.toBeNull();
    expect(await sharedAsset(res.token, voiceId)).not.toBeNull();
    expect(await sharedAsset(res.token, privatePhoto)).toBeNull();
    expect(await openShare(res.token + "x")).toBeNull();
    expect((await listShareLinks(owner, projectId))[0].views).toBe(1);

    // Revoked links stop working; only the owner can revoke.
    expect(await revokeShareLink(other, stored.id, meta)).toBe(false);
    expect(await revokeShareLink(owner, stored.id, meta)).toBe(true);
    expect(await openShare(res.token)).toBeNull();
    expect(await sharedAsset(res.token, videoId)).toBeNull();
  });

  it("stops working when expired or when the project is deleted", async () => {
    const a = await createShareLink(owner, projectId, { rightsConfirmed: true, days: 1 }, meta);
    const b = await createShareLink(owner, projectId, { rightsConfirmed: true, days: 30 }, meta);
    if (!a.ok || !b.ok) throw new Error("create failed");
    await db.shareLink.updateMany({ where: { projectId, revokedAt: null, expiresAt: { lt: new Date(Date.now() + 2 * 86_400_000) } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await openShare(a.token)).toBeNull();
    expect(await openShare(b.token)).not.toBeNull();
    await db.project.update({ where: { id: projectId }, data: { deletedAt: new Date() } });
    expect(await openShare(b.token)).toBeNull();
    await db.project.update({ where: { id: projectId }, data: { deletedAt: null } });
  });
});
