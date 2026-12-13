"use client";

import { useActionState } from "react";
import { Alert, Button, Field } from "@/src/components/ui";
import { deleteAccountAction, type DeleteState } from "./delete-actions";

export function DeleteAccountForm() {
  const [state, run, pending] = useActionState(deleteAccountAction, {} as DeleteState);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (!window.confirm("Delete your account and all your files permanently? This cannot be undone.")) e.preventDefault();
      }}
      className="flex flex-col gap-3"
    >
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <p className="text-sm text-muted">
        This permanently deletes your projects, photos, videos, voice-overs and characters, and signs you out everywhere. Unused credits are lost.
        Download your data first if you want a copy. Payment and credit records are kept, without your name or email, where the law requires it.
      </p>
      <Field label="Your password" name="password" id="del-password" type="password" autoComplete="current-password" required />
      <Field label='Type DELETE to confirm' name="confirm" id="del-confirm" required autoComplete="off" />
      <div>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? "Deleting…" : "Delete my account"}
        </Button>
      </div>
    </form>
  );
}
