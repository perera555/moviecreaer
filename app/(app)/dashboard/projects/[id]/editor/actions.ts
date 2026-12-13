"use server";

import { revalidatePath } from "next/cache";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { saveTimeline } from "@/src/server/editor/timeline";
import { actionLimit, TOO_MANY } from "@/src/server/rate-limit";
import { requestExport } from "@/src/server/render/service";

/** Saves the timeline editor (scene order + clip edits + music). The server validates everything again. */
export async function saveTimelineAction(projectId: string, order: unknown, timeline: unknown): Promise<{ ok: boolean; message: string }> {
  const s = await getSession();
  if (!s) return { ok: false, message: "Please sign in again." };
  if (typeof projectId !== "string") return { ok: false, message: "Project not found." };
  if (!(await actionLimit(s.user.id, "timeline"))) return { ok: false, message: TOO_MANY };
  const res = await saveTimeline(s.user.id, projectId, { order, timeline }, await requestMeta());
  if (!res.ok) return { ok: false, message: res.error };
  revalidatePath(`/dashboard/projects/${projectId}`);
  revalidatePath(`/dashboard/projects/${projectId}/editor`);
  return { ok: true, message: "Timeline saved." };
}

export type ExportState = { ok?: boolean; message?: string };

/** Queues an export of the saved timeline into one MP4 (rendered by the worker). */
export async function exportMovieAction(_s: ExportState, fd: FormData): Promise<ExportState> {
  const s = await getSession();
  if (!s) return { message: "Please sign in again." };
  const projectId = String(fd.get("projectId") ?? "");
  const res = await requestExport(s.user.id, projectId, await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/dashboard/projects/${projectId}/editor`);
  return { ok: true, message: "Export started. It usually takes a minute or two; this page updates by itself." };
}
