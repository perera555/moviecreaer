import "server-only";
import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import { hasPermission } from "../rbac/permissions";
import { storage } from "../assets/storage";
import { streamToStorage } from "../assets/service";
import { MAX_BYTES } from "../assets/filetype";
import { actionLimit, TOO_MANY } from "../rate-limit";
import { ffmpegVersion, findFont, runFfmpeg } from "../render/ffmpeg";
import { buildPreviewArgs, captionWidth, narrationVtt, PREVIEW_MODEL, PREVIEW_PROVIDER, wrapText } from "./photo-preview-plan";
import { speakToWav } from "./tts";

/**
 * Free photo preview for admin (staff) accounts: every scene becomes a short clip made on our own
 * server with ffmpeg from the scene's photo and text. No AI service, no keys, no credits. It is labelled
 * "Preview" everywhere; it is not AI-generated video. The jobs run in the normal generation worker.
 */

export type PreviewAvailability = { ok: true } | { ok: false; reason: string };

export async function previewAvailability(userId: string): Promise<PreviewAvailability> {
  if (!(await hasPermission(userId, "admin.access"))) return { ok: false, reason: "The free photo preview is for admin accounts." };
  if (!(await ffmpegVersion())) return { ok: false, reason: "The free photo preview needs ffmpeg installed on the server." };
  return { ok: true };
}

/** Queues a preview clip for every scene that has no finished or running video (or for all, with `all`). */
export async function requestPhotoPreview(userId: string, projectId: string, opts: { all?: boolean; sceneId?: string } = {}, meta: RequestMeta = {}) {
  const avail = await previewAvailability(userId);
  if (!avail.ok) return { ok: false as const, error: avail.reason };
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null } });
  if (!project) return { ok: false as const, error: "Project not found." };
  if (!(await actionLimit(userId, "generate"))) return { ok: false as const, error: TOO_MANY };

  const scenes = await db.scene.findMany({
    where: { projectId, ...(opts.sceneId ? { id: opts.sceneId } : {}) },
    orderBy: { position: "asc" },
    include: { jobs: { select: { status: true } } },
  });
  const todo = opts.all || opts.sceneId ? scenes.filter((s) => !s.jobs.some((j) => j.status === "QUEUED" || j.status === "RUNNING")) : scenes.filter((s) => !s.jobs.some((j) => ["SUCCEEDED", "QUEUED", "RUNNING"].includes(j.status)));
  if (todo.length === 0) return { ok: false as const, error: "Every scene already has a video. Use “Make all previews again” to replace them." };

  const photos = await db.uploadedAsset.findMany({
    where: { ownerId: userId, id: { in: todo.flatMap((s) => s.referenceAssetIds) }, deletedAt: null, mimeType: { startsWith: "image/" } },
    select: { id: true },
  });
  const usable = new Set(photos.map((p) => p.id));

  await db.generationJob.createMany({
    data: todo.map((s) => ({
      ownerId: userId,
      projectId,
      sceneId: s.id,
      modelId: null,
      providerKey: PREVIEW_PROVIDER,
      modelKey: PREVIEW_MODEL,
      kind: "VIDEO",
      prompt: s.prompt.slice(0, 4000),
      inputAssetIds: s.referenceAssetIds.filter((id) => usable.has(id)).slice(0, 1),
      imageMode: "FIRST_FRAME",
      aspectRatio: project.aspectRatio,
      durationSec: s.durationSec,
      creditCost: 0,
      creditsCharged: 0,
    })),
  });
  await writeAudit({ ...meta, actorId: userId, action: "preview.requested", targetType: "Project", targetId: projectId, metadata: { scenes: todo.length } });
  return { ok: true as const, scenes: todo.length };
}

type SceneRow = { id: string; position: number; narration: string | null; voiceAssetId: string | null; voiceText: string | null };

async function readTo(storageKey: string, dest: string) {
  const { stream } = await storage().read(storageKey);
  await pipeline(Readable.fromWeb(stream as import("node:stream/web").ReadableStream), createWriteStream(dest));
}

/**
 * The scene's narration as an audio file in `dir` (relative name), or null. Keeps a voice-over that
 * already matches the narration (e.g. one made with ElevenLabs); otherwise speaks it with the free
 * built-in voice and saves it as the scene's voice-over with subtitles, so the whole-movie export
 * includes the voice and subtitles too.
 */
