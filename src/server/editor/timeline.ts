import "server-only";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import { parseTimeline, timelineSchema, type Timeline } from "./timeline-schema";

/**
 * Timeline editor (Phase 10), server side. The editor sends the scene order plus the timeline JSON;
 * everything is validated again here: the project must be the user's, the order must list exactly the
 * project's scenes, clip edits may only refer to those scenes, and background music must be one of the
 * user's own uploaded (not AI-generated) audio files.
 */

export type EditorData = NonNullable<Awaited<ReturnType<typeof loadEditor>>>;

export async function loadEditor(userId: string, projectId: string) {
  const project = await db.project.findFirst({
    where: { id: projectId, ownerId: userId, deletedAt: null },
    select: { id: true, title: true, aspectRatio: true, timeline: true },
  });
  if (!project) return null;
  const [scenes, music] = await Promise.all([
    db.scene.findMany({
      where: { projectId },
      orderBy: { position: "asc" },
      include: {
        jobs: {
          where: { status: "SUCCEEDED" },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: { resultAsset: { select: { id: true, deletedAt: true } } },
        },
      },
    }),
    musicChoices(userId),
  ]);
  return {
    project: { id: project.id, title: project.title, aspectRatio: project.aspectRatio },
    timeline: parseTimeline(project.timeline),
    music,
    scenes: scenes.map((s) => {
      const asset = s.jobs[0]?.resultAsset;
      return {
        id: s.id,
        position: s.position,
        title: s.title,
        durationSec: s.durationSec,
        videoId: asset && !asset.deletedAt ? asset.id : null,
        voiceId: s.voiceAssetId,
        vtt: s.subtitlesVtt,
      };
    }),
  };
}

/** Audio files the customer uploaded themselves (they confirmed the rights when uploading). */
export async function musicChoices(userId: string) {
  const files = await db.uploadedAsset.findMany({
    where: { ownerId: userId, deletedAt: null, generated: false, kind: "AUDIO" },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, originalName: true },
  });
  return files.map((f) => ({ id: f.id, name: f.originalName }));
}

export type SaveTimelineResult = { ok: true; timeline: Timeline } | { ok: false; error: string };

export async function saveTimeline(userId: string, projectId: string, input: { order: unknown; timeline: unknown }, meta: RequestMeta = {}): Promise<SaveTimelineResult> {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null }, select: { id: true } });
  if (!project) return { ok: false, error: "Project not found." };

  const parsed = timelineSchema.safeParse(input.timeline);
  if (!parsed.success) return { ok: false, error: "The timeline has invalid values. Reload the editor and try again." };
  const t = parsed.data;

  const scenes = await db.scene.findMany({ where: { projectId }, select: { id: true, durationSec: true } });
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const order = Array.isArray(input.order) ? input.order.filter((x): x is string => typeof x === "string") : [];
  if (order.length !== scenes.length || new Set(order).size !== order.length || order.some((id) => !byId.has(id))) {
    return { ok: false, error: "The scenes changed since you opened the editor. Reload the editor and try again." };
  }

  // One entry per scene, only for this project's scenes; trims must leave at least half a second.
  const seen = new Set<string>();
  const clips = [];
  for (const c of t.clips) {
    const scene = byId.get(c.sceneId);
    if (!scene || seen.has(c.sceneId)) continue;
    seen.add(c.sceneId);
    if (c.trimStart + c.trimEnd > scene.durationSec - 0.5) return { ok: false, error: "A clip is trimmed shorter than half a second. Reduce the trim." };
    clips.push(c);
  }

  if (t.music) {
    const own = await db.uploadedAsset.count({ where: { id: t.music.assetId, ownerId: userId, deletedAt: null, generated: false, kind: "AUDIO" } });
    if (!own) return { ok: false, error: "Choose background music from your own uploaded audio files." };
  }

  const timeline: Timeline = { ...t, clips };
  await db.$transaction([
    ...order.map((id, i) => db.scene.update({ where: { id }, data: { position: i + 1 } })),
    db.project.update({ where: { id: projectId }, data: { timeline } }),
  ]);
  await writeAudit({ ...meta, actorId: userId, action: "project.timeline_saved", targetType: "Project", targetId: projectId, metadata: { clips: clips.length, music: !!t.music } });
  return { ok: true, timeline };
}
