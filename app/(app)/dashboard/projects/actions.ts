"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { createProject, deleteProject, duplicateProject, updateProject, type FieldErrors } from "@/src/server/projects/service";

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
  const res = await createProject(uid, { ...fields(fd), title, description: idea, studio: str(fd, "studio") }, await requestMeta());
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
