"use server";

import { redirect } from "next/navigation";
import { clearAuthCookies, getSession, requestMeta } from "@/src/server/auth/current";
import { deleteOwnAccount } from "@/src/server/account/delete";

export type DeleteState = { message?: string };

export async function deleteAccountAction(_s: DeleteState, fd: FormData): Promise<DeleteState> {
  const session = await getSession();
  if (!session) redirect("/login");
  const password = fd.get("password");
  const confirm = fd.get("confirm");
  const res = await deleteOwnAccount(
    session.user.id,
    { password: typeof password === "string" ? password : "", confirm: typeof confirm === "string" ? confirm : "" },
    await requestMeta(),
  );
  if (!res.ok) return { message: res.error };
  await clearAuthCookies();
  redirect("/login?deleted=1");
}
