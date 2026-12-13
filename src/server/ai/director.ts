import "server-only";
import { z } from "zod";
import { db } from "../db";
import { env } from "../env";
import { decrypt } from "../crypto";
import { writeAudit, type RequestMeta } from "../audit";
import { hasPermission } from "../rbac/permissions";
import { getSettings } from "../settings/service";
import { storage } from "../assets/storage";
import { getLlmAdapter, type LlmImage } from "./llm";
import { clampDuration, generationAvailability, modelSupport, queueJob, quoteCredits, usableVideoModels } from "./jobs";
import { applyCredit, getBalance, InsufficientCredits } from "../billing/credits";
import { projectCast } from "../studios/characters";
import { getPreset, presetGuidance } from "../studios/presets";
import { basicPlan } from "./basic-planner";

/**
 * AI Creative Director (Phase 5). Looks at the customer's photos and idea, then writes a scene-by-scene
 * plan. Every scene is a separate, editable, re-generatable AI video clip that uses the customer's photos
 * as visual references, so the result is newly generated footage, not a slideshow of the photos.
 */

const PHOTO_KINDS = ["IMAGE", "LOGO", "PRODUCT", "PERSON"] as const;
const MAX_PHOTOS = 8;
const MAX_SCENES = 12;
const PLANS_PER_DAY = 10;

export async function usableWritingModels() {
  const models = await db.aIModel.findMany({
    where: {
      enabled: true,
      approved: true,
      capabilities: { has: "LLM" },
      provider: { approved: true, status: "ACTIVE", commercialUse: "ALLOWED", kind: "LLM", apiKeyEnc: { not: null } },
    },
    include: { provider: true },
    orderBy: { name: "asc" },
  });
  return models.filter((m) => getLlmAdapter(m.provider.key));
}

export type DirectorAvailability = { ok: true; model: string; credits: number | null; builtIn: boolean } | { ok: false; reason: string };

export const BUILT_IN_PLANNER = "The free built-in planner";

/**
 * Who plans: the connected writing AI (Claude) when there is one, otherwise the free built-in planner
 * (story templates, no outside service, no cost). Staff never pay credits.
 */
