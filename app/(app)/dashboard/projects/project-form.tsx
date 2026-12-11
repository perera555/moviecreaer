"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, cx } from "@/src/components/ui";
import {
  ASPECT_RATIOS,
  GENRES,
  STUDIOS,
  STUDIO_INFO,
  STUDIO_STYLES,
  STYLE_LABELS,
  type StudioKey,
  type VisualStyleKey,
} from "@/src/server/projects/styles";
import { createProjectAction, updateProjectAction, type ProjectFormState } from "./actions";

export type ProjectValues = {
  id?: string;
  title: string;
  description: string;
  studio: StudioKey;
  visualStyle: VisualStyleKey;
  mixedStyleRequested: boolean;
  genre: string;
  aspectRatio: string;
  targetDurationSec: number;
  status?: "DRAFT" | "IN_PRODUCTION" | "COMPLETED" | "ARCHIVED";
};

const selectClass = "h-10 rounded-lg border border-border bg-surface px-3 text-sm";

function Select({ label, name, error, children, ...props }: React.ComponentProps<"select"> & { label: string; name: string; error?: string | undefined }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`f-${name}`} className="text-sm font-medium">
        {label}
      </label>
      <select id={`f-${name}`} name={name} aria-invalid={error ? true : undefined} className={cx(selectClass, error && "border-danger")} {...props}>
        {children}
      </select>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export function ProjectForm({ mode, initial }: { mode: "create" | "edit"; initial: ProjectValues }) {
  const [state, action, pending] = useActionState(mode === "create" ? createProjectAction : updateProjectAction, {} as ProjectFormState);
  const [studio, setStudio] = useState<StudioKey>(initial.studio);
  const [style, setStyle] = useState<VisualStyleKey>(initial.visualStyle);
  const styleLocked = mode === "edit" && initial.status !== "DRAFT";
  const e = state.errors ?? {};

  function pickStudio(s: StudioKey) {
    setStudio(s);
    // Keep the style only if it's valid in the new studio; otherwise use the studio's first style.
    if (!STUDIO_STYLES[s].includes(style)) setStyle(STUDIO_STYLES[s][0]!);
  }

  return (
    <form action={action} className="flex flex-col gap-6">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">Studio</legend>
        {mode === "create" ? (
          <div className="grid gap-3 md:grid-cols-3">
            {STUDIOS.map((s) => {
              const info = STUDIO_INFO[s];
              const active = studio === s;
              return (
                <label
                  key={s}
                  className={cx("cursor-pointer rounded-xl border p-4 transition", active ? "bg-surface-2" : "border-border hover:border-muted")}
                  style={active ? { borderColor: info.accent, boxShadow: `inset 0 0 0 1px ${info.accent}` } : undefined}
                >
                  <input type="radio" name="studio" value={s} checked={active} onChange={() => pickStudio(s)} className="sr-only" />
                  <span className="block font-semibold" style={{ color: info.accent }}>
                    {info.name}
                  </span>
                  <span className="mt-1 block text-xs text-muted">{info.desc}</span>
                </label>
              );
            })}
          </div>
        ) : (
          <p className="text-sm">
            <span style={{ color: STUDIO_INFO[studio].accent }} className="font-semibold">
              {STUDIO_INFO[studio].name}
            </span>{" "}
            <span className="text-muted">· The studio is fixed when a project is created.</span>
          </p>
        )}
        {e.studio && <p className="text-xs text-danger">{e.studio}</p>}
      </fieldset>

      <Field label="Title" name="title" required maxLength={120} defaultValue={initial.title} error={e.title} />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="f-description" className="text-sm font-medium">
          Your idea <span className="font-normal text-muted">(what do you want to create?)</span>
        </label>
        <textarea
          id="f-description"
          name="description"
          rows={5}
          maxLength={2000}
          defaultValue={initial.description}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          placeholder="The story or message, who it is for, the mood, and anything that must appear."
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Visual style"
          name="visualStyle"
          value={style}
          onChange={(ev) => setStyle(ev.target.value as VisualStyleKey)}
          disabled={styleLocked}
          error={e.visualStyle}
        >
          {STUDIO_STYLES[studio].map((s) => (
            <option key={s} value={s}>
              {STYLE_LABELS[s]}
            </option>
          ))}
        </Select>
        {styleLocked && <input type="hidden" name="visualStyle" value={style} />}

        <Select label="Genre / type" name="genre" defaultValue={initial.genre} key={studio} error={e.genre}>
          <option value="">Not set</option>
          {GENRES[studio].map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </Select>

        <Select label="Aspect ratio" name="aspectRatio" defaultValue={initial.aspectRatio} error={e.aspectRatio}>
          {ASPECT_RATIOS.map((r) => (
            <option key={r} value={r}>
              {r} {r === "16:9" ? "(YouTube, TV)" : r === "9:16" ? "(Reels, Shorts, TikTok)" : r === "1:1" ? "(square)" : "(Instagram feed)"}
            </option>
          ))}
        </Select>

        <Field
          label="Target length (seconds)"
          name="targetDurationSec"
          type="number"
          min={5}
          max={10800}
          required
          defaultValue={initial.targetDurationSec}
          error={e.targetDurationSec}
        />

        {mode === "edit" && (
          <Select label="Status" name="status" defaultValue={initial.status} error={e.status}>
            <option value="DRAFT">Draft</option>
            <option value="IN_PRODUCTION">In production</option>
            <option value="COMPLETED">Completed</option>
            <option value="ARCHIVED">Archived</option>
          </Select>
        )}
      </div>

      {styleLocked && <p className="text-xs text-muted">The visual style is locked because production has started.</p>}

      {style === "MIXED" && (
        <div className="flex flex-col gap-1">
          <label className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning">
            <input type="checkbox" name="mixedStyleRequested" defaultChecked={initial.mixedStyleRequested} className="mt-1" />
            I specifically want this project to mix photorealistic live-action with animation.
          </label>
          {e.mixedStyleRequested && <p className="text-xs text-danger">{e.mixedStyleRequested}</p>}
        </div>
      )}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : mode === "create" ? "Create project" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
