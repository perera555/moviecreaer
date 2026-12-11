"use server";

import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { getSession, requestMeta } from "@/src/server/auth/current";
import { beginTotpSetup, changePassword, confirmTotpSetup, disableTotp, revokeAllSessions } from "@/src/server/auth/service";
import { writeAudit } from "@/src/server/audit";
import { redirect } from "next/navigation";

export type SecurityState = {
  ok?: boolean;
  message?: string;
  setup?: { secret: string; qrDataUrl: string };
  recoveryCodes?: string[];
};

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

// Every action re-reads the session itself and never trusts client-supplied user ids.
async function sessionOrLogin() {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

export async function startTotpAction(): Promise<SecurityState> {
  const { user } = await sessionOrLogin();
  const { secret, uri } = await beginTotpSetup(user.id);
  const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 200 });
  return { setup: { secret, qrDataUrl } };
}

export async function confirmTotpAction(prev: SecurityState, fd: FormData): Promise<SecurityState> {
  const { user } = await sessionOrLogin();
  const res = await confirmTotpSetup(user.id, str(fd, "code"), await requestMeta());
  if (!res.ok) return { ...prev, message: res.error };
  revalidatePath("/dashboard", "layout");
  return { ok: true, recoveryCodes: res.recoveryCodes };
}

export async function disableTotpAction(_prev: SecurityState, fd: FormData): Promise<SecurityState> {
  const { user } = await sessionOrLogin();
  const res = await disableTotp(user.id, str(fd, "password"), await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath("/dashboard", "layout");
  return { ok: true, message: "Two-factor authentication is turned off." };
}

export async function changePasswordAction(_prev: SecurityState, fd: FormData): Promise<SecurityState> {
  const { user, sessionId } = await sessionOrLogin();
  if (str(fd, "password") !== str(fd, "confirm")) return { message: "New passwords do not match" };
  const res = await changePassword(user.id, str(fd, "current"), str(fd, "password"), sessionId, await requestMeta());
  if (!res.ok) return { message: res.error };
  return { ok: true, message: "Password changed. Your other sessions were signed out." };
}

export async function signOutOtherSessionsAction(): Promise<SecurityState> {
  const { user, sessionId } = await sessionOrLogin();
  await revokeAllSessions(user.id, sessionId);
  await writeAudit({ ...(await requestMeta()), actorId: user.id, action: "auth.sessions.revoked_others" });
  return { ok: true, message: "All other sessions were signed out." };
}
