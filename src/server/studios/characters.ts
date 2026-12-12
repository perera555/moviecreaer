import "server-only";
import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";

/**
 * Characters (Phase 6). A character is a named person, mascot or product the customer re-uses across
 * movies: a short description plus up to 4 of their own uploaded photos. Casting a character in a project
 * gives the AI Creative Director those photos as references, so the same subject stays recognisable.
 */

export const MAX_CHARACTER_PHOTOS = 4;
export const MAX_CHARACTERS = 50;
export const MAX_CAST = 4;
const PHOTO_KINDS = ["IMAGE", "PRODUCT", "PERSON", "LOGO"] as const;

const characterSchema = z.object({
  name: z.string().trim().min(1, "Give the character a name").max(80),
  description: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => v || null),
  assetIds: z.array(z.string()).max(MAX_CHARACTER_PHOTOS, `Pick up to ${MAX_CHARACTER_PHOTOS} photos`),
});

export type CharacterResult = { ok: true; id: string } | { ok: false; errors: Record<string, string> };

/** The customer's own uploaded (not AI-generated) photos that can be used for characters. */
export function characterPhotoChoices(userId: string) {
  return db.uploadedAsset.findMany({
    where: { ownerId: userId, deletedAt: null, generated: false, kind: { in: [...PHOTO_KINDS] } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, originalName: true, kind: true, subjectName: true, containsRealPerson: true },
  });
}

export function listCharacters(userId: string) {
  return db.character.findMany({ where: { ownerId: userId }, orderBy: { updatedAt: "desc" } });
}

export function getCharacter(userId: string, id: string) {
  return db.character.findFirst({ where: { id, ownerId: userId } });
}

async function ownedPhotoIds(userId: string, ids: string[]) {
  if (!ids.length) return [];
  const owned = await db.uploadedAsset.findMany({
    where: { id: { in: ids }, ownerId: userId, deletedAt: null, generated: false, kind: { in: [...PHOTO_KINDS] } },
    select: { id: true },
  });
  return [...new Set(ids)].filter((id) => owned.some((o) => o.id === id));
}

export async function saveCharacter(userId: string, id: string | null, input: unknown, meta: RequestMeta): Promise<CharacterResult> {
  const parsed = characterSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? "form")] ??= i.message;
    return { ok: false, errors };
  }
  const d = parsed.data;
  const assetIds = await ownedPhotoIds(userId, d.assetIds);
  const data = { name: d.name, description: d.description, assetIds };

  if (id) {
    const res = await db.character.updateMany({ where: { id, ownerId: userId }, data });
    if (res.count === 0) return { ok: false, errors: { form: "Character not found" } };
    await writeAudit({ ...meta, actorId: userId, action: "character.updated", targetType: "Character", targetId: id });
    return { ok: true, id };
  }
  if ((await db.character.count({ where: { ownerId: userId } })) >= MAX_CHARACTERS) {
    return { ok: false, errors: { form: `You can keep up to ${MAX_CHARACTERS} characters. Delete one first.` } };
  }
  const c = await db.character.create({ data: { ...data, ownerId: userId } });
  await writeAudit({ ...meta, actorId: userId, action: "character.created", targetType: "Character", targetId: c.id });
  return { ok: true, id: c.id };
}

export async function deleteCharacter(userId: string, id: string, meta: RequestMeta) {
  const res = await db.character.deleteMany({ where: { id, ownerId: userId } });
  if (res.count === 0) return false;
  // Take the character out of any casts it was in.
  const projects = await db.project.findMany({ where: { ownerId: userId, characterIds: { has: id } }, select: { id: true, characterIds: true } });
  for (const p of projects) {
    await db.project.update({ where: { id: p.id }, data: { characterIds: p.characterIds.filter((c) => c !== id) } });
  }
  await writeAudit({ ...meta, actorId: userId, action: "character.deleted", targetType: "Character", targetId: id });
  return true;
}

/** Keeps only the customer's own characters, at most MAX_CAST. */
export async function validCast(userId: string, ids: string[]) {
  if (!ids.length) return [];
  const own = await db.character.findMany({ where: { id: { in: ids }, ownerId: userId }, select: { id: true } });
  return [...new Set(ids)].filter((id) => own.some((o) => o.id === id)).slice(0, MAX_CAST);
}

export async function setProjectCast(userId: string, projectId: string, ids: string[], meta: RequestMeta) {
  const cast = await validCast(userId, ids);
  const res = await db.project.updateMany({ where: { id: projectId, ownerId: userId, deletedAt: null }, data: { characterIds: cast } });
  if (res.count === 0) return false;
  await writeAudit({ ...meta, actorId: userId, action: "project.cast.updated", targetType: "Project", targetId: projectId, metadata: { characters: cast.length } });
  return true;
}

/** The cast of a project with each character's still-usable photos, in cast order. */
export async function projectCast(userId: string, characterIds: string[]) {
  if (!characterIds.length) return [];
  const chars = await db.character.findMany({ where: { id: { in: characterIds }, ownerId: userId } });
  const photoIds = chars.flatMap((c) => c.assetIds);
  const photos = await db.uploadedAsset.findMany({
    where: { id: { in: photoIds }, ownerId: userId, deletedAt: null, generated: false, kind: { in: [...PHOTO_KINDS] } },
  });
  return characterIds
    .map((id) => chars.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ ...c, photos: c.assetIds.map((a) => photos.find((p) => p.id === a)).filter((p): p is NonNullable<typeof p> => !!p) }));
}
