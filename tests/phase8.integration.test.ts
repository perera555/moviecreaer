/**
 * Phase 8 integration: a real export with ffmpeg (two generated test clips, a voice-over, music, a
 * dissolve, text and subtitles) through the worker step. Skipped when ffmpeg is not installed.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { db } from "@/src/server/db";
import { randomToken } from "@/src/server/crypto";
import { hashPassword } from "@/src/server/auth/password";
import { storeUpload } from "@/src/server/assets/service";
import { storage } from "@/src/server/assets/storage";
import { ffmpegVersion, runFfmpeg } from "@/src/server/render/ffmpeg";
import { listExports, requestExport, runRenderTick } from "@/src/server/render/service";
import { saveTimeline } from "@/src/server/editor/timeline";
import { EMPTY_TIMELINE } from "@/src/server/editor/timeline-schema";

const hasFfmpeg = !!(await ffmpegVersion());
const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.8.8.8", userAgent: "vitest" };
let owner: string, stranger: string, projectId: string, emptyProject: string, sceneIds: string[], dir: string;

async function upload(kind: "VIDEO" | "AUDIO", file: string) {
  const bytes = new Uint8Array(await readFile(file));
  const body = new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(bytes), c.close()) });
  return (await storeUpload(owner, { kind, filename: path.basename(file), rightsConfirmed: true }, body, bytes.length, meta)).id;
}

async function user(tag: string) {
  const r = await db.role.findUniqueOrThrow({ where: { key: "CUSTOMER" } });
  return (await db.user.create({ data: { email: `p8+${tag}-${run}@example.test`, name: tag, passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } } })).id;
}

describe.skipIf(!hasFfmpeg)("movie export with ffmpeg", () => {
  beforeAll(async () => {
    owner = await user("owner");
    stranger = await user("stranger");
    dir = await mkdtemp(path.join(tmpdir(), "cf-render-"));
    const f = (n: string) => path.join(dir, n);
    await runFfmpeg(["-hide_banner", "-y", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=24:duration=3", "-pix_fmt", "yuv420p", f("c1.mp4")]);
    await runFfmpeg(["-hide_banner", "-y", "-f", "lavfi", "-i", "smptebars=size=480x480:rate=25:duration=3", "-pix_fmt", "yuv420p", f("c2.mp4")]);
    await runFfmpeg(["-hide_banner", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", f("voice.mp3")]);
    await runFfmpeg(["-hide_banner", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=1", f("music.mp3")]);
    const v1 = await upload("VIDEO", f("c1.mp4"));
    const v2 = await upload("VIDEO", f("c2.mp4"));
    const voice = await upload("AUDIO", f("voice.mp3"));
    await upload("AUDIO", f("music.mp3"));
    const music = (await db.uploadedAsset.findFirstOrThrow({ where: { ownerId: owner, originalName: "music.mp3" } })).id;

    const p = await db.project.create({
      data: {
        ownerId: owner, title: "Render test", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", aspectRatio: "16:9", targetDurationSec: 6,
        scenes: {
          create: [
            { position: 1, title: "One", prompt: "Scene one prompt", durationSec: 3, plannedBy: "customer", voiceAssetId: voice, subtitlesVtt: "WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello there\n" },
            { position: 2, title: "Two", prompt: "Scene two prompt", durationSec: 3, plannedBy: "customer" },
          ],
        },
      },
      include: { scenes: { orderBy: { position: "asc" } } },
    });
    projectId = p.id;
    sceneIds = p.scenes.map((s) => s.id);
    for (const [i, vid] of [v1, v2].entries()) {
      await db.generationJob.create({
        data: { ownerId: owner, projectId, sceneId: sceneIds[i], providerKey: "test", modelKey: "m", kind: "VIDEO", prompt: "x", inputAssetIds: [], aspectRatio: "16:9", durationSec: 3, status: "SUCCEEDED", resultAssetId: vid },
      });
    }
    const saved = await saveTimeline(owner, projectId, {
      order: sceneIds,
      timeline: {
        ...EMPTY_TIMELINE,
        music: { assetId: music, volume: 30 },
        clips: [
          { sceneId: sceneIds[0], trimStart: 0.5, trimEnd: 0, transition: "CUT", text: "Ella, Sri Lanka", muteVoice: false },
          { sceneId: sceneIds[1], trimStart: 0, trimEnd: 0, transition: "DISSOLVE", text: "", muteVoice: false },
        ],
      },
    }, meta);
    expect(saved.ok).toBe(true);
    emptyProject = (await db.project.create({ data: { ownerId: owner, title: "Empty", studio: "LIVE_ACTION", visualStyle: "PHOTOREALISTIC", targetDurationSec: 5 } })).id;
  }, 120_000);

  afterAll(async () => {
    for (const u of [owner, stranger]) for (const a of await db.uploadedAsset.findMany({ where: { ownerId: u } })) await storage().remove(a.storageKey).catch(() => undefined);
    await db.user.deleteMany({ where: { id: { in: [owner, stranger] } } });
    await rm(dir, { recursive: true, force: true });
    await db.$disconnect();
  });

  it("refuses strangers and projects without finished scenes", async () => {
    expect((await requestExport(stranger, projectId, meta)).ok).toBe(false);
    expect((await requestExport(owner, emptyProject, meta)).ok).toBe(false);
  });

  it("renders the saved timeline into one MP4 with video, audio and subtitles", async () => {
    const req = await requestExport(owner, projectId, meta);
    expect(req.ok).toBe(true);
    expect((await requestExport(owner, projectId, meta)).ok).toBe(false); // one export at a time
    while (await runRenderTick()) {
      /* process queued exports */
    }
    const [job] = await listExports(owner, projectId);
    expect(job.error).toBeNull();
    expect(job.status).toBe("SUCCEEDED");
    expect(job.durationSec).toBe(5); // 2.5 + 3 - 0.5 dissolve
    const asset = await db.uploadedAsset.findUniqueOrThrow({ where: { id: job.resultAssetId! } });
    expect(asset).toMatchObject({ kind: "VIDEO", mimeType: "video/mp4", generated: true, projectId });

    // Probe the stored file: one video, one audio and one subtitle stream, about 5 seconds long.
    const out = path.join(dir, "probe.mp4");
    const { stream } = await storage().read(asset.storageKey);
    await import("node:fs/promises").then(async (fs) => fs.writeFile(out, new Uint8Array(await new Response(stream).arrayBuffer())));
    const probe = await runFfmpeg(["-hide_banner", "-i", out, "-f", "null", "-"]).catch((e: Error) => ({ stderr: e.message, stdout: "" }));
    expect(probe.stderr).toMatch(/Video: h264/);
    expect(probe.stderr).toMatch(/Audio: aac/);
    expect(probe.stderr).toMatch(/Subtitle: mov_text/);
    expect(probe.stderr).toMatch(/Duration: 00:00:0[45]/);
  }, 300_000);
});
