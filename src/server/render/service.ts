import "server-only";
import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import { storage } from "../assets/storage";
import { streamToStorage } from "../assets/service";
import { MAX_BYTES } from "../assets/filetype";
import { loadEditor } from "../editor/timeline";
import { clipFor } from "../editor/timeline-schema";
import { actionLimit, TOO_MANY } from "../rate-limit";
import { buildRenderPlan, MAX_EXPORT_CLIPS, timelineLayout, timelineSubtitles, type RenderClip } from "./plan";
import { ffmpegVersion, findFont, runFfmpeg } from "./ffmpeg";

/**
 * Movie export (Phase 8). The customer asks for an export; the worker (`npm run worker`) renders the
 * saved timeline with ffmpeg into one MP4 (H.264 + AAC, soft subtitles) and stores it in the media
 * library. Exports are free for now (our own server time); a credit price can be added in admin later.
 */

const LEASE_SEC = 30 * 60;

export async function exportAvailability() {
  const version = await ffmpegVersion();
  return version ? { ok: true as const, version } : { ok: false as const, error: "Export isn't available yet: the server needs ffmpeg installed." };
}

export type RequestExportResult = { ok: true; id: string } | { ok: false; error: string };

export async function requestExport(userId: string, projectId: string, meta: RequestMeta = {}): Promise<RequestExportResult> {
  const data = await loadEditor(userId, projectId);
  if (!data) return { ok: false, error: "Project not found." };
  const ready = data.scenes.filter((s) => s.videoId);
  if (ready.length === 0) return { ok: false, error: "Make at least one scene video before exporting." };
  if (ready.length > MAX_EXPORT_CLIPS) return { ok: false, error: `Exports are limited to ${MAX_EXPORT_CLIPS} scenes.` };
  const avail = await exportAvailability();
  if (!avail.ok) return { ok: false, error: avail.error };
  if (!(await actionLimit(userId, "render"))) return { ok: false, error: TOO_MANY };
  const busy = await db.renderJob.count({ where: { projectId, status: { in: ["QUEUED", "RUNNING"] } } });
  if (busy) return { ok: false, error: "This movie is already being exported. It will appear below when it's ready." };
  const job = await db.renderJob.create({ data: { ownerId: userId, projectId, status: "QUEUED" } });
  await writeAudit({ ...meta, actorId: userId, action: "render.requested", targetType: "RenderJob", targetId: job.id, metadata: { projectId, scenes: ready.length } });
  return { ok: true, id: job.id };
}

export function listExports(userId: string, projectId: string) {
  return db.renderJob.findMany({
    where: { ownerId: userId, projectId },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { resultAsset: { select: { id: true, sizeBytes: true, deletedAt: true } } },
  });
}

async function claimNext(): Promise<string | null> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "RenderJob" SET "lockedUntil" = now() + make_interval(secs => ${LEASE_SEC}), status = 'RUNNING', "startedAt" = COALESCE("startedAt", now()), attempts = attempts + 1
    WHERE id = (
      SELECT id FROM "RenderJob"
      WHERE status IN ('QUEUED', 'RUNNING') AND ("lockedUntil" IS NULL OR "lockedUntil" < now())
      ORDER BY "createdAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;
  return rows[0]?.id ?? null;
}

async function toFile(storageKey: string, dest: string) {
  const { stream } = await storage().read(storageKey);
  await pipeline(Readable.fromWeb(stream as import("node:stream/web").ReadableStream), createWriteStream(dest));
}

