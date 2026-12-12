"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
import { getPreset, presetsFor } from "@/src/server/studios/presets";
import { createProjectFromIdeaAction } from "../actions";

/** What the customer is making, in plain words. Each maps to one studio. */
const CHOICES: Record<StudioKey, { label: string; icon: string; example: string; length: number }> = {
  LIVE_ACTION: {
    label: "Movie",
    icon: "🎬",
    length: 60,
    example:
      "A 60-second travel film: a young woman explores the misty tea hills of Ella, Sri Lanka at sunrise, and it ends at the Nine Arch Bridge as a blue train passes.",
  },
  ANIMATION: {
    label: "Cartoon / Animation",
    icon: "🧸",
    length: 60,
    example: "A 3D cartoon for kids: a brave little elephant learns to share his mangoes with his jungle friends. Happy and colourful.",
  },
  ADVERTISING: {
    label: "Advertisement",
    icon: "📣",
    length: 30,
    example:
      "A 30-second Instagram ad for my coffee shop: fresh coffee being poured, smiling customers, and it ends with my logo and the words “Open daily from 7am”.",
  },
};

const KINDS = [
  { value: "LOGO", label: "Logo" },
  { value: "PRODUCT", label: "Product photo" },
  { value: "IMAGE", label: "Reference picture" },
  { value: "PERSON", label: "Photo of a person" },
  { value: "VIDEO", label: "Video clip" },
  { value: "AUDIO", label: "Music / audio" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

type Pick = { key: string; file: File; kind: Kind; preview: string | null; subjectName: string; consent: boolean };

function guessKind(file: File, studio: StudioKey, isFirst: boolean): Kind {
  if (file.type.startsWith("video/")) return "VIDEO";
  if (file.type.startsWith("audio/")) return "AUDIO";
  if (/logo/i.test(file.name)) return "LOGO";
  return studio === "ADVERTISING" && isFirst ? "LOGO" : "IMAGE";
}

const inputClass = "h-10 rounded-lg border border-border bg-surface px-3 text-sm";

type CharacterChoice = { id: string; name: string; photos: number };

export function CreateWizard({ initialStudio, characters }: { initialStudio: StudioKey; characters: CharacterChoice[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [studio, setStudio] = useState<StudioKey>(initialStudio);
  const [style, setStyle] = useState<VisualStyleKey>(STUDIO_STYLES[initialStudio][0]!);
  const [length, setLength] = useState(CHOICES[initialStudio].length);
  const [presetKey, setPresetKey] = useState<string>("");
  const [aspect, setAspect] = useState<string>("16:9");
  const [genre, setGenre] = useState<string>("");
  const [cast, setCast] = useState<string[]>([]);
  const preset = getPreset(presetKey);

  function pickPreset(key: string) {
    setPresetKey(key);
    const p = getPreset(key);
    if (!p) return;
    setStyle(p.visualStyle);
    setLength(p.lengthSec);
    setAspect(p.aspectRatio);
    setGenre(p.genre && GENRES[p.studio].includes(p.genre) ? p.genre : "");
  }
  const [files, setFiles] = useState<Pick[]>([]);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  // Free preview URLs when files are removed or the page is left.
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);
  useEffect(() => () => filesRef.current.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []);

  function pickStudio(s: StudioKey) {
    setStudio(s);
    if (!STUDIO_STYLES[s].includes(style)) setStyle(STUDIO_STYLES[s][0]!);
    setLength(CHOICES[s].length);
    setPresetKey("");
    setGenre("");
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    const added = Array.from(list).map((file, i) => ({
      key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
      file,
      kind: guessKind(file, studio, files.length === 0 && i === 0),
      preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
      subjectName: "",
      consent: false,
    }));
    setFiles((f) => [...f, ...added].slice(0, 10));
    if (fileRef.current) fileRef.current.value = "";
  }

  function update(key: string, patch: Partial<Pick>) {
    setFiles((f) => f.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  }

  function remove(key: string) {
    setFiles((f) => {
      const gone = f.find((p) => p.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return f.filter((p) => p.key !== key);
    });
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setErrors({});

    if (files.length > 0 && !rights) return setError("Please confirm you have the rights to use the files you added.");
    const person = files.find((p) => p.kind === "PERSON" && (!p.subjectName.trim() || !p.consent));
    if (person) return setError(`For “${person.file.name}”, enter the person's name and confirm their consent.`);

    setBusy("Creating your project…");
    const res = await createProjectFromIdeaAction(new FormData(e.currentTarget)).catch(() => null);
    if (!res) {
      setBusy(null);
      return setError("Network error. Check your connection and try again.");
    }
    if (!res.ok) {
      setBusy(null);
      setErrors(res.errors);
      return setError(res.message);
    }

    let failed = 0;
    for (const [i, p] of files.entries()) {
      setBusy(`Adding your files… (${i + 1} of ${files.length})`);
      const q = new URLSearchParams({ kind: p.kind, filename: p.file.name, rightsConfirmed: "1", projectId: res.id });
      if (p.kind === "PERSON") {
        q.set("subjectName", p.subjectName.trim());
        q.set("likenessConsent", "1");
      }
      const ok = await fetch(`/api/v1/assets?${q}`, { method: "POST", body: p.file, headers: { "Content-Type": "application/octet-stream" } })
        .then((r) => r.ok)
        .catch(() => false);
      if (!ok) failed++;
    }

    router.push(`/dashboard/projects/${res.id}?created=1${failed ? `&failed=${failed}` : ""}`);
  }

  const choice = CHOICES[studio];
  const accent = STUDIO_INFO[studio].accent;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-8">
      {error && <Alert tone="error">{error}</Alert>}

      {/* 1. What are you making? */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">
          <span className="mr-2 text-muted">1</span>What are you making?
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {STUDIOS.map((s) => {
            const c = CHOICES[s];
            const active = studio === s;
            return (
              <label
                key={s}
                className={cx("card-3d flex cursor-pointer flex-col items-center gap-1 rounded-xl border p-4 text-center transition", active ? "bg-surface-2" : "border-border hover:border-muted")}
                style={active ? { borderColor: STUDIO_INFO[s].accent, boxShadow: `inset 0 0 0 1px ${STUDIO_INFO[s].accent}` } : undefined}
              >
                <input type="radio" name="studio" value={s} checked={active} onChange={() => pickStudio(s)} className="sr-only" />
                <span className="text-3xl" aria-hidden>
                  {c.icon}
                </span>
                <span className="font-semibold" style={{ color: STUDIO_INFO[s].accent }}>
                  {c.label}
                </span>
                <span className="text-xs text-muted">{STUDIO_INFO[s].name}</span>
              </label>
            );
          })}
        </div>
        <input type="hidden" name="presetKey" value={presetKey} />
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted">Start from a template (optional): it sets the style, shape and length, and tells the AI Creative Director how to build the scenes.</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Template">
            <button
              type="button"
              role="radio"
              aria-checked={presetKey === ""}
              onClick={() => setPresetKey("")}
              className={cx("rounded-full border px-3 py-1.5 text-sm", presetKey === "" ? "border-brand bg-surface-2" : "border-border hover:border-muted")}
            >
              No template
            </button>
            {presetsFor(studio).map((p) => (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={presetKey === p.key}
                onClick={() => pickPreset(p.key)}
                title={p.blurb}
                className={cx("rounded-full border px-3 py-1.5 text-sm", presetKey === p.key ? "border-brand bg-surface-2" : "border-border hover:border-muted")}
              >
                <span aria-hidden>{p.icon}</span> {p.name}
              </button>
            ))}
          </div>
          {preset && (
            <p className="rounded-lg bg-surface-2 p-3 text-xs text-muted">
              <strong className="text-foreground">{preset.name}:</strong> {preset.blurb} {preset.lengthSec}s · {preset.aspectRatio} · {STYLE_LABELS[preset.visualStyle]}.
              <br />
              📸 {preset.photoTip}
            </p>
          )}
        </div>
      </section>

      {/* 2. The idea (prompt) */}
      <section className="flex flex-col gap-2">
        <label htmlFor="f-idea" className="text-sm font-semibold">
          <span className="mr-2 text-muted">2</span>What do you want to create?
        </label>
        <textarea
          id="f-idea"
          name="description"
          rows={6}
          required
          minLength={10}
          maxLength={2000}
          aria-invalid={errors.description ? true : undefined}
          placeholder={`Example: ${preset?.example ?? choice.example}`}
          className={cx("rounded-xl border bg-surface px-4 py-3 text-base leading-relaxed outline-none focus:border-brand", errors.description ? "border-danger" : "border-border")}
        />
        {errors.description ? (
          <p className="text-xs text-danger">{errors.description}</p>
        ) : (
          <p className="text-xs text-muted">Write it in your own words: the story or message, who it is for, the mood, and anything that must appear.</p>
        )}
      </section>

      {/* 3. Photos and logo */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">
          <span className="mr-2 text-muted">3</span>Add your photos or logo <span className="font-normal text-muted">(optional)</span>
        </h2>
        <label
          htmlFor="f-files"
          className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-border p-6 text-center transition hover:border-brand"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
        >
          <span className="text-2xl" aria-hidden>
            🖼️
          </span>
          <span className="text-sm font-medium">Click to choose files, or drag them here</span>
          <span className="text-xs text-muted">Logo, product photos, pictures of places or people, video clips or music. Up to 10 files. SVG is not accepted.</span>
        </label>
        <input
          id="f-files"
          ref={fileRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime,video/webm,audio/*"
          className="sr-only"
          onChange={(e) => addFiles(e.target.files)}
        />

        {files.length > 0 && (
          <ul className="flex flex-col gap-3">
            {files.map((p) => (
              <li key={p.key} className="flex flex-col gap-3 rounded-xl border border-border p-3">
                <div className="flex items-center gap-3">
                  {p.preview ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local blob preview, not an optimisable remote image
                    <img src={p.preview} alt="" className="h-14 w-14 rounded-lg border border-border object-cover" />
                  ) : (
                    <span className="flex h-14 w-14 items-center justify-center rounded-lg border border-border text-xl" aria-hidden>
                      {p.kind === "AUDIO" ? "🎵" : "🎞️"}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.file.name}</p>
                    <p className="text-xs text-muted">{(p.file.size / 1024 / 1024).toFixed(1)} MB</p>
                  </div>
                  <select
                    aria-label={`What is ${p.file.name}?`}
                    value={p.kind}
                    onChange={(e) => update(p.key, { kind: e.target.value as Kind })}
                    className={inputClass}
                  >
                    {KINDS.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => remove(p.key)} className="rounded-md px-2 py-1 text-sm text-muted hover:text-danger" aria-label={`Remove ${p.file.name}`}>
                    ✕
                  </button>
                </div>
                {p.kind === "PERSON" && (
                  <div className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning-bg p-3">
                    <input
                      aria-label="Name of the person in the photo"
                      placeholder="Name of the person in the photo"
                      value={p.subjectName}
                      maxLength={120}
                      onChange={(e) => update(p.key, { subjectName: e.target.value })}
                      className={inputClass}
                    />
                    <label className="flex items-start gap-2 text-xs text-warning">
                      <input type="checkbox" checked={p.consent} onChange={(e) => update(p.key, { consent: e.target.checked })} className="mt-0.5" />
                      I am this person, or I have their documented consent to use their likeness in AI-generated content.
                    </label>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {files.length > 0 && (
          <label className="flex items-start gap-2 text-sm text-muted">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1" />
            I own these files or have the rights to use them, including for commercial use where I intend to.
          </label>
        )}
        {characters.length > 0 && (
          <fieldset className="flex flex-col gap-2 rounded-xl border border-border p-3">
            <legend className="px-1 text-sm font-medium">Cast your characters (up to 4)</legend>
            <p className="text-xs text-muted">Their saved photos are used as references, so they look the same in every scene.</p>
            <div className="flex flex-wrap gap-3">
              {characters.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="characterIds"
                    value={c.id}
                    checked={cast.includes(c.id)}
                    disabled={!cast.includes(c.id) && cast.length >= 4}
                    onChange={(e) => setCast((x) => (e.target.checked ? [...x, c.id] : x.filter((i) => i !== c.id)))}
                  />
                  {c.name} <span className="text-xs text-muted">({c.photos} photo{c.photos === 1 ? "" : "s"})</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </section>

      {/* More options, already set to sensible defaults */}
      <details className="rounded-xl border border-border p-4">
        <summary className="cursor-pointer text-sm font-medium">
          More options <span className="font-normal text-muted">(title, style, length, screen shape: already set for you)</span>
        </summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Title (optional: we'll name it from your idea)" name="title" maxLength={120} error={errors.title} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="f-style" className="text-sm font-medium">
              Visual style
            </label>
            <select id="f-style" name="visualStyle" value={style} onChange={(e) => setStyle(e.target.value as VisualStyleKey)} className={inputClass}>
              {STUDIO_STYLES[studio].map((s) => (
                <option key={s} value={s}>
                  {STYLE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="f-genre" className="text-sm font-medium">
              Genre / type
            </label>
            <select id="f-genre" name="genre" value={genre} onChange={(e) => setGenre(e.target.value)} className={inputClass}>
              <option value="">Let the AI suggest</option>
              {GENRES[studio].map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="f-aspect" className="text-sm font-medium">
              Screen shape
            </label>
            <select id="f-aspect" name="aspectRatio" value={aspect} onChange={(e) => setAspect(e.target.value)} className={inputClass}>
              {ASPECT_RATIOS.map((r) => (
                <option key={r} value={r}>
                  {r} {r === "16:9" ? "(YouTube, TV)" : r === "9:16" ? "(Reels, Shorts, TikTok)" : r === "1:1" ? "(square)" : "(Instagram feed)"}
                </option>
              ))}
            </select>
          </div>
          <Field
            label="Length (seconds)"
            name="targetDurationSec"
            type="number"
            min={5}
            max={10800}
            required
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            error={errors.targetDurationSec}
          />
          {style === "MIXED" && (
            <label className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning sm:col-span-2">
              <input type="checkbox" name="mixedStyleRequested" className="mt-1" />
              I specifically want to mix photorealistic live-action with animation.
            </label>
          )}
        </div>
        {(errors.visualStyle || errors.genre || errors.aspectRatio || errors.mixedStyleRequested) && (
          <p className="mt-3 text-xs text-danger">{errors.visualStyle ?? errors.genre ?? errors.aspectRatio ?? errors.mixedStyleRequested}</p>
        )}
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy !== null} style={{ backgroundColor: accent }}>
          {busy ?? `Create my ${choice.label.toLowerCase()}`}
        </Button>
        <p className="text-xs text-muted">Nothing is generated and no credits are used yet.</p>
      </div>
    </form>
  );
}
