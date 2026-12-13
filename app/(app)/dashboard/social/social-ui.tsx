"use client";

import { useActionState, useState } from "react";
import { Alert, Button } from "@/src/components/ui";
import { captionProblems, countHashtags, PLATFORMS } from "@/src/server/social/platforms";
import { createShareAction, type ShareState } from "./actions";

/** Caption writer: one caption, checked live against each platform's length and hashtag limits. */
export function CaptionComposer({ initial }: { initial: string }) {
  const [caption, setCaption] = useState(initial);
  const [copied, setCopied] = useState(false);
  const len = [...caption].length;
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="caption" className="text-sm font-medium">
        Caption
      </label>
      <textarea
        id="caption"
        value={caption}
        onChange={(e) => {
          setCaption(e.target.value);
          setCopied(false);
        }}
        rows={5}
        maxLength={6000}
        className="rounded-xl border border-border bg-surface-2 p-3 text-sm"
      />
      <p className="text-xs text-muted">
        {len} characters · {countHashtags(caption)} hashtags
      </p>
      <ul className="flex flex-col gap-1 text-sm">
        {PLATFORMS.map((p) => {
          const problems = captionProblems(p, caption);
          return (
            <li key={p.key}>
              {problems.length ? "⚠️" : "✅"} <span className="font-medium">{p.name}</span>
              {problems.length ? <span className="text-muted">: {problems.join(" ")}</span> : null}
            </li>
          );
        })}
      </ul>
      <div>
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(caption);
            setCopied(true);
          }}
        >
          {copied ? "Copied ✓" : "Copy caption"}
        </Button>
      </div>
    </div>
  );
}

/** Creates a private watch link. Needs the rights confirmation; the link is shown once. */
export function ShareForm({ projectId }: { projectId: string }) {
  const [state, run, pending] = useActionState(createShareAction, {} as ShareState);
  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      {state.url && (
        <div className="flex flex-wrap items-center gap-2">
          <input readOnly value={state.url} aria-label="Share link" className="min-w-0 flex-1 rounded-xl border border-border bg-surface-2 p-2 text-sm" onFocus={(e) => e.currentTarget.select()} />
          <Button type="button" variant="secondary" onClick={() => navigator.clipboard.writeText(state.url!)}>
            Copy link
          </Button>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        Link works for
        <select name="days" defaultValue="7" className="rounded-lg border border-border bg-surface-2 p-1">
          <option value="1">1 day</option>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="rights" required className="mt-1" />
        <span>I have the right to share this movie, and everyone who appears in it agreed to it being shared.</span>
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create private link"}
        </Button>
      </div>
    </form>
  );
}
