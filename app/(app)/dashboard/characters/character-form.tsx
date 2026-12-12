"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field } from "@/src/components/ui";
import { saveCharacterAction, type CharacterState } from "./actions";

export type PhotoChoice = { id: string; name: string; kind: string; person: string | null };

export function CharacterForm({
  photos,
  initial,
}: {
  photos: PhotoChoice[];
  initial?: { id: string; name: string; description: string | null; assetIds: string[] };
}) {
  const [state, run, pending] = useActionState(saveCharacterAction, {} as CharacterState);
  const [picked, setPicked] = useState<string[]>(initial?.assetIds ?? []);
  const prefix = initial?.id ?? "new";

  return (
    <form action={run} className="flex flex-col gap-3">
      {initial && <input type="hidden" name="id" value={initial.id} />}
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Field label="Name" name="name" id={`${prefix}-name`} required maxLength={80} defaultValue={initial?.name} error={state.errors?.name} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${prefix}-desc`} className="text-sm font-medium">
          What they look like <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={`${prefix}-desc`}
          name="description"
          rows={3}
          maxLength={1000}
          defaultValue={initial?.description ?? ""}
          placeholder="e.g. Woman in her 30s, long black hair, red summer dress, always smiling"
          className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Photos (up to 4, from your media library)</legend>
        {photos.length === 0 ? (
          <p className="text-xs text-muted">Upload photos in the Media library first.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {photos.map((p) => {
              const on = picked.includes(p.id);
              return (
                <label key={p.id} className={`flex w-24 cursor-pointer flex-col gap-1 rounded-lg border p-1 text-[11px] ${on ? "border-brand" : "border-border"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-checked file route */}
                  <img src={`/api/v1/assets/${p.id}/file`} alt={p.name} className="aspect-square w-full rounded-md object-cover" />
                  <span className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      name="photo"
                      value={p.id}
                      checked={on}
                      disabled={!on && picked.length >= 4}
                      onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((i) => i !== p.id)))}
                    />
                    <span className="truncate">{p.person ?? p.name}</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
        <p className="text-xs text-muted">Photos of real people can only be used with their consent, which you confirmed when you uploaded them.</p>
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : initial ? "Save character" : "Create character"}
        </Button>
      </div>
    </form>
  );
}