/** Renders one queued export. Returns false when there was nothing to do. */
export async function runRenderTick(): Promise<boolean> {
  const id = await claimNext();
  if (!id) return false;
  const job = await db.renderJob.findUniqueOrThrow({ where: { id } });
  if (job.attempts > 2) {
    await db.renderJob.update({ where: { id }, data: { status: "FAILED", error: "Export failed after several attempts.", finishedAt: new Date(), lockedUntil: null } });
    return true;
  }
  const dir = path.join(await storage().tempDir(), `render-${randomUUID()}`);
  try {
    await mkdir(dir, { recursive: true });
    const data = await loadEditor(job.ownerId, job.projectId);
    if (!data) throw new Error("The project was deleted.");
    const scenes = data.scenes.filter((s) => s.videoId);
    if (scenes.length === 0) throw new Error("No finished scenes to export.");

    const ids = [...new Set(scenes.flatMap((s) => [s.videoId!, ...(s.voiceId ? [s.voiceId] : [])]).concat(data.timeline.music ? [data.timeline.music.assetId] : []))];
    const files = await db.uploadedAsset.findMany({ where: { id: { in: ids }, ownerId: job.ownerId, deletedAt: null }, select: { id: true, storageKey: true } });
    const keyOf = new Map(files.map((f) => [f.id, f.storageKey]));
    const local = async (assetId: string, name: string) => {
      const key = keyOf.get(assetId);
      if (!key) return null;
      await toFile(key, path.join(dir, name));
      return name;
    };

    const font = findFont();
    let hasFont = false;
    if (font) {
      await copyFile(font, path.join(dir, "font.ttf"));
      hasFont = true;
    }

    const clips: RenderClip[] = [];
    const subtitleClips: { vtt: string | null; trimStart: number; muteVoice: boolean }[] = [];
    for (const [i, s] of scenes.entries()) {
      const c = clipFor(data.timeline, s.id);
      const video = await local(s.videoId!, `v${i}.mp4`);
      if (!video) continue;
      const voice = s.voiceId ? await local(s.voiceId, `a${i}.mp3`) : null;
      let textFile: string | null = null;
      if (c.text) {
        textFile = `t${i}.txt`;
        await writeFile(path.join(dir, textFile), c.text, "utf8");
      }
      // Trims can't exceed the clip (the editor and server already check this; be safe here too).
      const trimStart = Math.min(c.trimStart, Math.max(0, s.durationSec - 0.5));
      const trimEnd = Math.min(c.trimEnd, Math.max(0, s.durationSec - 0.5 - trimStart));
      clips.push({ videoPath: video, voicePath: voice, durationSec: s.durationSec, trimStart, trimEnd, transition: c.transition, textFile, muteVoice: c.muteVoice });
      subtitleClips.push({ vtt: s.vtt, trimStart, muteVoice: c.muteVoice || !voice });
    }
    if (clips.length === 0) throw new Error("The scene videos are missing from storage.");

    const music = data.timeline.music ? await local(data.timeline.music.assetId, "music.audio") : null;
    const layout = timelineLayout(clips);
    const vtt = data.timeline.showSubtitles ? timelineSubtitles(subtitleClips, layout.starts, layout.lengths) : null;
    if (vtt) await writeFile(path.join(dir, "subs.vtt"), vtt, "utf8");

    const plan = buildRenderPlan({
      clips,
      music: music && data.timeline.music ? { path: music, volume: data.timeline.music.volume } : null,
      voiceVolume: data.timeline.voiceVolume,
      aspectRatio: data.project.aspectRatio,
      fontFile: hasFont ? "font.ttf" : null,
      subtitlesPath: vtt ? "subs.vtt" : null,
      outPath: "movie.mp4",
    });
    await runFfmpeg(plan.args, { cwd: dir, timeoutMs: 25 * 60_000 });

    const out = path.join(dir, "movie.mp4");
    const { size } = await stat(out);
    if (size > MAX_BYTES.video) throw new Error(`The movie is ${Math.round(size / 1048576)} MB, over the ${MAX_BYTES.video / 1048576} MB limit. Shorten it and try again.`);
    const stored = await streamToStorage(job.ownerId, "VIDEO", Readable.toWeb(createReadStream(out)) as ReadableStream<Uint8Array>, size);
    const safeTitle = data.project.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || "movie";
    const asset = await db.uploadedAsset.create({
      data: {
        ownerId: job.ownerId, projectId: job.projectId, kind: "VIDEO", originalName: `${safeTitle}.mp4`, mimeType: stored.mime,
        sizeBytes: stored.size, sha256: stored.sha256, storageDriver: stored.driver, storageKey: stored.storageKey,
        rightsConfirmedAt: new Date(), generated: true,
      },
    });
    const notes = [plan.textSkipped ? "On-screen text was skipped: no font found on the server (set RENDER_FONT_FILE)." : null].filter(Boolean).join(" ");
    await db.renderJob.update({
      where: { id },
      data: { status: "SUCCEEDED", resultAssetId: asset.id, durationSec: Math.round(plan.totalSec), notes: notes || null, error: null, finishedAt: new Date(), lockedUntil: null },
    });
    await writeAudit({ action: "render.succeeded", targetType: "RenderJob", targetId: id, metadata: { sizeBytes: stored.size, seconds: plan.totalSec } });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.renderJob.update({ where: { id }, data: { status: "FAILED", error: message.slice(0, 1000), finishedAt: new Date(), lockedUntil: null } });
    await writeAudit({ action: "render.failed", targetType: "RenderJob", targetId: id, metadata: { error: message.slice(0, 200) } });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return true;
}
