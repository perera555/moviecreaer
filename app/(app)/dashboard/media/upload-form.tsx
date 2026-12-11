"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Alert, Button, Field } from "@/src/components/ui";

const KINDS = [
  { value: "IMAGE", label: "Reference image", accept: "image/png,image/jpeg,image/webp,image/gif", hint: "Locations, moods, styles" },
  { value: "LOGO", label: "Company logo", accept: "image/png,image/webp,image/jpeg", hint: "PNG or WebP with transparency works best. SVG is not accepted." },
  { value: "PRODUCT", label: "Product photo", accept: "image/png,image/jpeg,image/webp", hint: "Clear photo of the product" },
  { value: "PERSON", label: "Photo of a person", accept: "image/png,image/jpeg,image/webp", hint: "Needs the person's consent" },
  { value: "VIDEO", label: "Video clip", accept: "video/mp4,video/quicktime,video/webm", hint: "MP4, MOV or WebM, up to 200 MB" },
  { value: "AUDIO", label: "Audio / music", accept: "audio/*", hint: "MP3, WAV, OGG, FLAC or M4A, up to 50 MB" },
] as const;

type Kind = (typeof KINDS)[number]["value"];

export function UploadForm({ projectId, defaultKind = "IMAGE" }: { projectId?: string; defaultKind?: Kind } = {}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>(defaultKind);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const k = KINDS.find((x) => x.value === kind)!;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const file = fileRef.current?.files?.[0];
    if (!file) return setMsg({ tone: "error", text: "Choose a file to upload." });

    const q = new URLSearchParams({ kind, filename: file.name, rightsConfirmed: fd.get("rights") === "on" ? "1" : "0" });
    if (projectId) q.set("projectId", projectId);
    if (kind === "PERSON") {
      q.set("subjectName", String(fd.get("subjectName") ?? ""));
      q.set("likenessConsent", fd.get("likeness") === "on" ? "1" : "0");
    }

    setBusy(true);
    setMsg(null);
    try {
      // The raw file is the request body; the server checks its real type from its contents.
      const res = await fetch(`/api/v1/assets?${q}`, { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" } });
      const body = (await res.json().catch(() => ({}))) as { error?: string; originalName?: string };
      if (!res.ok) return setMsg({ tone: "error", text: body.error ?? `Upload failed (${res.status})` });
      setMsg({ tone: "success", text: `Uploaded ${body.originalName ?? file.name}.` });
      (e.target as HTMLFormElement).reset();
      setKind(defaultKind);
      router.refresh();
    } catch {
      setMsg({ tone: "error", text: "Network error. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="f-kind" className="text-sm font-medium">
            What are you uploading?
          </label>
          <select id="f-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm">
            {KINDS.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted">{k.hint}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="f-file" className="text-sm font-medium">
            File
          </label>
          <input id="f-file" ref={fileRef} type="file" accept={k.accept} required className="text-sm file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface-2 file:px-3 file:py-2 file:text-text" />
        </div>
      </div>

      {kind === "PERSON" && (
        <div className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning-bg p-4">
          <Field label="Name of the person in the photo" name="subjectName" required maxLength={120} />
          <label className="flex items-start gap-2 text-sm text-warning">
            <input type="checkbox" name="likeness" required className="mt-1" />
            I am this person, or I have their documented consent to use their likeness in AI-generated content. I will not
            use it to impersonate or deceive.
          </label>
        </div>
      )}

      <label className="flex items-start gap-2 text-sm text-muted">
        <input type="checkbox" name="rights" required className="mt-1" />
        I own this file or have the rights and licences needed to use it, including for commercial use where I intend to.
      </label>

      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Uploading…" : "Upload"}
        </Button>
      </div>
    </form>
  );
}
