"use client";

import { useActionState, type ReactNode } from "react";
import { Alert, Button, cx } from "@/src/components/ui";
import type { AdminFormState } from "./admin-actions";

/**
 * Wraps an admin Server Action: shows its result message and per-field errors, disables the button
 * while pending, and optionally asks for confirmation first.
 */
export function ActionForm({
  action,
  children,
  submit,
  variant = "primary",
  confirm,
  className,
  inline = false,
}: {
  action: (s: AdminFormState, fd: FormData) => Promise<AdminFormState>;
  children?: ReactNode;
  submit: string;
  variant?: "primary" | "secondary" | "danger";
  confirm?: string;
  className?: string;
  inline?: boolean;
}) {
  const [state, run, pending] = useActionState(action, {} as AdminFormState);
  const fieldErrors = state.errors ? Object.entries(state.errors).filter(([k]) => k !== "form") : [];
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className={cx(inline ? "flex flex-wrap items-end gap-3" : "flex flex-col gap-4", className)}
    >
      {state.message && !inline && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      {children}
      {fieldErrors.length > 0 && !inline && (
        <ul className="list-inside list-disc text-xs text-danger">
          {fieldErrors.map(([k, v]) => (
            <li key={k}>
              <span className="font-mono">{k}</span>: {v}
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button type="submit" variant={variant} disabled={pending}>
          {pending ? "Working…" : submit}
        </Button>
      </div>
      {state.message && inline && <p className={cx("w-full text-xs", state.ok ? "text-success" : "text-danger")}>{state.message}</p>}
    </form>
  );
}
