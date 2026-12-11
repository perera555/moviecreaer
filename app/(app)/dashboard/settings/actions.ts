"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { updateProfile } from "@/src/server/account/service";

export type ProfileState = { ok?: boolean; message?: string; errors?: Record<string, string> };

export async function updateProfileAction(_prev: ProfileState, fd: FormData): Promise<ProfileState> {
  const s = await getSession();
  if (!s) redirect("/login");
  const get = (k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : undefined);
  const res = await updateProfile(
    s.user.id,
    { name: get("name"), companyName: get("companyName"), country: get("country"), timezone: get("timezone"), locale: get("locale") },
    await requestMeta(),
  );
  if (!res.ok) return { errors: res.errors, message: "Please fix the highlighted fields." };
  revalidatePath("/dashboard", "layout");
  return { ok: true, message: "Profile saved." };
}
