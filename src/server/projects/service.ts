import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import type { Prisma } from "../../generated/prisma/client";
import { ASPECT_RATIOS, GENRES, STUDIOS, VISUAL_STYLES, isStyleAllowed } from "./styles";
import { getPreset } from "../studios/presets";
import { validCast } from "../studios/characters";

/**
 * Project service. Every function takes the acting owner's id and scopes all queries by it,
 * so one customer can never read or modify another customer's project (data isolation).
 * Missing and not-owned are indistinguishable to the caller (both return null / false).
 */

const MIXED_MSG = "Mixed live-action and animation needs your explicit confirmation";

const baseFields = {
  title: z.string().trim().min(1, "Give your project a title").max(120),
  description: z.string().trim().max(2000).optional().transform((v) => v || null),
  genre: z.string().trim().max(40).optional().transform((v) => v || null),
  aspectRatio: z.enum(ASPECT_RATIOS),
  targetDurationSec: z.coerce.number().int().min(5, "At least 5 seconds").max(3 * 60 * 60, "At most 3 hours"),
};

export const createProjectSchema = z
  .object({
    ...baseFields,
    studio: z.enum(STUDIOS),
    visualStyle: z.enum(VISUAL_STYLES),
    mixedStyleRequested: z.boolean().default(false),
    presetKey: z.string().max(40).optional().transform((v) => v || null),
    characterIds: z.array(z.string().max(40)).max(20).default([]),
  })
  .superRefine((v, ctx) => {
    const preset = getPreset(v.presetKey);
    if (v.presetKey && (!preset || preset.studio !== v.studio)) {
      ctx.addIssue({ code: "custom", path: ["presetKey"], message: "That template is not available in this studio" });
    }
    if (!isStyleAllowed(v.studio, v.visualStyle)) {
      ctx.addIssue({ code: "custom", path: ["visualStyle"], message: "That style is not available in this studio" });
    }
    if (v.visualStyle === "MIXED" && !v.mixedStyleRequested) {
      ctx.addIssue({ code: "custom", path: ["mixedStyleRequested"], message: MIXED_MSG });
    }
    if (v.genre && !GENRES[v.studio].includes(v.genre)) {
      ctx.addIssue({ code: "custom", path: ["genre"], message: "Choose a genre from the list" });
    }
  });

export const updateProjectSchema = z.object({
  ...baseFields,
  visualStyle: z.enum(VISUAL_STYLES),
  mixedStyleRequested: z.boolean().default(false),
  status: z.enum(["DRAFT", "IN_PRODUCTION", "COMPLETED", "ARCHIVED"]),
});

export type FieldErrors = Record<string, string>;
type Result<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors };

function toErrors(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) errors[String(issue.path[0] ?? "form")] ??= issue.message;
  return errors;
}

const notDeleted = { deletedAt: null } as const;

export type ProjectFilter = { studio?: (typeof STUDIOS)[number]; includeArchived?: boolean };

export function listProjects(ownerId: string, filter: ProjectFilter = {}) {
  return db.project.findMany({
    where: {
      ownerId,
      ...notDeleted,
      ...(filter.studio ? { studio: filter.studio } : {}),
      ...(filter.includeArchived ? {} : { status: { not: "ARCHIVED" } }),
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}

export function getProject(ownerId: string, id: string) {
  return db.project.findFirst({ where: { id, ownerId, ...notDeleted } });
}

export async function createProject(ownerId: string, input: unknown, meta: RequestMeta): Promise<Result<{ id: string }>> {
  const parsed = createProjectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: toErrors(parsed.error) };
  const characterIds = await validCast(ownerId, parsed.data.characterIds);
  const project = await db.project.create({ data: { ...parsed.data, characterIds, ownerId } });
  await writeAudit({ ...meta, actorId: ownerId, action: "project.created", targetType: "Project", targetId: project.id, metadata: { studio: project.studio, visualStyle: project.visualStyle } });
  return { ok: true, value: { id: project.id } };
}

/**
 * Updates editable fields. The studio can never change. The visual style can only change while
 * the project is still a DRAFT (before any generation), and must stay valid for the studio.
 */
export async function updateProject(ownerId: string, id: string, input: unknown, meta: RequestMeta): Promise<Result<{ id: string }>> {
  const existing = await getProject(ownerId, id);
  if (!existing) return { ok: false, errors: { form: "Project not found" } };
  const parsed = updateProjectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: toErrors(parsed.error) };
  const v = parsed.data;

  if (v.visualStyle !== existing.visualStyle && existing.status !== "DRAFT") {
    return { ok: false, errors: { visualStyle: "The visual style is locked once production has started" } };
  }
  if (!isStyleAllowed(existing.studio, v.visualStyle)) return { ok: false, errors: { visualStyle: "That style is not available in this studio" } };
  if (v.visualStyle === "MIXED" && !v.mixedStyleRequested) return { ok: false, errors: { mixedStyleRequested: MIXED_MSG } };
  if (v.genre && !GENRES[existing.studio].includes(v.genre)) return { ok: false, errors: { genre: "Choose a genre from the list" } };

  const data: Prisma.ProjectUpdateInput = { ...v, mixedStyleRequested: v.visualStyle === "MIXED" ? v.mixedStyleRequested : false };
  await db.project.update({ where: { id: existing.id }, data });
  await writeAudit({ ...meta, actorId: ownerId, action: "project.updated", targetType: "Project", targetId: id });
  return { ok: true, value: { id } };
}

/** Copies project settings into a new DRAFT. Generated content will be copied too once it exists. */
export async function duplicateProject(ownerId: string, id: string, meta: RequestMeta): Promise<{ id: string } | null> {
  const src = await getProject(ownerId, id);
  if (!src) return null;
  const copy = await db.project.create({
    data: {
      ownerId,
      title: `${src.title} (copy)`.slice(0, 120),
      description: src.description,
      studio: src.studio,
      visualStyle: src.visualStyle,
      mixedStyleRequested: src.mixedStyleRequested,
      genre: src.genre,
      aspectRatio: src.aspectRatio,
      targetDurationSec: src.targetDurationSec,
      presetKey: src.presetKey,
      characterIds: src.characterIds,
      duplicatedFromId: src.id,
    },
  });
  await writeAudit({ ...meta, actorId: ownerId, action: "project.duplicated", targetType: "Project", targetId: copy.id, metadata: { from: src.id } });
  return { id: copy.id };
}

export async function deleteProject(ownerId: string, id: string, meta: RequestMeta): Promise<boolean> {
  const res = await db.project.updateMany({ where: { id, ownerId, ...notDeleted }, data: { deletedAt: new Date() } });
  if (res.count === 1) await writeAudit({ ...meta, actorId: ownerId, action: "project.deleted", targetType: "Project", targetId: id });
  return res.count === 1;
}

export async function projectCounts(ownerId: string) {
  const rows = await db.project.groupBy({ by: ["studio"], where: { ownerId, ...notDeleted }, _count: { _all: true } });
  const counts = { LIVE_ACTION: 0, ANIMATION: 0, ADVERTISING: 0 } as Record<(typeof STUDIOS)[number], number>;
  for (const r of rows) counts[r.studio] = r._count._all;
  return counts;
}
