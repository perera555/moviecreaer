"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Alert, Button, cx } from "@/src/components/ui";
import { clipFor, clipLength, TRANSITIONS, type Clip, type Timeline, type Transition } from "@/src/server/editor/timeline-schema";

export type EditorScene = {
  id: string;
  position: number;
  title: string;
  durationSec: number;
  videoId: string | null;
  voiceId: string | null;
  vtt: string | null;
};

export type MusicChoice = { id: string; name: string };

type SaveResult = { ok: boolean; message: string };

const TRANSITION_LABEL: Record<Transition, string> = { CUT: "Cut", FADE: "Fade from black", DISSOLVE: "Dissolve" };
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/**
 * Timeline editor (Phase 10): reorder scenes, trim clips, choose transitions, add on-screen text,
 * pick background music and volumes, and preview everything together. Saving sends the whole
 * timeline to the server, which validates it again. Exporting one video file is Phase 8.
 */
export function TimelineEditor({
  scenes: initialScenes,
  timeline: initialTimeline,
  music,
  save,
}: {
  scenes: EditorScene[];
  timeline: Timeline;
  music: MusicChoice[];
  save: (order: string[], timeline: Timeline) => Promise<SaveResult>;
}) {
  const [scenes, setScenes] = useState(initialScenes);
  const [timeline, setTimeline] = useState<Timeline>(initialTimeline);
  const [selected, setSelected] = useState(initialScenes[0]?.id ?? null);
  const [dirty, setDirty] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [saving, startSave] = useTransition();
  const dragFrom = useRef<number | null>(null);

  const total = useMemo(() => scenes.reduce((t, s) => t + clipLength(s.durationSec, clipFor(timeline, s.id)), 0), [scenes, timeline]);

  function change(fn: (t: Timeline) => Timeline) {
    setTimeline(fn);
    setDirty(true);
    setResult(null);
  }

  function updateClip(sceneId: string, patch: Partial<Clip>) {
    change((t) => {
      const cur = clipFor(t, sceneId);
      return { ...t, clips: [...t.clips.filter((c) => c.sceneId !== sceneId), { ...cur, ...patch }] };
    });
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= scenes.length) return;
    setScenes((list) => {
      const next = [...list];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    setDirty(true);
    setResult(null);
  }

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const sel = scenes.find((s) => s.id === selected) ?? null;
  const selClip = sel ? clipFor(timeline, sel.id) : null;

  return (
    <div className="flex flex-col gap-6">
      {result && <Alert tone={result.ok ? "success" : "error"}>{result.message}</Alert>}

      <Preview scenes={scenes} timeline={timeline} />

      {/* Timeline strip */}
      <section aria-label="Timeline" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between text-xs text-muted">
          <span>Drag scenes to reorder, or use the arrows. Click a scene to edit it.</span>
          <span>Total length: {fmt(total)}</span>
        </div>
        <ol className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface-2 p-2">
          {scenes.map((s, i) => {
            const c = clipFor(timeline, s.id);
            const len = clipLength(s.durationSec, c);
            return (
              <li
                key={s.id}
                draggable
                onDragStart={() => (dragFrom.current = i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragFrom.current != null) move(dragFrom.current, i);
                  dragFrom.current = null;
                }}
                style={{ flexGrow: len, minWidth: 96 }}
                className={cx(
                  "flex cursor-grab flex-col gap-1 rounded-lg border p-2 text-xs",
                  selected === s.id ? "border-brand bg-surface" : "border-border bg-surface/60",
                )}
              >
                <button type="button" onClick={() => setSelected(s.id)} className="text-left font-medium" aria-pressed={selected === s.id}>
                  {i + 1}. {s.title}
                </button>
                <span className="text-muted">
                  {len.toFixed(1)}s{c.transition !== "CUT" ? ` · ${TRANSITION_LABEL[c.transition]}` : ""}
                  {s.voiceId && !c.muteVoice ? " · 🎙️" : ""}
                  {c.text ? " · T" : ""}
                  {!s.videoId ? " · no video yet" : ""}
                </span>
                <span className="flex gap-1">
                  <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} className="rounded px-1 hover:bg-surface-2 disabled:opacity-30" aria-label={`Move ${s.title} left`}>
                    ←
                  </button>
                  <button type="button" onClick={() => move(i, i + 1)} disabled={i === scenes.length - 1} className="rounded px-1 hover:bg-surface-2 disabled:opacity-30" aria-label={`Move ${s.title} right`}>
                    →
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Selected clip */}
      {sel && selClip && (
        <section aria-label={`Edit ${sel.title}`} className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
          <h3 className="font-semibold sm:col-span-2">Scene: {sel.title}</h3>
          <label className="flex flex-col gap-1 text-sm">
            Cut from the start: {selClip.trimStart.toFixed(1)}s
            <input
              type="range"
              min={0}
              max={Math.max(0, sel.durationSec - selClip.trimEnd - 0.5)}
              step={0.1}
              value={selClip.trimStart}
              onChange={(e) => updateClip(sel.id, { trimStart: Number(e.target.value) })}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Cut from the end: {selClip.trimEnd.toFixed(1)}s
            <input
              type="range"
              min={0}
              max={Math.max(0, sel.durationSec - selClip.trimStart - 0.5)}
              step={0.1}
              value={selClip.trimEnd}
              onChange={(e) => updateClip(sel.id, { trimEnd: Number(e.target.value) })}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            How this scene starts
            <select
              value={selClip.transition}
              onChange={(e) => updateClip(sel.id, { transition: e.target.value as Transition })}
              className="h-10 rounded-lg border border-border bg-surface px-3"
            >
              {TRANSITIONS.map((t) => (
                <option key={t} value={t}>
                  {TRANSITION_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            On-screen text (optional)
            <input
              value={selClip.text}
              maxLength={120}
              placeholder="e.g. Ella, Sri Lanka"
              onChange={(e) => updateClip(sel.id, { text: e.target.value })}
              className="h-10 rounded-lg border border-border bg-surface px-3"
            />
          </label>
          {sel.voiceId && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={selClip.muteVoice} onChange={(e) => updateClip(sel.id, { muteVoice: e.target.checked })} />
              Mute the voice-over in this scene
            </label>
          )}
        </section>
      )}

      {/* Audio */}
      <section aria-label="Audio" className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-3">
        <h3 className="font-semibold sm:col-span-3">Sound</h3>
        <label className="flex flex-col gap-1 text-sm">
          Background music
          <select
            value={timeline.music?.assetId ?? ""}
            onChange={(e) => change((t) => ({ ...t, music: e.target.value ? { assetId: e.target.value, volume: t.music?.volume ?? 30 } : null }))}
            className="h-10 rounded-lg border border-border bg-surface px-3"
          >
            <option value="">No music</option>
            {music.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {music.length === 0 && <span className="text-xs text-muted">Upload music (that you have the rights to) in the Media library.</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Music volume: {timeline.music?.volume ?? 30}%
          <input
            type="range"
            min={0}
            max={100}
            disabled={!timeline.music}
            value={timeline.music?.volume ?? 30}
            onChange={(e) => change((t) => (t.music ? { ...t, music: { ...t.music, volume: Number(e.target.value) } } : t))}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Voice-over volume: {timeline.voiceVolume}%
          <input type="range" min={0} max={100} value={timeline.voiceVolume} onChange={(e) => change((t) => ({ ...t, voiceVolume: Number(e.target.value) }))} />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" checked={timeline.showSubtitles} onChange={(e) => change((t) => ({ ...t, showSubtitles: e.target.checked }))} />
          Show subtitles
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={!dirty || saving}
          onClick={() =>
            startSave(async () => {
              const r = await save(
                scenes.map((s) => s.id),
                { ...timeline, clips: timeline.clips.filter((c) => scenes.some((s) => s.id === c.sceneId)) },
              ).catch(() => ({ ok: false, message: "Network error. Your changes are still here; try again." }));
              setResult(r);
              if (r.ok) setDirty(false);
            })
          }
        >
          {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
        </Button>
        <p className="text-xs text-muted">Making one downloadable movie file from this timeline comes with export (Phase 8).</p>
      </div>
    </div>
  );
}

/** Plays the timeline: trimmed clips in order, fades, text overlay, voice-over and music. */
function Preview({ scenes, timeline }: { scenes: EditorScene[]; timeline: Timeline }) {
  const playable = scenes.filter((s) => s.videoId);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [fading, setFading] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const voice = useRef<HTMLAudioElement>(null);
  const musicEl = useRef<HTMLAudioElement>(null);
  const advanced = useRef<string | null>(null);
  const scene = playable[Math.min(i, playable.length - 1)];
  const clip = scene ? clipFor(timeline, scene.id) : null;

  useEffect(() => {
    if (musicEl.current) musicEl.current.volume = (timeline.music?.volume ?? 0) / 100;
    if (voice.current) voice.current.volume = clip?.muteVoice ? 0 : timeline.voiceVolume / 100;
  }, [timeline.music?.volume, timeline.voiceVolume, clip?.muteVoice, i]);

  if (!scene || !clip) return <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">Make your scene videos first; the preview appears here.</p>;

  const end = scene.durationSec - clip.trimEnd;
  const next = () => {
    // timeupdate can fire more than once before the next clip mounts; advance only once per clip.
    if (advanced.current === scene.id) return;
    advanced.current = scene.id;
    if (i + 1 < playable.length) {
      const nextClip = clipFor(timeline, playable[i + 1].id);
      if (nextClip.transition !== "CUT") {
        setFading(true);
        setTimeout(() => setFading(false), nextClip.transition === "FADE" ? 600 : 300);
      }
      setI(i + 1);
    } else {
      setPlaying(false);
      musicEl.current?.pause();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-hidden rounded-lg border border-border bg-black">
        <video
          ref={video}
          key={scene.id}
          src={`/api/v1/assets/${scene.videoId}/file`}
          preload="auto"
          autoPlay={playing}
          className={cx("w-full transition-opacity duration-500", fading ? "opacity-0" : "opacity-100")}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = clip.trimStart;
          }}
          onPlay={() => {
            setPlaying(true);
            void voice.current?.play().catch(() => {});
            if (musicEl.current?.paused) void musicEl.current.play().catch(() => {});
          }}
          onPause={() => voice.current?.pause()}
          onTimeUpdate={(e) => {
            if (e.currentTarget.currentTime >= end) next();
          }}
          onEnded={next}
          controls
          aria-label={`Preview, scene ${i + 1}: ${scene.title}`}
        >
          {timeline.showSubtitles && scene.vtt && !clip.muteVoice && (
            <track kind="subtitles" srcLang="en" label="Subtitles" default src={`data:text/vtt;charset=utf-8,${encodeURIComponent(scene.vtt)}`} />
          )}
        </video>
        {clip.text && (
          <p className="pointer-events-none absolute inset-x-0 top-6 text-center text-2xl font-semibold text-white [text-shadow:0_2px_8px_rgba(0,0,0,0.8)]">{clip.text}</p>
        )}
      </div>
      {scene.voiceId && <audio ref={voice} key={`v-${scene.id}`} src={`/api/v1/assets/${scene.voiceId}/file`} preload="auto" />}
      {timeline.music && <audio ref={musicEl} src={`/api/v1/assets/${timeline.music.assetId}/file`} preload="auto" loop />}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <span>
          Scene {i + 1} of {playable.length}: {scene.title}
        </span>
        <button
          type="button"
          className="text-brand underline"
          onClick={() => {
            advanced.current = null;
            setI(0);
            setPlaying(true);
            if (musicEl.current) musicEl.current.currentTime = 0;
          }}
        >
          ▶ Play from the start
        </button>
        {playable.length < scenes.length && <span>({scenes.length - playable.length} scene(s) without video are skipped)</span>}
      </div>
    </div>
  );
}
