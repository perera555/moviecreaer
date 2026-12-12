"use client";

import { useActionState, useRef, useState } from "react";
import { Alert, Button } from "@/src/components/ui";
import { generateScenesAction, planScenesAction, saveSceneAction, type SceneState } from "./scene-actions";

export type ModelChoice = {
  id: string;
  name: string;
  provider: string;
  creditCost: number | null;
  costUnit: string | null;
  maxDurationSec: number | null;
  referenceImages: number;
  notes: string[];
};

/** Credits for scenes with a model (mirrors the server quote; the server re-checks everything). */
function quote(m: ModelChoice | undefined, durations: number[]) {
  if (!m || m.creditCost == null) return null;
  const perSecond = /second/i.test(m.costUnit ?? "");
  return durations.reduce((t, d) => t + (perSecond ? m.creditCost! * (m.maxDurationSec ? Math.min(d, m.maxDurationSec) : d) : m.creditCost!), 0);
}

/** Step 1: the AI Creative Director plans the movie from the idea and photos. */
export function PlanButton({ projectId, credits, model, hasScenes }: { projectId: string; credits: number | null; model: string; hasScenes: boolean }) {
  const [state, run, pending] = useActionState(planScenesAction, {} as SceneState);
  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <p className="text-sm text-muted">
        {model} looks at your photos and idea, then writes the scenes. Cost: {credits != null ? <strong className="text-text">{credits} credits</strong> : "free during testing"}.
        {hasScenes && " Planning again replaces the current scenes (videos you already made stay in your media library)."}
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirmCost" required className="mt-1" />
        <span className="text-muted">I understand the cost above, and my photos will be sent to the AI service to plan the movie.</span>
      </label>
      <div>
        <Button type="submit" disabled={pending} className="h-11 px-6 text-base">
          {pending ? "Planning your movie… (up to a minute)" : hasScenes ? "✨ Plan again" : "✨ Plan my movie with AI"}
        </Button>
      </div>
    </form>
  );
}

/** Step 2: make every scene that has no video yet (or one scene), after seeing the total cost. */
export function GenerateScenesForm({
  projectId,
  models,
  durations,
  sceneId,
  remainingToday,
  label,
}: {
  projectId: string;
  models: ModelChoice[];
  durations: number[];
  sceneId?: string;
  remainingToday: number | null;
  label: string;
}) {
  const [state, run, pending] = useActionState(generateScenesAction, {} as SceneState);
  const [modelId, setModelId] = useState(models[0]?.id ?? "");
  const m = models.find((x) => x.id === modelId);
  const credits = quote(m, durations);
  const small = Boolean(sceneId);

  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {sceneId && <input type="hidden" name="sceneId" value={sceneId} />}
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      {models.length > 1 ? (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          AI video model
          <select name="modelId" value={modelId} onChange={(e) => setModelId(e.target.value)} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm font-normal">
            {models.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.provider}){x.referenceImages > 0 ? " · uses your photos as characters" : " · starts from your photo"}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="modelId" value={modelId} />
      )}
      {!small && m && m.notes.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-muted">
          {m.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">
        {durations.length} scene{durations.length === 1 ? "" : "s"} · {durations.reduce((a, b) => a + b, 0)}s in total. Cost:{" "}
        {credits != null ? <strong className="text-text">{credits} credits</strong> : "not set by the administrator"}.
        {remainingToday !== null && ` You can make ${remainingToday} more clips today.`}
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirmCost" required className="mt-1" />
        <span className="text-muted">I understand the cost above. AI results can vary, and I&apos;m responsible for how I use the video.</span>
      </label>
      <div>
        <Button type="submit" disabled={pending || durations.length === 0} variant={small ? "secondary" : "primary"} className={small ? "" : "h-11 px-6 text-base"}>
          {pending ? "Starting…" : label}
        </Button>
      </div>
    </form>
  );
}

export type PhotoOption = { id: string; name: string; kind: string };

