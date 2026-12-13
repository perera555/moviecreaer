/**
 * Phase 10 (timeline editor) and Phase 13 (account deletion, action rate limits) integration tests.
 * Real database + local storage; no paid provider calls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { randomToken } from "@/src/server/crypto";
import { hashPassword } from "@/src/server/auth/password";
import { loadEditor, saveTimeline } from "@/src/server/editor/timeline";
import { EMPTY_TIMELINE, parseTimeline, clipLength } from "@/src/server/editor/timeline-schema";
import { storeUpload } from "@/src/server/assets/service";
import { deleteOwnAccount } from "@/src/server/account/delete";
import { adminCreditChange } from "@/src/server/billing/credits";
import { ACTION_LIMITS, actionLimit } from "@/src/server/rate-limit";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.13.13.13", userAgent: "vitest" };
const PASSWORD = "Correct-Horse-42";
const MP3 = Uint8Array.from([0xff, 0xfb, 0x90, 0x64, ...new Array(60).fill(0)]);

let customer: string, stranger: string, staff: string, leaver: string, projectId: string;
let sceneIds: string[] = [];
let ownMusic: string, strangerMusic: string;

async function user(tag: string, role: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: role } });
  return (
    await db.user.create({
      data: { email: `p13+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword(PASSWORD), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } },
    })
  ).id;
}

const stream = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes);
      c.close();
    },
  });

async function music(owner: string) {
  const a = await storeUpload(owner, { kind: "AUDIO", filename: "song.mp3", rightsConfirmed: true }, stream(MP3), MP3.length, meta);
  return a.id;
}

beforeAll(async () => {
  customer = await user("customer", "CUSTOMER");
  stranger = await user("stranger", "CUSTOMER");
  staff = await user("staff", "ADMIN");
  leaver = await user("leaver", "CUSTOMER");
  const p = await db.project.create({
    data: {
      ownerId: customer, title: "Cut test", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", targetDurationSec: 15,
      scenes: {
        create: [
          { position: 1, title: "A", prompt: "Scene A prompt", durationSec: 5, plannedBy: "customer" },
          { position: 2, title: "B", prompt: "Scene B prompt", durationSec: 5, plannedBy: "customer" },
          { position: 3, title: "C", prompt: "Scene C prompt", durationSec: 5, plannedBy: "customer" },
        ],
      },
    },
    include: { scenes: { orderBy: { position: "asc" } } },
  });
  projectId = p.id;
  sceneIds = p.scenes.map((s) => s.id);
  ownMusic = await music(customer);
  strangerMusic = await music(stranger);
});

afterAll(async () => {
  for (const u of [customer, stranger, leaver]) {
    const files = await db.uploadedAsset.findMany({ where: { ownerId: u } });
    const { storage } = await import("@/src/server/assets/storage");
    for (const f of files) await storage().remove(f.storageKey).catch(() => undefined);
  }
  await db.user.deleteMany({ where: { id: { in: [customer, stranger, staff, leaver] } } });
  await db.$disconnect();
});

describe("timeline editor (Phase 10)", () => {
  it("reads stored timelines safely", () => {
    expect(parseTimeline(null)).toEqual(EMPTY_TIMELINE);
    expect(parseTimeline({ clips: "nonsense" })).toEqual(EMPTY_TIMELINE);
    expect(clipLength(5, { trimStart: 4, trimEnd: 4 })).toBe(0.5);
  });

  it("loads only the owner's project, with own uploaded music", async () => {
    expect(await loadEditor(stranger, projectId)).toBeNull();
    const d = await loadEditor(customer, projectId);
    expect(d?.scenes.map((s) => s.id)).toEqual(sceneIds);
    expect(d?.music.map((m) => m.id)).toEqual([ownMusic]);
  });

  it("refuses strangers, stale scene lists, foreign music and over-trimmed clips", async () => {
    const order = [...sceneIds];
    expect((await saveTimeline(stranger, projectId, { order, timeline: EMPTY_TIMELINE }, meta)).ok).toBe(false);
    expect((await saveTimeline(customer, projectId, { order: order.slice(1), timeline: EMPTY_TIMELINE }, meta)).ok).toBe(false);
    expect((await saveTimeline(customer, projectId, { order: [order[0], order[0], order[1]], timeline: EMPTY_TIMELINE }, meta)).ok).toBe(false);
    const foreign = await saveTimeline(customer, projectId, { order, timeline: { ...EMPTY_TIMELINE, music: { assetId: strangerMusic, volume: 30 } } }, meta);
    expect(foreign).toMatchObject({ ok: false, error: expect.stringContaining("own uploaded audio") });
    const trimmed = await saveTimeline(
      customer,
      projectId,
      { order, timeline: { ...EMPTY_TIMELINE, clips: [{ sceneId: order[0], trimStart: 3, trimEnd: 2, transition: "CUT", text: "", muteVoice: false }] } },
      meta,
    );
    expect(trimmed.ok).toBe(false);
  });

  it("saves the new order, clip edits and music; ignores edits for other scenes", async () => {
    const order = [sceneIds[2], sceneIds[0], sceneIds[1]];
    const res = await saveTimeline(
      customer,
      projectId,
      {
        order,
        timeline: {
          ...EMPTY_TIMELINE,
          music: { assetId: ownMusic, volume: 40 },
          clips: [
            { sceneId: sceneIds[2], trimStart: 1, trimEnd: 0.5, transition: "FADE", text: "The end?", muteVoice: true },
            { sceneId: "not-a-scene", trimStart: 0, trimEnd: 0, transition: "CUT", text: "", muteVoice: false },
          ],
        },
      },
      meta,
    );
    expect(res.ok).toBe(true);
    const d = await loadEditor(customer, projectId);
    expect(d?.scenes.map((s) => s.id)).toEqual(order);
    expect(d?.scenes.map((s) => s.position)).toEqual([1, 2, 3]);
    expect(d?.timeline.music).toEqual({ assetId: ownMusic, volume: 40 });
    expect(d?.timeline.clips).toHaveLength(1);
    expect(d?.timeline.clips[0]).toMatchObject({ sceneId: sceneIds[2], transition: "FADE", text: "The end?", muteVoice: true });
    expect(await db.auditLog.count({ where: { action: "project.timeline_saved", targetId: projectId } })).toBe(1);
  });
});

describe("action rate limits (Phase 13)", () => {
  it("allows the configured number of paid actions, then blocks", async () => {
    const { limit } = ACTION_LIMITS.plan;
    for (let i = 0; i < limit; i++) expect(await actionLimit(stranger, "plan")).toBe(true);
    expect(await actionLimit(stranger, "plan")).toBe(false);
    // Separate per action and per user.
    expect(await actionLimit(stranger, "voice")).toBe(true);
    expect(await actionLimit(customer, "plan")).toBe(true);
  });
});

describe("account deletion (Phase 13)", () => {
  it("needs DELETE typed and the right password; staff can't self-delete", async () => {
    expect(await deleteOwnAccount(leaver, { password: PASSWORD, confirm: "delete me" }, meta)).toMatchObject({ ok: false });
    expect(await deleteOwnAccount(leaver, { password: "wrong-password", confirm: "DELETE" }, meta)).toMatchObject({ ok: false, error: expect.stringContaining("password") });
    expect(await deleteOwnAccount(staff, { password: PASSWORD, confirm: "DELETE" }, meta)).toMatchObject({ ok: false, error: expect.stringContaining("Staff") });
    expect((await db.user.findUniqueOrThrow({ where: { id: leaver } })).status).toBe("ACTIVE");
  });

  it("removes content and personal data, keeps de-identified ledger records", async () => {
    await adminCreditChange(staff, leaver, { amount: 25, kind: "GRANT", note: "Test credits" }, meta);
    const song = await music(leaver);
    await db.project.create({ data: { ownerId: leaver, title: "Mine", studio: "ANIMATION", visualStyle: "CARTOON_2D", targetDurationSec: 10 } });
    const res = await deleteOwnAccount(leaver, { password: PASSWORD, confirm: "DELETE" }, meta);
    expect(res).toEqual({ ok: true });

    const u = await db.user.findUniqueOrThrow({ where: { id: leaver } });
    expect(u.status).toBe("DELETED");
    expect(u.email).toBe(`deleted-${leaver}@deleted.invalid`);
    expect(u.name).toBe("Deleted user");
    expect(await db.project.count({ where: { ownerId: leaver } })).toBe(0);
    expect(await db.uploadedAsset.count({ where: { id: song } })).toBe(0);
    expect(await db.session.count({ where: { userId: leaver } })).toBe(0);
    expect(await db.userRole.count({ where: { userId: leaver } })).toBe(0);
    expect(await db.creditLedger.count({ where: { userId: leaver } })).toBeGreaterThan(0);
    expect(await db.auditLog.count({ where: { action: "account.deleted", targetId: leaver } })).toBe(1);
    // The old password no longer works and a second delete is refused.
    expect((await deleteOwnAccount(leaver, { password: PASSWORD, confirm: "DELETE" }, meta)).ok).toBe(false);
  });
});
