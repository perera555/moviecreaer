import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import { storage } from "./storage";
import { detectFileType, KIND_CATEGORY, MAX_BYTES, MAX_UPLOAD_BYTES } from "./filetype";

export const ASSET_KINDS = ["IMAGE", "LOGO", "PRODUCT", "PERSON", "VIDEO", "AUDIO"] as const;
export type AssetKindKey = (typeof ASSET_KINDS)[number];

export const uploadMetaSchema = z
  .object({
    kind: z.enum(ASSET_KINDS),
    filename: z.string().trim().min(1).max(255),
    rightsConfirmed: z.literal(true, { error: "Confirm that you own this file or are licensed to use it" }),
    // PERSON uploads: the customer must name the person and confirm consent to use their likeness.
    subjectName: z.string().trim().max(120).optional(),
    likenessConsent: z.boolean().optional(),
    // Optional: attach the file to one of the uploader's own projects.
    projectId: z.string().trim().min(1).max(40).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "PERSON") {
      if (!v.subjectName) ctx.addIssue({ code: "custom", path: ["subjectName"], message: "Name the person in the photo" });
      if (v.likenessConsent !== true) {
        ctx.addIssue({ code: "custom", path: ["likenessConsent"], message: "Confirm you are this person or have their documented consent" });
      }
    }
  });

export type UploadMeta = z.infer<typeof uploadMetaSchema>;

export class UploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Clean display name: no paths or control characters. */
function cleanName(name: string) {
  return path.basename(name.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 255) || "upload";
}

/**
 * Streams an upload to a temp file while enforcing the size cap and hashing it, then checks the
 * real file type from its first bytes, then commits it to storage and records it. Nothing is kept
 * if any check fails. The body is never fully buffered in memory.
 */
export async function storeUpload(
  ownerId: string,
  meta: UploadMeta,
  body: ReadableStream<Uint8Array>,
  declaredLength: number | null,
  req: RequestMeta,
) {
  if (meta.projectId) {
    const project = await db.project.findFirst({ where: { id: meta.projectId, ownerId, deletedAt: null }, select: { id: true } });
    if (!project) throw new UploadError("Project not found.", 404);
  }
  const stored = await streamToStorage(ownerId, meta.kind, body, declaredLength);
  const asset = await db.uploadedAsset.create({
    data: {
      ownerId,
      projectId: meta.projectId ?? null,
      kind: meta.kind,
      originalName: cleanName(meta.filename),
      mimeType: stored.mime,
      sizeBytes: stored.size,
      sha256: stored.sha256,
      storageDriver: stored.driver,
      storageKey: stored.storageKey,
      rightsConfirmedAt: new Date(),
      containsRealPerson: meta.kind === "PERSON",
      subjectName: meta.kind === "PERSON" ? (meta.subjectName ?? null) : null,
    },
  });

  const consentBase = { userId: ownerId, granted: true, ipAddress: req.ipAddress ?? null, userAgent: req.userAgent ?? null };
  await db.consentRecord.create({ data: { ...consentBase, type: "UPLOAD_RIGHTS", subject: { assetId: asset.id } } });
  if (meta.kind === "PERSON") {
    await db.consentRecord.create({
      data: { ...consentBase, type: "LIKENESS", subject: { assetId: asset.id, subjectName: meta.subjectName ?? null } },
    });
  }
  await writeAudit({ ...req, actorId: ownerId, action: "asset.uploaded", targetType: "UploadedAsset", targetId: asset.id, metadata: { kind: asset.kind, mime: asset.mimeType, size: stored.size } });
  return asset;
}

/**
 * Streams bytes to a temp file while enforcing the size cap and hashing, checks the real type from
 * the first bytes against the expected kind, then commits to storage. Nothing is kept on failure.
 */
export async function streamToStorage(ownerId: string, kind: AssetKindKey, body: ReadableStream<Uint8Array>, declaredLength: number | null) {
  const category = KIND_CATEGORY[kind];
  const limit = MAX_BYTES[category];
  if (declaredLength !== null && declaredLength > limit) {
    throw new UploadError(`File too large. The limit for ${category} files is ${limit / 1024 / 1024} MB.`, 413);
  }
  const store = storage();
  const tempPath = path.join(await store.tempDir(), `${randomUUID()}.part`);
  const hash = createHash("sha256");
  const head: number[] = [];
  let size = 0;
  try {
    const out = createWriteStream(tempPath);
    const reader = body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit || size > MAX_UPLOAD_BYTES) {
          throw new UploadError(`File too large. The limit for ${category} files is ${limit / 1024 / 1024} MB.`, 413);
        }
        if (head.length < 64) head.push(...value.subarray(0, 64 - head.length));
        hash.update(value);
        if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
      }
    } finally {
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
    }
    if (size === 0) throw new UploadError("The file is empty.", 400);
    const detected = detectFileType(Uint8Array.from(head));
    if (!detected) throw new UploadError("Unsupported file format. Use PNG, JPEG, WebP, GIF, MP4, MOV, WebM, MP3, WAV, OGG or FLAC.", 415);
    if (detected.category !== category) {
      throw new UploadError(`This file is ${detected.category}, but "${kind.toLowerCase()}" expects ${category}.`, 415);
    }
    const storageKey = `${ownerId}/${randomUUID()}`;
    await store.commit(tempPath, storageKey);
    return { storageKey, size, sha256: hash.digest("hex"), mime: detected.mime, driver: store.name };
  } finally {
    await rm(tempPath, { force: true });
  }
}

export function listAssets(ownerId: string, kind?: AssetKindKey, projectId?: string) {
  return db.uploadedAsset.findMany({
    where: { ownerId, deletedAt: null, ...(kind ? { kind } : {}), ...(projectId ? { projectId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}

export function getAsset(ownerId: string, id: string) {
  return db.uploadedAsset.findFirst({ where: { id, ownerId, deletedAt: null } });
}

/** Soft-deletes the record and removes the stored file. */
export async function deleteAsset(ownerId: string, id: string, req: RequestMeta): Promise<boolean> {
  const asset = await getAsset(ownerId, id);
  if (!asset) return false;
  await db.uploadedAsset.update({ where: { id: asset.id }, data: { deletedAt: new Date() } });
  await storage().remove(asset.storageKey);
  await writeAudit({ ...req, actorId: ownerId, action: "asset.deleted", targetType: "UploadedAsset", targetId: id });
  return true;
}

export async function storageUsage(ownerId: string) {
  const agg = await db.uploadedAsset.aggregate({ where: { ownerId, deletedAt: null }, _sum: { sizeBytes: true }, _count: { _all: true } });
  return { bytes: agg._sum.sizeBytes ?? 0, count: agg._count._all };
}
