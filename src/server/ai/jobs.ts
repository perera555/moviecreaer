import "server-only";
import { db } from "../db";
import { env } from "../env";
import { decrypt } from "../crypto";
import { writeAudit, type RequestMeta } from "../audit";
import { hasPermission } from "../rbac/permissions";
import { getSettings } from "../settings/service";
import { storage } from "../assets/storage";
import { streamToStorage } from "../assets/service";
import { getVideoAdapter } from "./adapters";
import { applyCredit, InsufficientCredits, refundJob } from "../billing/credits";
import { runPreviewJob } from "../preview/photo-preview";
import { PREVIEW_PROVIDER } from "../preview/photo-preview-plan";

/**
 * Video generation jobs (Phase 4). A job is created only when a real, approved, ACTIVE provider with a
 * registered adapter and a stored key exists. The worker (`npm run worker`) runs queued jobs.
 */

const MAX_ATTEMPTS = 3;
const LEASE_MS = 2 * 60 * 1000;
const MAX_OUTPUT_BYTES = 200 * 1024 * 1024;
const IMAGE_KINDS = ["IMAGE", "LOGO", "PRODUCT", "PERSON"] as const;

/** Video models customers can actually use right now: approved, active, adapter present, key stored. */
export async function usableVideoModels() {
  const models = await db.aIModel.findMany({
    where: {
      enabled: true,
      approved: true,
      capabilities: { hasSome: ["TEXT_TO_VIDEO", "IMAGE_TO_VIDEO"] },
      provider: { approved: true, status: "ACTIVE", commercialUse: "ALLOWED", kind: "VIDEO", apiKeyEnc: { not: null } },
    },
    include: { provider: { select: { key: true, name: true } } },
    orderBy: { name: "asc" },
  });
  return models.filter((m) => getVideoAdapter(m.provider.key)?.support(m.key).supported);
}

/** Adapter-reported capabilities and limitations for a model (shown to customers). */
export function modelSupport(providerKey: string, modelKey: string) {
  return getVideoAdapter(providerKey)?.support(modelKey) ?? null;
}

/** Credits for one job: per-second models scale with length; everything else is per clip. */
export function quoteCredits(m: { creditCost: number | null; costUnit: string | null }, durationSec: number) {
  if (m.creditCost === null) return null;
  return /second/i.test(m.costUnit ?? "") ? m.creditCost * durationSec : m.creditCost;
}

export type AvailableModel = {
  id: string;
  name: string;
  provider: string;
  credits: number | null;
  creditCost: number | null;
  costUnit: string | null;
  maxDurationSec: number | null;
  referenceImages: number;
  notes: string[];
};

export type Availability =
  | { ok: true; models: AvailableModel[]; remainingToday: number | null }
  | { ok: false; reason: string };