export async function directorAvailability(userId: string): Promise<DirectorAvailability> {
  const [writer] = await usableWritingModels();
  const staff = await hasPermission(userId, "admin.access");
  if (!staff) {
    // The "not open to customers yet" switch protects paid AI; the free built-in planner costs nothing.
    if (writer && !(await getSettings()).customerGenerationEnabled) return { ok: false, reason: "AI planning isn't open to customers yet. It will open with paid plans." };
    const used = await db.auditLog.count({ where: { actorId: userId, action: "director.planned", createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (used >= PLANS_PER_DAY) return { ok: false, reason: "You've planned a lot of movies today. Try again tomorrow." };
  }
  if (!writer) return { ok: true, model: BUILT_IN_PLANNER, credits: 0, builtIn: true };
  return { ok: true, model: writer.name, credits: staff ? 0 : writer.creditCost, builtIn: false };
}

const planSchema = z.object({
  photoAnalysis: z.string().describe("Plain-language description of what is in each photo and how it will be used."),
  scenes: z
    .array(
      z.object({
        title: z.string().describe("Short scene title, max 8 words."),
        prompt: z.string().describe("Detailed prompt for the video model: subject, appearance, action, setting, lighting, camera movement."),
        narration: z.string().nullable().describe("Optional voice-over or subtitle line, or null."),
        photos: z.array(z.number().int()).describe("1-based numbers of the customer's photos used as visual references in this scene."),
        mode: z.enum(["REFERENCE", "FIRST_FRAME", "NONE"]).describe("REFERENCE: new scene featuring the photographed subject. FIRST_FRAME: bring that exact photo to life. NONE: no photo."),
        durationSec: z.number().int(),
      }),
    )
    .min(1),
});

function systemPrompt() {
  return [
    "You are the Creative Director of CINEFORGE AI, a studio that turns a customer's idea and photos into a short movie, cartoon or advertisement.",
    "You plan scenes that an image-to-video AI model will generate one by one. Every scene must be newly generated footage — never a slideshow, zoom or pan over a still photo.",
    "Rules:",
    "- Study each photo first. Identify whether it shows a person, product, logo, place/hotel, or something else, and describe the visual details that matter (clothing, hair, colours, materials, architecture).",
    "- Use the photos as references: when a person, product or place should appear in a scene, list that photo in `photos`. Repeat the subject's key visual details in every prompt so the person/product stays consistent between scenes.",
    "- Use mode REFERENCE to place the photographed subject into a new setting or action (e.g. the person walking on a beach). Use FIRST_FRAME only when the scene should start exactly from that photo (e.g. bring a hotel photo to life, a logo end card). Use NONE for scenes with no customer subject (e.g. scenery establishing shots).",
    "- Logos must be shown faithfully and never redesigned; prefer a final FIRST_FRAME scene that starts from the logo photo.",
    "- Describe realistic motion, expressions, environment, lighting and cinematic camera movement in each prompt. No on-screen text, no watermarks.",
    "- Never invent a real person's name or identity, never depict public figures, and keep content suitable for all audiences.",
    "- Write narration only when it helps the story or the customer asked for voice-over/dialogue; otherwise null.",
    "- Write `photoAnalysis` for the customer in friendly, plain English.",
  ].join("\n");
}

export type PlanResult = { ok: true; scenes: number } | { ok: false; error: string };

/** Asks the writing AI for a scene plan and replaces the project's scenes with it. */
export async function planScenes(userId: string, projectId: string, meta: RequestMeta): Promise<PlanResult> {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null } });
  if (!project) return { ok: false, error: "Project not found" };
  const idea = project.description?.trim();
  if (!idea) return { ok: false, error: "Describe your idea on the project first." };

  const avail = await directorAvailability(userId);
  if (!avail.ok) return { ok: false, error: avail.reason };
  const [writer] = await usableWritingModels();

  // The video model the scenes are planned for decides scene length and whether photos can be references.
  const [video] = await usableVideoModels();
  const support = video ? modelSupport(video.provider.key, video.key) : null;
  const minScene = support?.minDurationSec ?? 3;
  const maxScene = Math.min(support?.maxDurationSec ?? 10, video?.maxDurationSec ?? 10, 10);
  const canReference = (support?.referenceImages ?? 0) > 0;

  // Cast characters' photos come first (they are the stars), then the project's own photos.
  const cast = await projectCast(userId, project.characterIds);
  const projectPhotos = await db.uploadedAsset.findMany({
    where: { ownerId: userId, projectId, deletedAt: null, generated: false, kind: { in: [...PHOTO_KINDS] } },
    orderBy: { createdAt: "asc" },
    take: MAX_PHOTOS,
  });
  const characterOf = new Map<string, { name: string; description: string | null }>();
  const ordered: typeof projectPhotos = [];
  for (const c of cast) {
    for (const p of c.photos) {
      if (!characterOf.has(p.id)) {
        characterOf.set(p.id, { name: c.name, description: c.description });
        ordered.push(p);
      }
    }
  }
  for (const p of projectPhotos) if (!ordered.some((o) => o.id === p.id)) ordered.push(p);
  const photos = ordered.slice(0, MAX_PHOTOS);

  // No writing AI connected: the free built-in planner (nothing is sent anywhere, no credits).
  if (!writer) {
    const plan = basicPlan({
      idea,
      studio: project.studio,
      visualStyle: project.visualStyle,
      presetKey: project.presetKey,
      targetDurationSec: project.targetDurationSec,
      photos: photos.map((p) => ({ kind: p.kind, subjectName: p.subjectName, characterName: characterOf.get(p.id)?.name ?? null })),
      canReference,
      minScene,
      maxScene,
      maxScenes: MAX_SCENES,
    });
    return saveScenePlan(userId, projectId, plan, photos, { canReference, minScene, maxScene, plannedBy: "cineforge/built-in-planner", provider: "built-in" }, meta);
  }
  const adapter = getLlmAdapter(writer.provider.key)!;

  const images: LlmImage[] = await Promise.all(
    photos.map(async (p, i) => {
      const { stream } = await storage().read(p.storageKey);
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      const ch = characterOf.get(p.id);
      const who = ch
        ? `, character "${ch.name}"${p.kind === "PERSON" ? " (customer-authorised person)" : ""}`
        : p.kind === "PERSON"
          ? `, shows the customer-authorised person${p.subjectName ? ` "${p.subjectName}"` : ""}`
          : "";
      return { bytes, mimeType: p.mimeType, label: `Photo ${i + 1} (${p.kind.toLowerCase()}${who})` };
    }),
  );
  const preset = getPreset(project.presetKey);
  const castText = cast.length
    ? [
        "Cast (keep each character's look identical in every scene they appear in, and list their photos in `photos`):",
        ...cast.map((c) => {
          const nums = c.photos.map((p) => photos.findIndex((x) => x.id === p.id) + 1).filter((n) => n > 0);
          return `- ${c.name}${c.description ? `: ${c.description}` : ""}${nums.length ? ` (photos ${nums.join(", ")})` : " (no photo)"}`;
        }),
      ].join("\n")
    : "";

  const sceneCount = Math.max(1, Math.min(MAX_SCENES, Math.round(project.targetDurationSec / Math.max(minScene, Math.min(maxScene, 6)))));
  const text = [
    `Customer's idea: ${idea}`,
    `Type: ${project.studio === "ANIMATION" ? "cartoon / animation" : project.studio === "ADVERTISING" ? "advertisement" : "live-action movie"}`,
    `Visual style: ${project.visualStyle.replaceAll("_", " ").toLowerCase()}${project.genre ? ` · Genre: ${project.genre}` : ""}`,
    `Screen shape: ${project.aspectRatio} · Total length: about ${project.targetDurationSec} seconds`,
    `Plan about ${sceneCount} scenes, each ${minScene}–${maxScene} seconds long.`,
    photos.length ? `The customer uploaded ${photos.length} photo(s), shown above.` : "The customer uploaded no photos.",
    canReference ? "" : "The connected video model cannot use photos as character references, so use FIRST_FRAME for scenes that need a photo and NONE otherwise.",
    castText,
    preset ? presetGuidance(preset) : "",
  ]
    .filter(Boolean)
    .join("\n");

  // Customers pay the planning price up front (shown and approved on the page); refunded if planning fails.
  const charge = (await hasPermission(userId, "admin.access")) ? 0 : (writer.creditCost ?? 0);
  if (charge > 0) {
    try {
      await db.$transaction((tx) => applyCredit(tx, { userId, delta: -charge, reason: "GENERATION", note: `AI movie plan: ${project.title}`.slice(0, 300) }));
    } catch (e) {
      if (e instanceof InsufficientCredits) return { ok: false, error: `${e.message} Buy more credits on the Credits page.` };
      throw e;
    }
  }

  let plan: z.infer<typeof planSchema>;
  let servedBy: string;
  try {
    const apiKey = decrypt(writer.provider.apiKeyEnc!, env().ENCRYPTION_KEY);
    ({ data: plan, servedBy } = await adapter.structured({ apiKey, model: writer.key, system: systemPrompt(), text, images, schema: planSchema }));
  } catch (e) {
    if (charge > 0) await db.$transaction((tx) => applyCredit(tx, { userId, delta: charge, reason: "REFUND", note: "AI movie plan failed — credits returned" }));
    await writeAudit({ ...meta, actorId: userId, action: "director.failed", targetType: "Project", targetId: projectId, metadata: { error: String(e).slice(0, 300) } });
    return { ok: false, error: e instanceof Error ? e.message : "The AI couldn't plan this movie. Please try again." };
  }

  return saveScenePlan(userId, projectId, plan, photos, { canReference, minScene, maxScene, plannedBy: `${writer.provider.key}/${servedBy}`, provider: writer.provider.key, model: servedBy }, meta);
}

