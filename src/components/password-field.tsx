"use client";

import { useId, useState, type ComponentProps } from "react";
import { cx } from "./ui";

/** Password input with a show/hide toggle. The value never leaves the input; nothing is stored. */
export function PasswordField({
  label,
  name,
  error,
  hint,
  ...props
}: Omit<ComponentProps<"input">, "type"> & { label: string; name: string; error?: string | undefined; hint?: string }) {
  const [visible, setVisible] = useState(false);
  const id = `f-${name}-${useId()}`;
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cx(
            "h-10 w-full rounded-lg border bg-surface pl-3 pr-16 text-sm outline-none transition placeholder:text-muted focus:border-brand",
            error ? "border-danger" : "border-border",
          )}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="absolute inset-y-1 right-1 rounded-md px-2.5 text-xs font-medium text-muted transition hover:bg-border/40 hover:text-text"
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      {error ? (
        <p id={`${id}-err`} className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
