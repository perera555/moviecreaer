"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { createProject, deleteProject, duplicateProject, updateProject, type FieldErrors } from "@/src/server/projects/service";
import { cancelJob, requestVideo } from "@/src/server/ai/jobs";
import { actionLimit, TOO_MANY } from "@/src/server/rate-limit";

export type ProjectFormState = { ok?: boolean; message?: string; errors?: FieldErrors };

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

async function ownerId() {
  const s = await getSession();
  if (!s) redirect("/login");
  return s.user.id;
}

function fields(fd: FormData) {
  return {
    title: str(fd, "title"),
    description: str(fd, "description"),
    genre: str(fd, "genre"),
    aspectRatio: str(fd, "aspectRatio"),
    targetDurationSec: str(fd, "targetDurationSec"),
    visualStyle: str(fd, "visualStyle"),
    mixedStyleRequested: fd.get("mixedStyleRequested") === "on",
  };
}

export async function createProjectAction(_prev: ProjectFormState, fd: FormData): Promise<ProjectFormState> {
  const uid = await ownerId();
  const res = await createProject(uid, { ...fields(fd), studio: str(fd, "studio") }, await requestMeta());
  if (!res.ok) return { errors: res.errors, message: "Please fix the highlighted fields." };
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/projects/${res.value.id}`);
}

/** A short title from the first words of the idea, used when the customer leaves the title empty. */
function titleFromIdea(idea: string) {
  const words = idea.replace(/\s+/g, " ").trim().split(" ").slice(0, 8).join(" ");
  const t = words.length > 60 ? `${words.slice(0, 57).trimEnd()}…` : words;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export type CreateFromIdeaResult = { ok: true; id: string } | { ok: false; message: string; errors: FieldErrors };

/**
 * One-screen create: idea (prompt) + studio (+ optional settings). Returns the id instead of
 * redirecting so the page can attach the customer's photos/logo to the new project before navigating.
 */
export async function createProjectFromIdeaAction(fd: FormData): Promise<CreateFromIdeaResult> {
  const uid = await ownerId();
  const idea = str(fd, "description").trim();
  if (idea.length < 10) {
    return { ok: false, message: "Tell us a bit more about what you want to create.", errors: { description: "Describe your idea in at least a few words (10+ characters)." } };
  }
  const title = str(fd, "title").trim() || titleFromIdea(idea);
  const cast = fd.getAll("characterIds").filter((v): v is string => typeof v === "string");
  const res = await createProject(
    uid,
    { ...fields(fd), title, description: idea, studio: str(fd, "studio"), presetKey: str(fd, "presetKey"), characterIds: cast },
    await requestMeta(),
  );
  if (!res.ok) return { ok: false, message: "Please fix the highlighted fields.", errors: res.errors };
  revalidatePath("/dashboard", "layout");
  return { ok: true, id: res.value.id };
}

export async function updateProjectAction(_prev: ProjectFormState, fd: FormData): Promise<ProjectFormState> {
  const uid = await ownerId();
  const id = str(fd, "id");
  const res = await updateProject(uid, id, { ...fields(fd), status: str(fd, "status") }, await requestMeta());
  if (!res.ok) return { errors: res.errors, message: res.errors.form ?? "Please fix the highlighted fields." };
  revalidatePath("/dashboard", "layout");
  return { ok: true, message: "Saved." };
}

export type GenerateState = { ok?: boolean; message?: string };

export async function generateVideoAction(_s: GenerateState, fd: FormData): Promise<GenerateState> {
  const uid = await ownerId();
  const projectId = str(fd, "projectId");
  if (fd.get("confirmCost") !== "on") return { message: "Please confirm the cost first." };
  if (!(await actionLimit(uid, "generate"))) return { message: TOO_MANY };
  const res = await requestVideo(uid, projectId, str(fd, "modelId"), await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/dashboard/projects/${projectId}`);
  return { ok: true, message: "Your video is queued. This page updates by itself while it's being made." };
}

export async function cancelJobAction(fd: FormData): Promise<void> {
  const uid = await ownerId();
  await cancelJob(uid, str(fd, "jobId"), await requestMeta());
  revalidatePath(`/dashboard/projects/${str(fd, "projectId")}`);
}

export async function duplicateProjectAction(fd: FormData): Promise<void> {
  const uid = await ownerId();
  const copy = await duplicateProject(uid, str(fd, "id"), await requestMeta());
  revalidatePath("/dashboard", "layout");
  redirect(copy ? `/dashboard/projects/${copy.id}` : "/dashboard/projects");
}

export async function deleteProjectAction(fd: FormData): Promise<void> {
  const uid = await ownerId();
  await deleteProject(uid, str(fd, "id"), await requestMeta());
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/projects");
}
