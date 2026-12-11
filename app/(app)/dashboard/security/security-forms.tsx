"use client";

import { useActionState, useState, useTransition } from "react";
import { Alert, Button, Card, Field } from "@/src/components/ui";
import { PasswordField } from "@/src/components/password-field";
import {
  changePasswordAction,
  confirmTotpAction,
  disableTotpAction,
  signOutOtherSessionsAction,
  startTotpAction,
  type SecurityState,
} from "./actions";

const initial: SecurityState = {};

export function TwoFactorCard({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<SecurityState["setup"]>();
  const [starting, startTransition] = useTransition();
  const [confirmState, confirm, confirming] = useActionState(confirmTotpAction, initial);
  const [disableState, disable, disabling] = useActionState(disableTotpAction, initial);

  if (confirmState.recoveryCodes) {
    return (
      <Card>
        <h2 className="font-semibold">Two-factor authentication is on</h2>
        <Alert tone="warning">
          Save these recovery codes somewhere safe. Each one works once if you lose your authenticator. They will not be
          shown again.
        </Alert>
        <ul className="mt-4 grid grid-cols-2 gap-2 font-mono text-sm">
          {confirmState.recoveryCodes.map((c) => (
            <li key={c} className="rounded bg-surface-2 px-2 py-1">
              {c}
            </li>
          ))}
        </ul>
      </Card>
    );
  }

  if (enabled && !disableState.ok) {
    return (
      <Card>
        <h2 className="font-semibold">Two-factor authentication</h2>
        <p className="mt-1 text-sm text-success">On. Sign-in requires a code from your authenticator app.</p>
        <form action={disable} className="mt-4 flex flex-col gap-3">
          {disableState.message && <Alert tone="error">{disableState.message}</Alert>}
          <PasswordField label="Confirm your password to turn it off" name="password" autoComplete="current-password" required />
          <Button type="submit" variant="danger" disabled={disabling}>
            Turn off two-factor authentication
          </Button>
        </form>
      </Card>
    );
  }

  return (
    <Card>
      <h2 className="font-semibold">Two-factor authentication</h2>
      {disableState.ok && <Alert tone="info">{disableState.message}</Alert>}
      <p className="mt-1 text-sm text-muted">Add a second step at sign-in using an authenticator app.</p>
      {!setup ? (
        <Button
          className="mt-4"
          disabled={starting}
          onClick={() => startTransition(async () => setSetup((await startTotpAction()).setup))}
        >
          {starting ? "Preparing…" : "Set up two-factor authentication"}
        </Button>
      ) : (
        <div className="mt-4 flex flex-col gap-4">
          <p className="text-sm">1. Scan this QR code with your authenticator app (for example Google Authenticator, Microsoft Authenticator or 1Password).</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL generated server-side */}
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={200} height={200} className="rounded-lg bg-white p-2" />
          <p className="text-sm text-muted">
            Can&apos;t scan? Enter this key manually: <code className="break-all font-mono text-text">{setup.secret}</code>
          </p>
          <form action={confirm} className="flex flex-col gap-3">
            {confirmState.message && <Alert tone="error">{confirmState.message}</Alert>}
            <Field label="2. Enter the 6-digit code from the app" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required />
            <Button type="submit" disabled={confirming}>
              Verify and turn on
            </Button>
          </form>
        </div>
      )}
    </Card>
  );
}

export function ChangePasswordCard() {
  const [state, action, pending] = useActionState(changePasswordAction, initial);
  return (
    <Card>
      <h2 className="font-semibold">Change password</h2>
      <form action={action} className="mt-4 flex flex-col gap-3">
        {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
        <PasswordField label="Current password" name="current" autoComplete="current-password" required />
        <PasswordField label="New password" name="password" autoComplete="new-password" required minLength={12} hint="At least 12 characters, with upper-case, lower-case and a number." />
        <PasswordField label="Confirm new password" name="confirm" autoComplete="new-password" required />
        <Button type="submit" disabled={pending}>
          Change password
        </Button>
      </form>
    </Card>
  );
}

export function SessionsCard() {
  const [state, action, pending] = useActionState(signOutOtherSessionsAction, initial);
  return (
    <Card>
      <h2 className="font-semibold">Sessions</h2>
      <p className="mt-1 text-sm text-muted">Signed in on a shared or lost device? Sign out everywhere except here.</p>
      <form action={action} className="mt-4 flex flex-col gap-3">
        {state.message && <Alert tone="success">{state.message}</Alert>}
        <Button type="submit" variant="secondary" disabled={pending}>
          Sign out all other sessions
        </Button>
      </form>
    </Card>
  );
}
