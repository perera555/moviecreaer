"use client";

import { useActionState } from "react";
import { Alert, Button, Field } from "@/src/components/ui";
import { unlockAdminAction, type PinState } from "./actions";

export function AdminPinForm() {
  const [state, action, pending] = useActionState(unlockAdminAction, {} as PinState);
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <Field
        label="Admin PIN"
        name="pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="\d{4,12}"
        maxLength={12}
        required
        autoFocus
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : "Unlock admin panel"}
      </Button>
    </form>
  );
}
