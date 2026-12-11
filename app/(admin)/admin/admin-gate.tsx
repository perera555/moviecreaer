"use client";

import { useState } from "react";
import { cx } from "@/src/components/ui";
import { LoginForm } from "@/app/(auth)/forms";
import { AdminPinForm } from "./pin-form";

/**
 * Two-tab admin entry: "Username & password" (staff sign-in, incl. 2FA when enabled), then "PIN"
 * (step-up unlock). Both steps are required. The PIN tab only opens after the password step.
 */
export function AdminGate({ signedInEmail, pinConfigured }: { signedInEmail: string | null; pinConfigured: boolean }) {
  const signedIn = signedInEmail !== null;
  const [tab, setTab] = useState<"password" | "pin">(signedIn ? "pin" : "password");

  const tabClass = (active: boolean, disabled = false) =>
    cx(
      "flex-1 rounded-lg px-3 py-2 text-sm font-medium transition",
      active ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text",
      disabled && "cursor-not-allowed opacity-50 hover:text-muted",
    );

  return (
    <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 sm:p-8">
      <h1 className="text-xl font-semibold">Super Admin sign-in</h1>
      <p className="mt-1 text-sm text-muted">Step 1: sign in with your staff account. Step 2: enter the admin PIN.</p>

      <div role="tablist" aria-label="Admin sign-in steps" className="mt-6 flex gap-1 rounded-xl bg-surface-2 p-1">
        <button
          role="tab"
          type="button"
          id="tab-password"
          aria-selected={tab === "password"}
          aria-controls="panel-password"
          className={tabClass(tab === "password")}
          onClick={() => setTab("password")}
        >
          1 · Username &amp; password {signedIn && <span aria-label="done">✓</span>}
        </button>
        <button
          role="tab"
          type="button"
          id="tab-pin"
          aria-selected={tab === "pin"}
          aria-controls="panel-pin"
          aria-disabled={!signedIn}
          className={tabClass(tab === "pin", !signedIn)}
          onClick={() => signedIn && setTab("pin")}
          title={signedIn ? undefined : "Sign in with your username and password first"}
        >
          2 · PIN
        </button>
      </div>

      <div className="mt-6">
        {tab === "password" ? (
          <div role="tabpanel" id="panel-password" aria-labelledby="tab-password">
            {signedIn ? (
              <p className="text-sm">
                Signed in as <strong>{signedInEmail}</strong>. Continue to the{" "}
                <button type="button" className="text-brand underline" onClick={() => setTab("pin")}>
                  PIN step
                </button>
                .
              </p>
            ) : (
              <LoginForm next="/admin" />
            )}
          </div>
        ) : (
          <div role="tabpanel" id="panel-pin" aria-labelledby="tab-pin">
            {pinConfigured ? (
              <AdminPinForm />
            ) : (
              <p className="text-sm text-danger">
                The admin PIN is not configured on the server (ADMIN_PIN). The admin panel stays locked until it is set.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
