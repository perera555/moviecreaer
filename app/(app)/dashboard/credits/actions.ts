"use server";

import { redirect } from "next/navigation";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { startPurchase } from "@/src/server/billing/payments";
import { env } from "@/src/server/env";
import { actionLimit, TOO_MANY } from "@/src/server/rate-limit";

export type BuyState = { message?: string };

export async function buyCreditsAction(_s: BuyState, fd: FormData): Promise<BuyState> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!(await actionLimit(s.user.id, "checkout"))) return { message: TOO_MANY };
  // Return URLs always use the configured APP_URL, never the request's Host header.
  const res = await startPurchase(s.user.id, String(fd.get("packId") ?? ""), String(fd.get("currency") ?? ""), env().APP_URL, await requestMeta());
  if (!res.ok) return { message: res.error };
  redirect(res.redirectUrl);
}
