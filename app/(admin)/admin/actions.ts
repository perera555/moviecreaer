"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { hasPermission } from "@/src/server/rbac/permissions";
import { lockAdmin, verifyAdminPin } from "@/src/server/auth/admin-pin";

export type PinState = { message?: string };

export async function unlockAdminAction(_prev: PinState, fd: FormData): Promise<PinState> {
  const s = await getSession();
  if (!s) redirect("/login?next=/admin");
  // Non-staff get the same generic answer and never reach PIN verification.
  if (!(await hasPermission(s.user.id, "admin.access"))) return { message: "Incorrect PIN." };

  const pin = fd.get("pin");
  const res = await verifyAdminPin(s.user.id, s.sessionId, typeof pin === "string" ? pin : "", await requestMeta());
  if (!res.ok) {
    return {
      message:
        res.reason === "rate_limited"
          ? "Too many attempts. Wait 15 minutes and try again."
          : res.reason === "not_configured"
            ? "The admin PIN is not configured on the server."
            : "Incorrect PIN.",
    };
  }
  revalidatePath("/admin", "layout");
  redirect("/admin");
}

export async function lockAdminAction(): Promise<void> {
  const s = await getSession();
  if (s) await lockAdmin(s.sessionId);
  // The admin layout (nav + gate) must re-render too, not only the page.
  revalidatePath("/admin", "layout");
  redirect("/admin");
}
