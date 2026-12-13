"use server";

import { revalidatePath } from "next/cache";
import { requestMeta } from "@/src/server/auth/current";
import { adminActor } from "@/src/server/admin/guard";
import { changeStatus, ensureLegalDrafts, saveDraft } from "@/src/server/legal/service";
import type { AdminFormState } from "../admin-actions";

const DENIED: AdminFormState = { message: "Your admin session has expired or you don't have permission. Reload the page." };
const STATUSES = ["DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"] as const;

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

export async function createLegalDraftsAction(): Promise<AdminFormState> {
  const a = await adminActor("legal.manage");
  if (!a) return DENIED;
  const n = await ensureLegalDrafts(a.id, await requestMeta());
  revalidatePath("/admin/legal");
  return { ok: true, message: n ? `${n} draft document(s) created. They are drafts only and not shown to customers.` : "All documents already exist." };
}

export async function saveLegalDraftAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await adminActor("legal.manage");
  if (!a) return DENIED;
  const slug = str(fd, "slug");
  const res = await saveDraft(a.id, slug, { body: str(fd, "body"), changeSummary: str(fd, "changeSummary") }, await requestMeta());
  revalidatePath(`/admin/legal/${slug}`);
  return res.ok ? { ok: true, message: `Saved as draft version ${res.version}.` } : { message: res.error };
}

export async function legalStatusAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await adminActor("legal.manage");
  if (!a) return DENIED;
  const to = str(fd, "to") as (typeof STATUSES)[number];
  if (!STATUSES.includes(to)) return { message: "Unknown status" };
  const eff = str(fd, "effectiveDate");
  const res = await changeStatus(
    a.id,
    str(fd, "versionId"),
    to,
    { lawyerReviewed: fd.get("lawyerReviewed") === "on", effectiveDate: eff ? new Date(`${eff}T00:00:00Z`) : null },
    await requestMeta(),
  );
  revalidatePath(`/admin/legal/${str(fd, "slug")}`);
  revalidatePath("/admin/legal");
  revalidatePath("/legal", "layout");
  return res.ok ? { ok: true, message: `Moved to ${to.toLowerCase().replace("_", " ")}.` } : { message: res.error };
}
