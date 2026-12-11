"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert, Button, Field } from "@/src/components/ui";
import {
  forgotPasswordAction,
  loginAction,
  registerAction,
  resendVerificationAction,
  resetPasswordAction,
  twoFactorAction,
  type FormState,
} from "./actions";

const initial: FormState = {};

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, initial);
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        {state.message && <Alert tone="error">{state.message}</Alert>}
        <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        <div className="flex justify-end text-sm">
          <Link href="/forgot-password" className="text-muted hover:text-text">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      {state.errors?.unverified && <ResendVerificationForm email={state.values?.email ?? ""} />}
    </div>
  );
}

export function ResendVerificationForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(resendVerificationAction, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="email" value={email} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Button type="submit" variant="secondary" disabled={pending}>
        Resend verification email
      </Button>
    </form>
  );
}

export function RegisterForm() {
  const [state, action, pending] = useActionState(registerAction, initial);
  if (state.ok)
    return (
      <div className="flex flex-col gap-3">
        <Alert tone="success">{state.message}</Alert>
        {process.env.NODE_ENV !== "production" && (
          <p className="text-sm text-muted">
            Development mode: emails are not really sent. Open the{" "}
            <Link href="/dev/mail" className="text-brand underline">
              dev mail inbox
            </Link>{" "}
            to click your verification link.
          </p>
        )}
      </div>
    );
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <Field label="Full name" name="name" autoComplete="name" required defaultValue={state.values?.name} error={state.errors?.name} />
      <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} error={state.errors?.email} />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={12}
        error={state.errors?.password}
        hint="At least 12 characters, with upper-case, lower-case and a number."
      />
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="acceptTerms" required className="mt-1" />
          <span className="text-muted">
            I agree to the Terms of Service and Privacy Policy. (Both are drafts pending legal review. You will be asked
            to accept the approved versions when they are published.)
          </span>
        </label>
        {state.errors?.acceptTerms && <p className="text-xs text-danger">{state.errors.acceptTerms}</p>}
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}

export function TwoFactorForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(twoFactorAction, initial);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <Field
        label="Authentication code"
        name="code"
        inputMode="text"
        autoComplete="one-time-code"
        required
        autoFocus
        hint="Enter the 6-digit code from your authenticator app, or one of your recovery codes."
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Verifying…" : "Verify"}
      </Button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(forgotPasswordAction, initial);
  if (state.ok) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <Field label="Email" name="email" type="email" autoComplete="email" required />
      <Button type="submit" disabled={pending}>
        Send reset link
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, initial);
  if (state.ok)
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success">{state.message}</Alert>
        <Link href="/login" className="text-sm text-brand">
          Go to sign in →
        </Link>
      </div>
    );
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={12}
        hint="At least 12 characters, with upper-case, lower-case and a number."
      />
      <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required error={state.errors?.confirm} />
      <Button type="submit" disabled={pending}>
        Change password
      </Button>
    </form>
  );
}