/** What the project page shows next to "Generate my video". */
export async function generationAvailability(userId: string, durationSec: number): Promise<Availability> {
  const models = await usableVideoModels();
  if (models.length === 0) {
    return { ok: false, reason: "No AI video service is connected yet. The administrator needs to connect and approve one." };
  }
  const staff = await hasPermission(userId, "admin.access");
  let remainingToday: number | null = null;
  if (!staff) {
    const s = await getSettings();
    if (!s.customerGenerationEnabled) return { ok: false, reason: "Video generation isn't open to customers yet. It will open with paid plans." };
    const used = await db.generationJob.count({ where: { ownerId: userId, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
    remainingToday = Math.max(0, s.dailyGenerationLimit - used);
    if (remainingToday === 0) return { ok: false, reason: "You've reached today's generation limit. Try again tomorrow." };
  }
  return {
    ok: true,
    remainingToday,
    models: models.map((m) => {
      const d = m.maxDurationSec ? Math.min(durationSec, m.maxDurationSec) : durationSec;
      const s = modelSupport(m.provider.key, m.key);
      return {
        id: m.id, name: m.name, provider: m.provider.name, credits: quoteCredits(m, d), creditCost: m.creditCost, costUnit: m.costUnit,
        maxDurationSec: m.maxDurationSec, referenceImages: s?.referenceImages ?? 0, notes: s?.notes ?? [],
      };
    }),
  };
}

type QueueInput = {
  userId: string;
  projectId: string;
  model: Awaited<ReturnType<typeof usableVideoModels>>[number];
  prompt: string;
  aspectRatio: string;
  durationSec: number;
  inputAssetIds: string[];
  imageMode: "REFERENCE" | "FIRST_FRAME";
  sceneId?: string;
  meta: RequestMeta;
};

/** Clamps a duration to what the model and its adapter accept. */
export function clampDuration(model: { key: string; maxDurationSec: number | null; provider: { key: string } }, sec: number) {
  const s = modelSupport(model.provider.key, model.key);
  let d = Math.round(sec);
  if (s?.supported) d = Math.max(s.minDurationSec, Math.min(s.maxDurationSec, d));
  if (model.maxDurationSec) d = Math.min(d, model.maxDurationSec);
  return Math.max(1, d);
}

/**
 * Creates one QUEUED job. Callers have already checked availability and the customer's approval of the cost.
 * Customers pay the quoted credits in the same transaction (refunded automatically on failure/cancel);
 * staff test generations are not charged. A model without a price can't be used by customers.
 */
export async function queueJob(q: QueueInput): Promise<{ ok: true; job: { id: string } } | { ok: false; error: string }> {
  const durationSec = clampDuration(q.model, q.durationSec);
  const cost = quoteCredits(q.model, durationSec);
  const staff = await hasPermission(q.userId, "admin.access");
  if (!staff && cost === null) return { ok: false, error: "This AI model has no price yet. Please try again later." };
  const charge = staff ? 0 : (cost ?? 0);
  try {
    const job = await db.$transaction(async (tx) => {
      const j = await tx.generationJob.create({
        data: {
          ownerId: q.userId,
          projectId: q.projectId,
          sceneId: q.sceneId ?? null,
          modelId: q.model.id,
          providerKey: q.model.provider.key,
          modelKey: q.model.key,
          kind: "VIDEO",
          prompt: q.prompt.slice(0, 4000),
          inputAssetIds: q.inputAssetIds,
          imageMode: q.inputAssetIds.length ? q.imageMode : "REFERENCE",
          aspectRatio: q.aspectRatio,
          durationSec,
          creditCost: cost,
          creditsCharged: charge,
        },
      });
      if (charge > 0) await applyCredit(tx, { userId: q.userId, delta: -charge, reason: "GENERATION", jobId: j.id, note: `Video clip (${durationSec}s, ${q.model.name})` });
      return j;
    });
    await writeAudit({
      ...q.meta, actorId: q.userId, action: "generation.requested", targetType: "GenerationJob", targetId: job.id,
      metadata: { provider: q.model.provider.key, model: q.model.key, durationSec, sceneId: q.sceneId ?? null, photos: q.inputAssetIds.length, credits: charge },
    });
    return { ok: true, job };
  } catch (e) {
    if (e instanceof InsufficientCredits) return { ok: false, error: `${e.message} Buy more credits on the Credits page.` };
    throw e;
  }
}

/** Queues a video for a project, using the project's idea and its pictures. */
export async function requestVideo(userId: string, projectId: string, modelId: string, meta: RequestMeta) {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null } });
  if (!project) return { ok: false as const, error: "Project not found" };
  const prompt = project.description?.trim();
  if (!prompt) return { ok: false as const, error: "Describe your idea on the project first." };

  const avail = await generationAvailability(userId, project.targetDurationSec);
  if (!avail.ok) return { ok: false as const, error: avail.reason };
  const model = (await usableVideoModels()).find((m) => m.id === modelId);
  if (!model) return { ok: false as const, error: "That AI model isn't available." };
  if (model.aspectRatios.length && !model.aspectRatios.includes(project.aspectRatio)) {
    return { ok: false as const, error: `This model doesn't support the ${project.aspectRatio} screen shape. Change it under “Edit project details”.` };
  }

  const support = modelSupport(model.provider.key, model.key);
  const images = await db.uploadedAsset.findMany({
    where: { ownerId: userId, projectId, deletedAt: null, generated: false, kind: { in: [...IMAGE_KINDS] } },
    orderBy: { createdAt: "asc" },
    take: Math.max(1, support?.referenceImages ?? 1),
    select: { id: true },
  });
  // Photos become character/object references when the model supports it; otherwise the first photo opens the shot.
  const imageMode = (support?.referenceImages ?? 0) > 0 ? "REFERENCE" : "FIRST_FRAME";

  const res = await queueJob({
    userId, projectId, model, prompt, aspectRatio: project.aspectRatio, durationSec: project.targetDurationSec,
    inputAssetIds: images.map((i) => i.id), imageMode, meta,
  });
  if (!res.ok) return { ok: false as const, error: res.error };
  return { ok: true as const, id: res.job.id };
}

export function listProjectJobs(userId: string, projectId: string) {
  return db.generationJob.findMany({
    where: { ownerId: userId, projectId },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { resultAsset: { select: { id: true, mimeType: true, originalName: true, deletedAt: true } } },
  });
}

export async function cancelJob(userId: string, jobId: string, meta: RequestMeta) {
  const res = await db.generationJob.updateMany({
    where: { id: jobId, ownerId: userId, status: { in: ["QUEUED", "RUNNING"] } },
    data: { status: "CANCELLED", finishedAt: new Date(), lockedUntil: null },
  });
  if (res.count !== 1) return { ok: false as const, error: "This job can't be cancelled." };
  await refundJob(jobId, "Cancelled — credits returned");
  await writeAudit({ ...meta, actorId: userId, action: "generation.cancelled", targetType: "GenerationJob", targetId: jobId });
  return { ok: true as const };
}

// ───────────────────────────── Worker ─────────────────────────────

/** Atomically leases the next job that needs work (FOR UPDATE SKIP LOCKED: safe with several workers). */
async function claimNext(): Promise<string | null> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "GenerationJob" SET "lockedUntil" = now() + make_interval(secs => ${LEASE_MS / 1000})
    WHERE id = (
      SELECT id FROM "GenerationJob"
      WHERE status IN ('QUEUED', 'RUNNING') AND ("lockedUntil" IS NULL OR "lockedUntil" < now())
      ORDER BY "createdAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;
  return rows[0]?.id ?? null;
}

