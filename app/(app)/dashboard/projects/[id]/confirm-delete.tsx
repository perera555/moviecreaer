"use client";

import { useState } from "react";
import { Button } from "@/src/components/ui";

/** Two-step delete so a project is never removed by a single accidental click. */
export function ConfirmDelete({ id, title, action }: { id: string; title: string; action: (fd: FormData) => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
        Delete
      </Button>
    );
  }
  return (
    <form action={action} className="flex items-center gap-2" role="alertdialog" aria-label={`Delete ${title}?`}>
      <input type="hidden" name="id" value={id} />
      <span className="text-sm text-danger">Delete this project?</span>
      <Button type="submit" variant="danger">
        Yes, delete
      </Button>
      <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </form>
  );
}