/** Replaces the project's scenes with a plan (from the writing AI or the built-in planner). */
async function saveScenePlan(
  userId: string,
  projectId: string,
  plan: z.infer<typeof planSchema>,
  photos: { id: string }[],
  o: { canReference: boolean; minScene: number; maxScene: number; plannedBy: string; provider: string; model?: string },
  meta: RequestMeta,
): Promise<PlanResult> {
  const scenes = plan.scenes.slice(0, MAX_SCENES).map((s, i) => {
    const ids = [...new Set(s.photos)].filter((n) => n >= 1 && n <= photos.length).map((n) => photos[n - 1].id);
    let mode = ids.length === 0 ? "NONE" : s.mode === "NONE" ? "REFERENCE" : s.mode;
    if (mode === "REFERENCE" && !o.canReference) mode = "FIRST_FRAME";
    return {
      projectId,
      position: i + 1,
      title: s.title.slice(0, 120) || `Scene ${i + 1}`,
      prompt: s.prompt.slice(0, 2000),
      narration: s.narration?.slice(0, 1000) || null,
      referenceAssetIds: mode === "NONE" ? [] : mode === "FIRST_FRAME" ? ids.slice(0, 1) : ids,
      imageMode: mode,
      durationSec: Math.max(o.minScene, Math.min(o.maxScene, s.durationSec || o.minScene)),
      plannedBy: o.plannedBy.slice(0, 80),
    };
  });

  await db.$transaction([
    db.scene.deleteMany({ where: { projectId } }),
    db.scene.createMany({ data: scenes }),
    db.project.update({ where: { id: projectId }, data: { photoAnalysis: plan.photoAnalysis.slice(0, 4000) } }),
  ]);
  await writeAudit({
    ...meta, actorId: userId, action: "director.planned", targetType: "Project", targetId: projectId,
    metadata: { provider: o.provider, model: o.model ?? null, scenes: scenes.length, photos: photos.length },
  });
  return { ok: true, scenes: scenes.length };
}