async function fail(jobId: string, error: string) {
  await db.generationJob.update({ where: { id: jobId }, data: { status: "FAILED", error: error.slice(0, 1000), finishedAt: new Date(), lockedUntil: null } });
  await refundJob(jobId, "Video failed — credits returned");
}

async function readImage(storageKey: string) {
  const { stream } = await storage().read(storageKey);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Downloads the provider's output with a size cap, without buffering it all in memory. */
function capped(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  let seen = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) {
        seen += chunk.byteLength;
        if (seen > MAX_OUTPUT_BYTES) c.error(new Error("Provider output exceeds the size limit"));
        else c.enqueue(chunk);
      },
    }),
  );
}

/** Processes one job step (submit or poll). Returns false when there was nothing to do. */
export async function runWorkerTick(): Promise<boolean> {
  const id = await claimNext();
  if (!id) return false;
  const job = await db.generationJob.findUniqueOrThrow({
    where: { id },
    include: { model: { include: { provider: true } } },
  });

  // Free photo previews are made on this server with ffmpeg; no AI provider is involved.
  if (job.providerKey === PREVIEW_PROVIDER) {
    if (job.attempts >= MAX_ATTEMPTS) await fail(id, "Preview failed after several attempts.");
    else await runPreviewJob(id);
    return true;
  }

  try {
    const provider = job.model?.provider;
    if (!job.model || !provider || provider.status !== "ACTIVE" || !provider.approved || !provider.apiKeyEnc) {
      await fail(id, "The AI provider for this job is no longer available.");
      return true;
    }
    const adapter = getVideoAdapter(provider.key);
    if (!adapter) {
      await fail(id, "No adapter is installed for this provider.");
      return true;
    }
    const apiKey = decrypt(provider.apiKeyEnc, env().ENCRYPTION_KEY);

    if (job.status === "QUEUED") {
      const assets = await db.uploadedAsset.findMany({ where: { id: { in: job.inputAssetIds }, ownerId: job.ownerId, deletedAt: null } });
      const images = await Promise.all(assets.map(async (a) => ({ bytes: await readImage(a.storageKey), mimeType: a.mimeType })));
      // Keep the scene's photo order (the first photo is the opening frame in FIRST_FRAME mode).
      const ordered = job.inputAssetIds
        .map((aid) => assets.findIndex((a) => a.id === aid))
        .filter((i) => i >= 0)
        .map((i) => images[i]);
      const { providerJobId } = await adapter.submit({
        apiKey, model: job.modelKey, prompt: job.prompt, aspectRatio: job.aspectRatio, durationSec: job.durationSec,
        images: ordered, imageMode: job.imageMode === "FIRST_FRAME" ? "FIRST_FRAME" : "REFERENCE",
      });
      await db.generationJob.update({
        where: { id },
        data: { status: "RUNNING", providerJobId, startedAt: new Date(), attempts: { increment: 1 }, progress: 5, lockedUntil: new Date(Date.now() + 10_000) },
      });
      return true;
    }

    // RUNNING: poll the provider.
    const r = await adapter.poll(apiKey, job.providerJobId!);
    if (r.state === "running") {
      await db.generationJob.update({ where: { id }, data: { progress: Math.min(95, Math.max(job.progress, r.progress ?? job.progress)), lockedUntil: new Date(Date.now() + 10_000) } });
      return true;
    }
    if (r.state === "failed") {
      await fail(id, r.error);
      return true;
    }

    let body: ReadableStream<Uint8Array>;
    if ("url" in r.output) {
      const res = await fetch(r.output.url);
      if (!res.ok || !res.body) throw new Error(`Downloading the result failed (${res.status})`);
      body = capped(res.body);
    } else {
      body = new Response(r.output.bytes as BodyInit).body!;
    }
    const stored = await streamToStorage(job.ownerId, "VIDEO", body, null);
    const asset = await db.uploadedAsset.create({
      data: {
        ownerId: job.ownerId,
        projectId: job.projectId,
        kind: "VIDEO",
        originalName: `generated-${job.id}.mp4`,
        mimeType: stored.mime,
        sizeBytes: stored.size,
        sha256: stored.sha256,
        storageDriver: stored.driver,
        storageKey: stored.storageKey,
        rightsConfirmedAt: new Date(),
        generated: true,
      },
    });
    await db.generationJob.update({
      where: { id },
      data: { status: "SUCCEEDED", progress: 100, resultAssetId: asset.id, finishedAt: new Date(), lockedUntil: null },
    });
    await writeAudit({ action: "generation.succeeded", targetType: "GenerationJob", targetId: id, metadata: { provider: provider.key, sizeBytes: stored.size } });
    return true;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (job.attempts + 1 >= MAX_ATTEMPTS) await fail(id, message);
    else await db.generationJob.update({ where: { id }, data: { attempts: { increment: 1 }, lockedUntil: new Date(Date.now() + 30_000), error: message.slice(0, 1000) } });
    return true;
  }
}
