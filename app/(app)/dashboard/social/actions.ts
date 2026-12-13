"use server";

import { revalidatePath } from "next/cache";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { createShareLink, revokeShareLink } from "@/src/server/social/share";
import { env } from "@/src/server/env";

export type ShareState = { ok?: boolean; message?: string; url?: string };

export async function createShareAction(_s: ShareState, fd: FormData): Promise<ShareState> {
  const s = await getSession();
  if (!s) return { message: "Please sign in again." };
  const projectId = String(fd.get("projectId") ?? "");
  const res = await createShareLink(s.user.id, projectId, { rightsConfirmed: fd.get("rights") === "on", days: Number(fd.get("days")) }, await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath("/dashboard/social");
  // Shown once: only the hash is stored, so the link can't be displayed again later.
  return { ok: true, message: "Link created. Copy it now — for your security it is shown only once.", url: `${env().APP_URL}/watch/${res.token}` };
}

export async function revokeShareAction(fd: FormData): Promise<void> {
  const s = await getSession();
  if (!s) return;
  await revokeShareLink(s.user.id, String(fd.get("linkId") ?? ""), await requestMeta());
  revalidatePath("/dashboard/social");
}