// ───────────────────────────── Scenes: read / edit ─────────────────────────────

export async function listScenes(userId: string, projectId: string) {
  return db.scene.findMany({
    where: { projectId, project: { ownerId: userId, deletedAt: null } },
    orderBy: { position: "asc" },
    include: {
      jobs: {
        orderBy: { createdAt: "desc" },
        take: 5,
        include: { resultAsset: { select: { id: true, mimeType: true, deletedAt: true } } },
      },
    },
  });
}

const sceneEditSchema = z.object({
  title: z.string().trim().min(1, "Give the scene a title").max(120),
  prompt: z.string().trim().min(10, "Describe the scene (at least 10 characters)").max(2000),
  narration: z.string().trim().max(1000).optional().transform((v) => v || null),
  durationSec: z.coerce.number().int().min(1).max(30),
  imageMode: z.enum(["REFERENCE", "FIRST_FRAME", "NONE"]),
  referenceAssetIds: z.array(z.string()).max(10),
});

export async function saveScene(userId: string, projectId: string, sceneId: string | null, input: unknown, meta: RequestMeta) {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null }, select: { id: true } });
  if (!project) return { ok: false as const, errors: { form: "Project not found" } };
  const parsed = sceneEditSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? "form")] ??= i.message;
    return { ok: false as const, errors };
  }
  const d = parsed.data;
  // Only the customer's own, non-generated photos may be used as references.
  const owned = await db.uploadedAsset.findMany({
    where: { id: { in: d.referenceAssetIds }, ownerId: userId, deletedAt: null, generated: false, kind: { in: [...PHOTO_KINDS] } },
    select: { id: true },
  });
  const ids = d.referenceAssetIds.filter((id) => owned.some((o) => o.id === id));
  const imageMode = ids.length === 0 ? "NONE" : d.imageMode === "NONE" ? "REFERENCE" : d.imageMode;
  const data = { title: d.title, prompt: d.prompt, narration: d.narration, durationSec: d.durationSec, imageMode, referenceAssetIds: imageMode === "FIRST_FRAME" ? ids.slice(0, 1) : ids };

  if (sceneId) {
    const res = await db.scene.updateMany({ where: { id: sceneId, projectId }, data });
    if (res.count !== 1) return { ok: false as const, errors: { form: "Scene not found" } };
  } else {
    const last = await db.scene.aggregate({ where: { projectId }, _max: { position: true } });
    await db.scene.create({ data: { ...data, projectId, position: (last._max.position ?? 0) + 1, plannedBy: "customer" } });
  }
  await writeAudit({ ...meta, actorId: userId, action: sceneId ? "scene.updated" : "scene.created", targetType: "Project", targetId: projectId });
  return { ok: true as const };
}

export async function deleteScene(userId: string, projectId: string, sceneId: string, meta: RequestMeta) {
  const scene = await db.scene.findFirst({ where: { id: sceneId, projectId, project: { ownerId: userId } } });
  if (!scene) return { ok: false as const, error: "Scene not found" };
  await db.$transaction([
    db.scene.delete({ where: { id: sceneId } }),
    db.scene.updateMany({ where: { projectId, position: { gt: scene.position } }, data: { position: { decrement: 1 } } }),
  ]);
  await writeAudit({ ...meta, actorId: userId, action: "scene.deleted", targetType: "Project", targetId: projectId });
  return { ok: true as const };
}

