"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@/src/components/ui";
import { exportMovieAction, type ExportState } from "./actions";

/** "Export my movie": queues a render of the saved timeline. */
export function ExportButton({ projectId, disabled }: { projectId: string; disabled: boolean }) {
  const [state, run, pending] = useActionState(exportMovieAction, {} as ExportState);
  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <div>
        <Button type="submit" disabled={pending || disabled}>
          {pending ? "Starting…" : "🎞 Export my movie (MP4)"}
        </Button>
      </div>
    </form>
  );
}

/** Refreshes the page every few seconds while an export is running. */
export function ExportAutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [active, router]);
  return null;
}