async function sceneVoice(ownerId: string, projectId: string, scene: SceneRow, dir: string, durationSec: number): Promise<string | null> {
  const text = scene.narration?.trim();
  if (!text) return null;

  if (scene.voiceAssetId && scene.voiceText === scene.narration) {
    const a = await db.uploadedAsset.findFirst({ where: { id: scene.voiceAssetId, ownerId, deletedAt: null }, select: { storageKey: true } });
    if (a) {
      await readTo(a.storageKey, path.join(dir, "voice.audio"));
      return "voice.audio";
    }
  }

  await writeFile(path.join(dir, "narration.txt"), text, "utf8");
  if (!(await speakToWav(path.join(dir, "narration.txt"), path.join(dir, "voice.wav")))) return null;
  const conv = await runFfmpeg(["-nostdin", "-y", "-i", "voice.wav", "-ac", "2", "-ar", "48000", "-c:a", "libmp3lame", "-b:a", "128k", "voice.mp3"], { cwd: dir, timeoutMs: 120_000 });
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(conv.stderr);
  const spoken = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : durationSec;

  const out = path.join(dir, "voice.mp3");
  const { size } = await stat(out);
  const stored = await streamToStorage(ownerId, "AUDIO", Readable.toWeb(createReadStream(out)) as ReadableStream<Uint8Array>, size);
  const asset = await db.uploadedAsset.create({
    data: {
      ownerId, projectId, kind: "AUDIO", originalName: `voice-scene-${scene.position}.mp3`, mimeType: stored.mime,
      sizeBytes: stored.size, sha256: stored.sha256, storageDriver: stored.driver, storageKey: stored.storageKey,
      rightsConfirmedAt: new Date(), generated: true,
    },
  });
  await db.scene.update({
    where: { id: scene.id },
    data: { voiceAssetId: asset.id, voiceText: scene.narration, subtitlesVtt: narrationVtt(text, 0, Math.min(durationSec, spoken)) },
  });
  return "voice.mp3";
}

/** Renders one claimed preview job (called by the generation worker). */
export async function runPreviewJob(jobId: string): Promise<void> {
  const job = await db.generationJob.findUniqueOrThrow({ where: { id: jobId }, include: { scene: true } });
  const dir = path.join(await storage().tempDir(), `preview-${randomUUID()}`);
  await db.generationJob.update({
    where: { id: jobId },
    data: { status: "RUNNING", startedAt: new Date(), attempts: { increment: 1 }, progress: 10, lockedUntil: new Date(Date.now() + 10 * 60_000) },
  });
  try {
    await mkdir(dir, { recursive: true });
    const scene = job.scene;
    const sceneIndex = scene ? scene.position - 1 : 0;

    let photo: string | null = null;
    if (job.inputAssetIds[0]) {
      const a = await db.uploadedAsset.findFirst({ where: { id: job.inputAssetIds[0], ownerId: job.ownerId, deletedAt: null } });
      if (a) {
        const { stream } = await storage().read(a.storageKey);
        await pipeline(Readable.fromWeb(stream as import("node:stream/web").ReadableStream), createWriteStream(path.join(dir, "photo.img")));
        photo = "photo.img";
      }
    }

    const fontPath = findFont();
    let font: string | null = null;
    if (fontPath) {
      await copyFile(fontPath, path.join(dir, "font.ttf"));
      font = "font.ttf";
    }
    const write = async (name: string, text: string | null | undefined) => {
      if (!text?.trim()) return null;
      await writeFile(path.join(dir, name), text, "utf8");
      return name;
    };
    const titleFile = await write("title.txt", scene?.title);
    const captionFile = await write("caption.txt", scene?.narration ? wrapText(scene.narration, captionWidth(job.aspectRatio)) : null);
    const labelFile = await write("label.txt", "Preview");
    await db.generationJob.update({ where: { id: jobId }, data: { progress: 30 } });
    const voice = scene ? await sceneVoice(job.ownerId, job.projectId, scene, dir, job.durationSec) : null;
    await db.generationJob.update({ where: { id: jobId }, data: { progress: 60 } });

    await runFfmpeg(
      buildPreviewArgs({ photo, durationSec: job.durationSec, aspectRatio: job.aspectRatio, motion: sceneIndex, font, titleFile, captionFile, labelFile, voice, out: "clip.mp4" }),
      { cwd: dir, timeoutMs: 9 * 60_000 },
    );

    const out = path.join(dir, "clip.mp4");
    const { size } = await stat(out);
    if (size > MAX_BYTES.video) throw new Error("The preview clip is too large.");
    const stored = await streamToStorage(job.ownerId, "VIDEO", Readable.toWeb(createReadStream(out)) as ReadableStream<Uint8Array>, size);
    const asset = await db.uploadedAsset.create({
      data: {
        ownerId: job.ownerId, projectId: job.projectId, kind: "VIDEO", originalName: `preview-scene-${sceneIndex + 1}.mp4`, mimeType: stored.mime,
        sizeBytes: stored.size, sha256: stored.sha256, storageDriver: stored.driver, storageKey: stored.storageKey,
        rightsConfirmedAt: new Date(), generated: true,
      },
    });
    await db.generationJob.update({
      where: { id: jobId },
      data: { status: "SUCCEEDED", progress: 100, resultAssetId: asset.id, error: null, finishedAt: new Date(), lockedUntil: null },
    });
    await writeAudit({ action: "preview.succeeded", targetType: "GenerationJob", targetId: jobId, metadata: { sizeBytes: stored.size } });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.generationJob.update({ where: { id: jobId }, data: { status: "FAILED", error: `Preview failed: ${message}`.slice(0, 1000), finishedAt: new Date(), lockedUntil: null } });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