export async function moveScene(userId: string, projectId: string, sceneId: string, dir: -1 | 1) {
  const scenes = await db.scene.findMany({ where: { projectId, project: { ownerId: userId } }, orderBy: { position: "asc" }, select: { id: true, position: true } });
  const i = scenes.findIndex((s) => s.id === sceneId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= scenes.length) return { ok: false as const };
  await db.$transaction([
    db.scene.update({ where: { id: scenes[i].id }, data: { position: scenes[j].position } }),
    db.scene.update({ where: { id: scenes[j].id }, data: { position: scenes[i].position } }),
  ]);
  return { ok: true as const };
}

// ───────────────────────────── Scenes: generate ─────────────────────────────

/** Total credits to generate the given scenes with a model (shown before the customer approves). */
export function quoteScenes(model: Parameters<typeof clampDuration>[0] & { creditCost: number | null; costUnit: string | null }, scenes: { durationSec: number }[]) {
  let total = 0;
  for (const s of scenes) {
    const c = quoteCredits(model, clampDuration(model, s.durationSec));
    if (c === null) return null;
    total += c;
  }
  return total;
}

/**
 * Queues clips for the chosen scenes (one scene, or every scene that has no finished/running clip).
 * The customer must already have seen and approved the credit estimate.
 */
export async function generateScenes(userId: string, projectId: string, modelId: string, only: string | "missing", meta: RequestMeta) {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null } });
  if (!project) return { ok: false as const, error: "Project not found" };
  const scenes = await listScenes(userId, projectId);
  const targets =
    only === "missing"
      ? scenes.filter((s) => !s.jobs.some((j) => j.status === "SUCCEEDED" || j.status === "QUEUED" || j.status === "RUNNING"))
      : scenes.filter((s) => s.id === only);
  if (targets.length === 0) return { ok: false as const, error: only === "missing" ? "Every scene already has a video." : "Scene not found" };

  const avail = await generationAvailability(userId, 10);
  if (!avail.ok) return { ok: false as const, error: avail.reason };
  if (avail.remainingToday !== null && avail.remainingToday < targets.length) {
    return { ok: false as const, error: `That needs ${targets.length} clips, but you have ${avail.remainingToday} left today.` };
  }
  const model = (await usableVideoModels()).find((m) => m.id === modelId);
  if (!model) return { ok: false as const, error: "That AI model isn't available." };
  const support = modelSupport(model.provider.key, model.key);
  if (support && !support.aspectRatios.includes(project.aspectRatio)) {
    return { ok: false as const, error: `${model.name} doesn't support the ${project.aspectRatio} screen shape. Change it under “Edit project details”.` };
  }

  // Customers need enough credits for every requested scene before any is started (no half-made movies).
  if (!(await hasPermission(userId, "admin.access"))) {
    const total = quoteScenes(model, targets);
    if (total === null) return { ok: false as const, error: "This AI model has no price yet. Please try again later." };
    const balance = await getBalance(userId);
    if (balance < total) return { ok: false as const, error: `This needs ${total} credits, but you have ${balance}. Buy more credits on the Credits page.` };
  }

  let queued = 0;
  for (const s of targets) {
    let mode: "REFERENCE" | "FIRST_FRAME" = s.imageMode === "FIRST_FRAME" ? "FIRST_FRAME" : "REFERENCE";
    let ids = s.imageMode === "NONE" ? [] : s.referenceAssetIds;
    if (mode === "REFERENCE" && ids.length && (support?.referenceImages ?? 0) === 0) {
      mode = "FIRST_FRAME";
      ids = ids.slice(0, 1);
    }
    const r = await queueJob({
      userId, projectId, model, sceneId: s.id, prompt: s.prompt, aspectRatio: project.aspectRatio, durationSec: s.durationSec,
      inputAssetIds: ids.slice(0, Math.max(1, support?.referenceImages ?? 1)), imageMode: mode, meta,
    });
    if (!r.ok) {
      if (queued === 0) return { ok: false as const, error: r.error };
      break; // e.g. credits spent elsewhere meanwhile; the scenes already queued keep going
    }
    queued++;
  }
  return { ok: true as const, queued };
}
