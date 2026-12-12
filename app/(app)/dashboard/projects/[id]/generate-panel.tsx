"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { Alert, Button } from "@/src/components/ui";
import { generateVideoAction, type GenerateState } from "../actions";

type ModelOption = { id: string; name: string; provider: string; credits: number | null; maxDurationSec: number | null };

/** "Generate my video": pick an available AI model, see the cost, confirm, queue. */
export function GeneratePanel({ projectId, models, durationSec, remainingToday }: { projectId: string; models: ModelOption[]; durationSec: number; remainingToday: number | null }) {
  const [state, run, pending] = useActionState(generateVideoAction, {} as GenerateState);
  const [modelId, setModelId] = useState(models[0]?.id ?? "");
  const m = models.find((x) => x.id === modelId);
  const length = m?.maxDurationSec ? Math.min(durationSec, m.maxDurationSec) : durationSec;

  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      {models.length > 1 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="f-model" className="text-sm font-medium">
            AI model
          </label>
          <select id="f-model" name="modelId" value={modelId} onChange={(e) => setModelId(e.target.value)} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm">
            {models.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.provider})
              </option>
            ))}
          </select>
        </div>
      )}
      {models.length === 1 && <input type="hidden" name="modelId" value={modelId} />}
      <p className="text-sm text-muted">
        Length: {length}s{m?.maxDurationSec && durationSec > m.maxDurationSec ? ` (this model's maximum; your project asks for ${durationSec}s)` : ""}.
        {" "}Cost: {m?.credits != null ? <strong className="text-text">{m.credits} credits</strong> : "not set by the administrator"}.
        {remainingToday !== null && ` You can make ${remainingToday} more today.`}
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirmCost" required className="mt-1" />
        <span className="text-muted">I understand the cost above. AI results can vary, and I&apos;m responsible for how I use the video.</span>
      </label>
      <div>
        <Button type="submit" disabled={pending} className="h-11 px-6 text-base">
          {pending ? "Starting…" : "🎬 Generate my video"}
        </Button>
      </div>
    </form>
  );
}

/** Refreshes the page every few seconds while a job is still being made. */
export function JobAutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [active, router]);
  return null;
}
