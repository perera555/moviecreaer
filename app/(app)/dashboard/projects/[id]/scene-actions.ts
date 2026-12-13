"use server";

import { revalidatePath } from "next/cache";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { deleteScene, generateScenes, moveScene, planScenes, saveScene } from "@/src/server/ai/director";
import { makeVoiceover } from "@/src/server/ai/voiceover";
import { actionLimit, TOO_MANY } from "@/src/server/rate-limit";
import { requestPhotoPreview } from "@/src/server/preview/photo-preview";

export type SceneState = { ok?: boolean; message?: string; errors?: Record<string, string> };

async function uid() {
  const s = await getSession();
  if (!s) throw new Error("Not signed in");
  return s.user.id;
}

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

const refresh = (projectId: string) => revalidatePath(`/dashboard/projects/${projectId}`);

/** "Plan my movie with AI": the Creative Director looks at the photos and writes the scenes. */
export async function planScenesAction(_s: SceneState, fd: FormData): Promise<SceneState> {
  const userId = await uid();
  const projectId = str(fd, "projectId");
  if (fd.get("confirmCost") !== "on") return { message: "Please tick the box to confirm the cost." };
  if (!(await actionLimit(userId, "plan"))) return { message: TOO_MANY };
  const res = await planScenes(userId, projectId, await requestMeta());
  refresh(projectId);
  return res.ok ? { ok: true, message: `Your movie is planned in ${res.scenes} scenes. Check them below, change anything you like, then make the videos.` } : { message: res.error };
}

/** Generates all scenes that have no video yet, or re-makes one scene. Needs the cost confirmation. */
export async function generateScenesAction(_s: SceneState, fd: FormData): Promise<SceneState> {
  const userId = await uid();
  const projectId = str(fd, "projectId");
  if (fd.get("confirmCost") !== "on") return { message: "Please tick the box to confirm the cost." };
  if (!(await actionLimit(userId, "generate"))) return { message: TOO_MANY };
  const only = str(fd, "sceneId") || "missing";
  const res = await generateScenes(userId, projectId, str(fd, "modelId"), only, await requestMeta());
  refresh(projectId);
  if (!res.ok) return { message: res.error };
  return { ok: true, message: res.queued === 1 ? "Making this scene now. It usually takes a few minutes." : `Making ${res.queued} scenes now. They usually take a few minutes each.` };
}

/** Free photo preview (admin accounts): makes each scene from its photo, narration voice and caption. */
export async function photoPreviewAction(_s: SceneState, fd: FormData): Promise<SceneState> {
  const userId = await uid();
  const projectId = str(fd, "projectId");
  const all = fd.get("all") === "1";
  const res = await requestPhotoPreview(userId, projectId, { all, sceneId: str(fd, "sceneId") || undefined }, await requestMeta());
  refresh(projectId);
  if (!res.ok) return { message: res.error };
  return { ok: true, message: `Making ${res.scenes} preview clip${res.scenes === 1 ? "" : "s"} now. Each takes about half a minute.` };
}

export async function saveSceneAction(_s: SceneState, fd: FormData): Promise<SceneState> {
  const userId = await uid();
  const projectId = str(fd, "projectId");
  const res = await saveScene(
    userId,
    projectId,
    str(fd, "sceneId") || null,
    {
      title: str(fd, "title"),
      prompt: str(fd, "prompt"),
      narration: str(fd, "narration"),
      durationSec: str(fd, "durationSec"),
      imageMode: str(fd, "imageMode") || "REFERENCE",
      referenceAssetIds: fd.getAll("ref").filter((v): v is string => typeof v === "string"),
    },
    await requestMeta(),
  );
  refresh(projectId);
  if (!res.ok) return { errors: res.errors, message: res.errors.form ?? "Please fix the highlighted fields." };
  return { ok: true, message: "Scene saved. Make it again to see the change." };
}

/** Makes the voice-over for scenes with narration (all missing, or one scene). Needs the cost confirmation. */
export async function makeVoiceoverAction(_s: SceneState, fd: FormData): Promise<SceneState> {
  const userId = await uid();
  const projectId = str(fd, "projectId");
  if (fd.get("confirmCost") !== "on") return { message: "Please tick the box to confirm the cost." };
  if (!(await actionLimit(userId, "voice"))) return { message: TOO_MANY };
  const res = await makeVoiceover(
    userId,
    projectId,
    { modelId: str(fd, "modelId"), voiceId: str(fd, "voiceId"), language: str(fd, "language") || null, only: str(fd, "sceneId") || "missing" },
    await requestMeta(),
  );
  refresh(projectId);
  if (!res.ok) return { message: res.error };
  return {
    ok: true,
    message: `Voice-over made for ${res.made} scene${res.made === 1 ? "" : "s"}.${res.failed ? ` ${res.failed} failed and their credits were returned.` : ""} Press play on your movie to hear it.`,
  };
}

export async function deleteSceneAction(fd: FormData): Promise<void> {
  const projectId = str(fd, "projectId");
  await deleteScene(await uid(), projectId, str(fd, "sceneId"), await requestMeta());
  refresh(projectId);
}

export async function moveSceneAction(fd: FormData): Promise<void> {
  const projectId = str(fd, "projectId");
  await moveScene(await uid(), projectId, str(fd, "sceneId"), str(fd, "dir") === "up" ? -1 : 1);
  refresh(projectId);
}