/** Edit a scene: what happens, which photos it uses and how. */
export function SceneEditor({
  projectId,
  scene,
  photos,
}: {
  projectId: string;
  scene?: { id: string; title: string; prompt: string; narration: string | null; durationSec: number; imageMode: string; referenceAssetIds: string[] };
  photos: PhotoOption[];
}) {
  const [state, run, pending] = useActionState(saveSceneAction, {} as SceneState);
  const e = state.errors ?? {};
  const p = scene?.id ?? "new";
  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {scene && <input type="hidden" name="sceneId" value={scene.id} />}
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`t-${p}`}>
        Scene title
        <input id={`t-${p}`} name="title" defaultValue={scene?.title} required maxLength={120} className="h-10 rounded-lg border border-border bg-surface px-3 font-normal" />
        {e.title && <span className="text-xs text-danger">{e.title}</span>}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`p-${p}`}>
        What happens in this scene?
        <textarea id={`p-${p}`} name="prompt" defaultValue={scene?.prompt} required minLength={10} maxLength={2000} rows={4} className="rounded-lg border border-border bg-surface p-3 font-normal" />
        {e.prompt && <span className="text-xs text-danger">{e.prompt}</span>}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`n-${p}`}>
        Voice-over / subtitle line (optional)
        <input id={`n-${p}`} name="narration" defaultValue={scene?.narration ?? ""} maxLength={1000} className="h-10 rounded-lg border border-border bg-surface px-3 font-normal" />
      </label>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`d-${p}`}>
          Length (seconds)
          <input id={`d-${p}`} name="durationSec" type="number" min={1} max={30} defaultValue={scene?.durationSec ?? 5} className="h-10 w-28 rounded-lg border border-border bg-surface px-3 font-normal" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`m-${p}`}>
          How to use the photos
          <select id={`m-${p}`} name="imageMode" defaultValue={scene?.imageMode ?? "REFERENCE"} className="h-10 rounded-lg border border-border bg-surface px-3 font-normal">
            <option value="REFERENCE">Put the person / product into a new scene</option>
            <option value="FIRST_FRAME">Start from the photo and bring it to life</option>
            <option value="NONE">Don&apos;t use a photo</option>
          </select>
        </label>
      </div>
      {photos.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Photos used in this scene</legend>
          <div className="flex flex-wrap gap-3">
            {photos.map((ph) => (
              <label key={ph.id} className="flex w-24 flex-col items-center gap-1 text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element -- private owner-only file route */}
                <img src={`/api/v1/assets/${ph.id}/file`} alt={ph.name} className="aspect-square w-24 rounded-lg border border-border object-cover" />
                <span className="flex items-center gap-1">
                  <input type="checkbox" name="ref" value={ph.id} defaultChecked={scene?.referenceAssetIds.includes(ph.id)} />
                  <span className="truncate">{ph.kind}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : scene ? "Save scene" : "Add scene"}
        </Button>
      </div>
    </form>
  );
}

/** Plays the finished scene clips one after another (a preview, not an exported file). */
export function MoviePlayer({ clips }: { clips: { id: string; title: string }[] }) {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLVideoElement>(null);
  if (clips.length === 0) return null;
  const clip = clips[Math.min(i, clips.length - 1)];
  return (
    <div className="flex flex-col gap-2">
      <video
        ref={ref}
        key={clip.id}
        controls
        autoPlay={i > 0}
        preload="metadata"
        className="w-full rounded-lg border border-border bg-black"
        src={`/api/v1/assets/${clip.id}/file`}
        onEnded={() => setI((n) => (n + 1 < clips.length ? n + 1 : n))}
        aria-label={`Scene ${i + 1}: ${clip.title}`}
      />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>
          Scene {i + 1} of {clips.length}: {clip.title}
        </span>
        <button type="button" className="text-brand underline" onClick={() => setI(0)}>
          ▶ Play from the start
        </button>
      </div>
    </div>
  );
}
