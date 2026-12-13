"use client";

import { useActionState, useState } from "react";
import { Alert, Button } from "@/src/components/ui";
import { generateScenesAction, makeVoiceoverAction, photoPreviewAction, planScenesAction, saveSceneAction, type SceneState } from "./scene-actions";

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
export function PlanButton({ projectId, credits, model, hasScenes, builtIn = false }: { projectId: string; credits: number | null; model: string; hasScenes: boolean; builtIn?: boolean }) {
  const [state, run, pending] = useActionState(planScenesAction, {} as SceneState);
  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <p className="text-sm text-muted">
        {builtIn ? (
          <>
            {model} writes the scenes from your idea, the template and the type of each photo. <strong className="text-text">Free</strong>: no AI service is used and
            your photos are not sent anywhere. (Connect Claude in Admin → AI providers for smarter plans that look inside your photos.)
          </>
        ) : (
          <>
            {model} looks at your photos and idea, then writes the scenes. Cost: {credits != null ? <strong className="text-text">{credits === 0 ? "free" : `${credits} credits`}</strong> : "free during testing"}.
          </>
        )}
        {hasScenes && " Planning again replaces the current scenes (videos you already made stay in your media library)."}
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirmCost" required className="mt-1" />
        <span className="text-muted">
          {builtIn ? "I understand planning again replaces the current scenes." : "I understand the cost above, and my photos will be sent to the AI service to plan the movie."}
        </span>
      </label>
      <div>
        <Button type="submit" disabled={pending} className="h-11 px-6 text-base">
          {pending ? "Planning your movie… (up to a minute)" : hasScenes ? "✨ Plan again" : builtIn ? "✨ Plan my movie (free)" : "✨ Plan my movie with AI"}
        </Button>
      </div>
    </form>
  );
}

/** Free photo preview (admin accounts): no AI service, made on our server from photos, voice and captions. */
export function PhotoPreviewForm({ projectId, missing, hasVideos, sceneId }: { projectId: string; missing: number; hasVideos: boolean; sceneId?: string }) {
  const [state, run, pending] = useActionState(photoPreviewAction, {} as SceneState);
  const all = !sceneId && missing === 0;
  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {sceneId && <input type="hidden" name="sceneId" value={sceneId} />}
      {all && <input type="hidden" name="all" value="1" />}
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      {!sceneId && (
        <p className="text-sm text-muted">
          <strong className="text-text">Free photo preview</strong> (admin): each scene becomes a moving clip of its photo with the narration spoken by a built-in
          voice and the words on screen. No AI service and no keys are used. It is a preview, not AI-generated video, and each clip is marked “Preview”.
        </p>
      )}
      <div>
        <Button type="submit" variant={sceneId ? "secondary" : "primary"} disabled={pending} className={sceneId ? undefined : "h-11 px-6 text-base"}>
          {pending
            ? "Starting…"
            : sceneId
              ? "🖼 Make a free preview of this scene"
              : all
                ? "🔁 Make all previews again (free)"
                : hasVideos
                  ? `🖼 Preview the remaining ${missing} scenes (free)`
                  : "🖼 Make a free preview movie"}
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

export type VoiceModelChoice = {
  id: string;
  name: string;
  creditCost: number | null;
  costUnit: string | null;
  voices: { id: string; name: string; hint: string; previewUrl: string | null }[];
};

/** Voice-over: pick a voice and language, see the cost, confirm. */
export function VoiceoverForm({
  projectId,
  models,
  languages,
  chars,
  scenes,
  staff,
  initialVoice,
  initialLanguage,
}: {
  projectId: string;
  models: VoiceModelChoice[];
  languages: readonly { code: string; name: string }[];
  /** Characters of narration per scene that needs a voice-over. */
  chars: number[];
  scenes: number;
  staff: boolean;
  initialVoice: string | null;
  initialLanguage: string | null;
}) {
  const [state, run, pending] = useActionState(makeVoiceoverAction, {} as SceneState);
  const [modelId, setModelId] = useState(models[0]?.id ?? "");
  const model = models.find((m) => m.id === modelId);
  const [voiceId, setVoiceId] = useState(initialVoice && model?.voices.some((v) => v.id === initialVoice) ? initialVoice : (model?.voices[0]?.id ?? ""));
  const voice = model?.voices.find((v) => v.id === voiceId);
  const perK = model && /1k_chars/.test(model.costUnit ?? "");
  const credits = !model || model.creditCost == null ? null : staff ? 0 : chars.reduce((t, c) => t + (perK ? Math.max(1, Math.ceil((c / 1000) * model.creditCost!)) : model.creditCost!), 0);

  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        {models.length > 1 && (
          <label className="flex flex-col gap-1 text-sm">
            Voice service
            <select name="modelId" value={modelId} onChange={(e) => setModelId(e.target.value)} className="h-10 rounded-lg border border-border bg-surface px-3">
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {models.length <= 1 && <input type="hidden" name="modelId" value={modelId} />}
        <label className="flex flex-col gap-1 text-sm">
          Narrator voice
          <select name="voiceId" value={voiceId} onChange={(e) => setVoiceId(e.target.value)} className="h-10 rounded-lg border border-border bg-surface px-3">
            {model?.voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.hint ? ` (${v.hint})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Language
          <select name="language" defaultValue={initialLanguage ?? ""} className="h-10 rounded-lg border border-border bg-surface px-3">
            <option value="">Detect from the text</option>
            {languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {voice?.previewUrl && <audio controls preload="none" src={voice.previewUrl} className="w-full max-w-md" aria-label={`Preview of ${voice.name}`} />}
      <p className="text-sm text-muted">
        {scenes} scene{scenes === 1 ? "" : "s"} with narration · {chars.reduce((a, b) => a + b, 0)} characters · Cost:{" "}
        {credits == null ? "not priced yet" : <strong className="text-text">{credits} credits</strong>}
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirmCost" required className="mt-1" />
        <span className="text-muted">I understand the cost above. The narration text is sent to the voice service to make the audio.</span>
      </label>
      <div>
        <Button type="submit" disabled={pending || !voiceId || credits == null || scenes === 0}>
          {pending ? "Making the voice-over… (about 5 seconds per scene)" : "🎙️ Make the voice-over"}
        </Button>
      </div>
    </form>
  );
}

export { MoviePlayer } from "@/src/components/movie-player";
