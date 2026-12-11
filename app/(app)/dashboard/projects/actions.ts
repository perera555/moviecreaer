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
