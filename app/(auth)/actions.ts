"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  completeTwoFactor,
  login,
  registerCustomer,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  revokeSession,
} from "@/src/server/auth/service";
import {
  clearAuthCookies,
  PENDING_2FA_COOKIE,
  requestMeta,
  SESSION_COOKIE,
  setPending2faCookie,
  setSessionCookie,
  takeRememberChoice,
} from "@/src/server/auth/current";
import { rateLimit } from "@/src/server/rate-limit";
import { sha256 } from "@/src/server/crypto";

export type FormState = { ok?: boolean; message?: string; errors?: Record<string, string>; values?: Record<string, string> };

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

/** Only allow same-site relative redirects after login (prevents open redirects). */
function safeNext(next: string): string {
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/dashboard";
}

const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";

async function limited(scope: string, id: string, limit: number, windowSeconds: number) {
  const { allowed } = await rateLimit(`${scope}:${sha256(id)}`, limit, windowSeconds);
  return !allowed;
}

export async function registerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const values = { name: str(fd, "name"), email: str(fd, "email") };
  if (await limited("register:ip", meta.ipAddress ?? "unknown", 10, 3600)) return { message: TOO_MANY, values };

  const res = await registerCustomer(
    { name: values.name, email: values.email, password: str(fd, "password"), acceptTerms: fd.get("acceptTerms") === "on" },
    meta,
  );
  if (!res.ok) return { errors: res.errors, values, ...(res.errors.form ? { message: res.errors.form } : {}) };
  return { ok: true, message: "Check your inbox. We sent a link to verify your email address." };
}

export async function loginAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const email = str(fd, "email").trim().toLowerCase();
  const values = { email };
  if (
    (await limited("login:ip", meta.ipAddress ?? "unknown", 30, 900)) ||
    (await limited("login:email", email, 10, 900))
  ) {
    return { message: TOO_MANY, values };
  }

  const res = await login(email, str(fd, "password"), meta);
  const remember = fd.get("remember") === "on";
  switch (res.status) {
    case "invalid":
      return { message: "Incorrect email or password.", values };
    case "locked":
      return { message: "This account is temporarily locked after repeated failed sign-ins. Try again in 15 minutes, or reset your password.", values };
    case "suspended":
      return { message: "This account is suspended. Contact support for help.", values };
    case "unverified":
      return { message: "Please verify your email address first. We can send a new link below.", values, errors: { unverified: "1" } };
    case "2fa_required":
      await setPending2faCookie(res.pendingToken, remember);
      redirect(`/two-factor?next=${encodeURIComponent(safeNext(str(fd, "next")))}`);
    case "ok":
      await setSessionCookie(res.token, remember);
      redirect(safeNext(str(fd, "next")));
  }
}

export async function twoFactorAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const pending = (await cookies()).get(PENDING_2FA_COOKIE)?.value;
  if (!pending) return { message: "Your sign-in expired. Please sign in again." };
  if (await limited("2fa", pending, 5, 600)) return { message: TOO_MANY };

  const res = await completeTwoFactor(pending, str(fd, "code"), meta);
  if (res.status !== "ok") {
    if (res.status === "invalid") return { message: "That code is not valid." };
    (await cookies()).delete(PENDING_2FA_COOKIE);
    return { message: "Your sign-in expired. Please sign in again." };
  }
  (await cookies()).delete(PENDING_2FA_COOKIE);
  await setSessionCookie(res.token, await takeRememberChoice());
  redirect(safeNext(str(fd, "next")));
}

export async function forgotPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const email = str(fd, "email");
  if ((await limited("reset:ip", meta.ipAddress ?? "unknown", 10, 3600)) || (await limited("reset:email", email.toLowerCase(), 3, 3600))) {
    return { message: TOO_MANY };
  }
  await requestPasswordReset(email, meta);
  return { ok: true, message: "If an account exists for that email, we sent a password reset link." };
}

export async function resetPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const password = str(fd, "password");
  if (password !== str(fd, "confirm")) return { errors: { confirm: "Passwords do not match" } };
  const res = await resetPassword(str(fd, "token"), password, meta);
  if (!res.ok) return { message: res.error };
  return { ok: true, message: "Your password has been changed and all sessions were signed out. You can now sign in." };
}

export async function resendVerificationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const email = str(fd, "email");
  if (await limited("verify-resend", `${meta.ipAddress}:${email.toLowerCase()}`, 3, 3600)) return { message: TOO_MANY };
  await resendVerification(email);
  return { ok: true, message: "If that account needs verification, we sent a new link." };
}

/** "Admin login" while signed in as a customer: sign out, then open the admin sign-in. */
export async function switchToAdminAction(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await revokeSession(token);
  await clearAuthCookies();
  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await revokeSession(token);
  await clearAuthCookies();
  redirect("/login");
}
