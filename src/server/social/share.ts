import "server-only";
import { db } from "../db";
import { randomToken, sha256 } from "../crypto";
import { writeAudit, type RequestMeta } from "../audit";
import { rateLimit } from "../rate-limit";

/**
 * Share links (Phase 11). The owner creates a private link to a project's finished scenes; anyone
 * with the link can watch, nobody can browse or search for it (noindex, random 256-bit token stored
 * only as a SHA-256 hash). Links can be revoked at any time and expire after the chosen period.
 * Only the project's own finished scene videos and voice-overs can be streamed through a link.
 */

export const MAX_ACTIVE_LINKS = 5;
export const EXPIRY_DAYS = [1, 7, 30, 90] as const;

export type CreateShareResult = { ok: true; token: string } | { ok: false; error: string };

export async function createShareLink(userId: string, projectId: string, input: { rightsConfirmed: boolean; days: number }, meta: RequestMeta = {}): Promise<CreateShareResult> {
  if (!input.rightsConfirmed) return { ok: false, error: "Confirm you have the right to share this movie and that everyone shown in it agreed." };
  if (!EXPIRY_DAYS.includes(input.days as (typeof EXPIRY_DAYS)[number])) return { ok: false, error: "Choose how long the link should work." };
  const { allowed } = await rateLimit(`share-create:${userId}`, 20, 3600);
  if (!allowed) return { ok: false, error: "Too many links created. Try again in an hour." };
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null }, select: { id: true } });
  if (!project) return { ok: false, error: "Project not found." };
  if ((await shareClips(projectId)).length === 0) return { ok: false, error: "Make at least one scene video before sharing." };
  const active = await db.shareLink.count({ where: { projectId, revokedAt: null, expiresAt: { gt: new Date() } } });
  if (active >= MAX_ACTIVE_LINKS) return { ok: false, error: `This project already has ${MAX_ACTIVE_LINKS} active links. Revoke one first.` };

  const token = randomToken(32);
  const link = await db.shareLink.create({
    data: { projectId, ownerId: userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + input.days * 86_400_000), rightsConfirmedAt: new Date() },
  });
  await writeAudit({ ...meta, actorId: userId, action: "share.created", targetType: "ShareLink", targetId: link.id, metadata: { projectId, days: input.days } });
  return { ok: true, token };
}

export async function revokeShareLink(userId: string, linkId: string, meta: RequestMeta = {}) {
  const res = await db.shareLink.updateMany({ where: { id: linkId, ownerId: userId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (res.count === 1) await writeAudit({ ...meta, actorId: userId, action: "share.revoked", targetType: "ShareLink", targetId: linkId });
  return res.count === 1;
}

export function listShareLinks(userId: string, projectId?: string) {
  return db.shareLink.findMany({
    where: { ownerId: userId, ...(projectId ? { projectId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, projectId: true, createdAt: true, expiresAt: true, revokedAt: true, views: true, project: { select: { title: true } } },
  });
}

/** The project's finished scenes in order: the newest successful, not-deleted video per scene. */
async function shareClips(projectId: string) {
  const scenes = await db.scene.findMany({
    where: { projectId },
    orderBy: { position: "asc" },
    include: { jobs: { where: { status: "SUCCEEDED" }, orderBy: { createdAt: "desc" }, take: 1, include: { resultAsset: { select: { id: true, deletedAt: true } } } } },
  });
  return scenes.flatMap((s) => {
    const a = s.jobs[0]?.resultAsset;
    return a && !a.deletedAt ? [{ id: a.id, title: s.title, voiceId: s.voiceAssetId, vtt: s.subtitlesVtt }] : [];
  });
}

/** A live link (not revoked, not expired, project not deleted, owner active), or null. */
async function liveLink(token: string) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const link = await db.shareLink.findUnique({
    where: { tokenHash: sha256(token) },
    include: { project: { select: { id: true, title: true, aspectRatio: true, deletedAt: true, owner: { select: { status: true } } } } },
  });
  if (!link || link.revokedAt || link.expiresAt <= new Date()) return null;
  if (link.project.deletedAt || link.project.owner.status !== "ACTIVE") return null;
  return link;
}

/** What the public watch page shows. Counts a view. */
export async function openShare(token: string) {
  const link = await liveLink(token);
  if (!link) return null;
  const clips = await shareClips(link.projectId);
  await db.shareLink.update({ where: { id: link.id }, data: { views: { increment: 1 } } });
  return { title: link.project.title, aspectRatio: link.project.aspectRatio, expiresAt: link.expiresAt, clips };
}

/** The stored file for an asset, only if it is a finished video or voice-over of the shared project. */
export async function sharedAsset(token: string, assetId: string) {
  const link = await liveLink(token);
  if (!link) return null;
  const clips = await shareClips(link.projectId);
  const allowed = clips.some((c) => c.id === assetId || c.voiceId === assetId);
  if (!allowed) return null;
  return db.uploadedAsset.findFirst({ where: { id: assetId, ownerId: link.ownerId, deletedAt: null }, select: { storageKey: true, mimeType: true } });
}
