import "server-only";
import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import { getSettings } from "../settings/service";
import { LEGAL_DRAFTS } from "./drafts";

/**
 * Legal Centre (Phase 12). Documents are versioned. A version moves DRAFT → IN_REVIEW → APPROVED →
 * PUBLISHED. Publishing is refused until the legal company name is confirmed in Settings and the
 * admin ticks an explicit confirmation that a qualified lawyer reviewed the text. Published versions
 * are never edited: changes create a new draft version. Customers only ever see PUBLISHED versions.
 */

const NEXT: Record<string, string[]> = {
  DRAFT: ["IN_REVIEW"],
  IN_REVIEW: ["DRAFT", "APPROVED"],
  APPROVED: ["DRAFT", "PUBLISHED"],
  PUBLISHED: ["ARCHIVED"],
  ARCHIVED: [],
};

/** Creates any missing documents from the starting drafts (idempotent; never overwrites). */
export async function ensureLegalDrafts(actorId: string, meta: RequestMeta) {
  let created = 0;
  for (const d of LEGAL_DRAFTS) {
    if (await db.legalDocument.findUnique({ where: { slug: d.slug } })) continue;
    await db.legalDocument.create({
      data: { slug: d.slug, title: d.title, category: d.category, versions: { create: { version: "0.1.0", status: "DRAFT", body: d.body, createdBy: actorId, changeSummary: "Starting draft" } } },
    });
    created++;
  }
  if (created) await writeAudit({ ...meta, actorId, action: "legal.drafts_created", targetType: "LegalDocument", metadata: { created } });
  return created;
}

export function listDocuments() {
  return db.legalDocument.findMany({
    orderBy: { title: "asc" },
    include: { versions: { orderBy: { createdAt: "desc" }, select: { id: true, version: true, status: true, createdAt: true, effectiveDate: true } } },
  });
}

export function getDocument(slug: string) {
  return db.legalDocument.findUnique({ where: { slug }, include: { versions: { orderBy: { createdAt: "desc" } } } });
}

function bump(v: string) {
  const [major = 0, minor = 0] = v.split(".").map((n) => Number(n) || 0);
  return `${major}.${minor + 1}.0`;
}

const bodySchema = z.object({
  body: z.string().trim().min(20, "The document is too short").max(100_000),
  changeSummary: z.string().trim().max(500).optional().transform((v) => v || null),
});

/** Edits a DRAFT version, or creates a new draft version from the latest one if it is not a draft. */
export async function saveDraft(actorId: string, slug: string, input: unknown, meta: RequestMeta) {
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid" };
  const doc = await getDocument(slug);
  if (!doc) return { ok: false as const, error: "Document not found" };
  const latest = doc.versions[0];
  if (latest?.status === "DRAFT") {
    await db.legalDocumentVersion.update({ where: { id: latest.id }, data: { body: parsed.data.body, changeSummary: parsed.data.changeSummary ?? latest.changeSummary } });
    await writeAudit({ ...meta, actorId, action: "legal.draft_saved", targetType: "LegalDocumentVersion", targetId: latest.id, metadata: { slug, version: latest.version } });
    return { ok: true as const, version: latest.version };
  }
  const version = latest ? bump(latest.version) : "0.1.0";
  const v = await db.legalDocumentVersion.create({
    data: { documentId: doc.id, version, status: "DRAFT", body: parsed.data.body, changeSummary: parsed.data.changeSummary, createdBy: actorId },
  });
  await writeAudit({ ...meta, actorId, action: "legal.version_created", targetType: "LegalDocumentVersion", targetId: v.id, metadata: { slug, version } });
  return { ok: true as const, version };
}

export async function changeStatus(
  actorId: string,
  versionId: string,
  to: "DRAFT" | "IN_REVIEW" | "APPROVED" | "PUBLISHED" | "ARCHIVED",
  opts: { lawyerReviewed?: boolean; effectiveDate?: Date | null },
  meta: RequestMeta,
) {
  const v = await db.legalDocumentVersion.findUnique({ where: { id: versionId }, include: { document: true } });
  if (!v) return { ok: false as const, error: "Version not found" };
  if (!NEXT[v.status]?.includes(to)) return { ok: false as const, error: `A ${v.status.toLowerCase()} version can't be moved to ${to.toLowerCase()}.` };

  if (to === "PUBLISHED") {
    const s = await getSettings();
    if (!s.legalCompanyConfirmed || /to be confirmed/i.test(s.legalCompanyName)) {
      return { ok: false as const, error: "Publishing is locked until the legal company name is confirmed in Settings." };
    }
    if (!opts.lawyerReviewed) return { ok: false as const, error: "Confirm that a qualified lawyer has reviewed this version before publishing." };
    if (/\[[^\]]*to be (confirmed|drafted)[^\]]*\]/i.test(v.body)) {
      return { ok: false as const, error: "This version still has [to be confirmed] placeholders. Fill them in first." };
    }
    if (/DRAFT — not in force/.test(v.body)) return { ok: false as const, error: "Remove the “DRAFT — not in force” notice before publishing." };
    const effectiveDate = opts.effectiveDate ?? new Date();
    await db.$transaction([
      // Only one published version per document: the previous one is archived.
      db.legalDocumentVersion.updateMany({ where: { documentId: v.documentId, status: "PUBLISHED" }, data: { status: "ARCHIVED" } }),
      db.legalDocumentVersion.update({ where: { id: v.id }, data: { status: "PUBLISHED", effectiveDate, approvedBy: actorId } }),
    ]);
  } else {
    await db.legalDocumentVersion.update({ where: { id: v.id }, data: { status: to, ...(to === "APPROVED" ? { approvedBy: actorId } : {}) } });
  }
  await writeAudit({ ...meta, actorId, action: `legal.${to.toLowerCase()}`, targetType: "LegalDocumentVersion", targetId: v.id, metadata: { slug: v.document.slug, version: v.version, from: v.status } });
  return { ok: true as const };
}

/** What customers may see: only the current PUBLISHED version. */
export async function publishedDocument(slug: string) {
  const doc = await db.legalDocument.findUnique({
    where: { slug },
    include: { versions: { where: { status: "PUBLISHED" }, orderBy: { effectiveDate: "desc" }, take: 1 } },
  });
  if (!doc) return null;
  return { slug: doc.slug, title: doc.title, version: doc.versions[0] ?? null };
}

export async function publishedIndex() {
  const docs = await db.legalDocument.findMany({
    orderBy: { title: "asc" },
    include: { versions: { where: { status: "PUBLISHED" }, take: 1, select: { version: true, effectiveDate: true } } },
  });
  return docs.map((d) => ({ slug: d.slug, title: d.title, published: d.versions[0] ?? null }));
}
