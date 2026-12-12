"use server";

import { revalidatePath } from "next/cache";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { deleteCharacter, saveCharacter } from "@/src/server/studios/characters";

export type CharacterState = { ok?: boolean; message?: string; errors?: Record<string, string> };

async function uid() {
  const s = await getSession();
  if (!s) throw new Error("Not signed in");
  return s.user.id;
}

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

export async function saveCharacterAction(_s: CharacterState, fd: FormData): Promise<CharacterState> {
  const id = str(fd, "id") || null;
  const res = await saveCharacter(
    await uid(),
    id,
    { name: str(fd, "name"), description: str(fd, "description"), assetIds: fd.getAll("photo").filter((v): v is string => typeof v === "string") },
    await requestMeta(),
  );
  revalidatePath("/dashboard/characters");
  if (!res.ok) return { errors: res.errors, message: res.errors.form ?? res.errors.assetIds ?? "Please fix the highlighted fields." };
  return { ok: true, message: id ? "Character saved." : "Character created. You can cast them when you create a project." };
}

export async function deleteCharacterAction(fd: FormData): Promise<void> {
  await deleteCharacter(await uid(), str(fd, "id"), await requestMeta());
  revalidatePath("/dashboard/characters");
}
