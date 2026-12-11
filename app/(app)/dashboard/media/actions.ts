"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { deleteAsset } from "@/src/server/assets/service";

export async function deleteAssetAction(fd: FormData): Promise<void> {
  const s = await getSession();
  if (!s) redirect("/login");
  const id = fd.get("id");
  if (typeof id === "string") await deleteAsset(s.user.id, id, await requestMeta());
  revalidatePath("/dashboard", "layout");
}
