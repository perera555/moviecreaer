"use client";

import { useRef, useState } from "react";

export type PlayerClip = { id: string; title: string; voiceId?: string | null; vtt?: string | null };

/**
 * Plays the finished scene clips one after another (a preview, not an exported file), with each
 * scene's voice-over kept in sync and its subtitles. Files load from `${fileBase}${id}${fileSuffix}`:
 * the owner's asset API by default, or a share link's file route on the public watch page.
 */
export function MoviePlayer({ clips, fileBase = "/api/v1/assets/", fileSuffix = "/file" }: { clips: PlayerClip[]; fileBase?: string; fileSuffix?: string }) {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLVideoElement>(null);
  const voice = useRef<HTMLAudioElement>(null);
  if (clips.length === 0) return null;
  const clip = clips[Math.min(i, clips.length - 1)];
  const url = (id: string) => `${fileBase}${encodeURIComponent(id)}${fileSuffix}`;
  // The voice-over follows the video: play, pause and seek together.
  const sync = () => {
    const v = ref.current;
    const a = voice.current;
    if (!v || !a) return;
    if (Math.abs(a.currentTime - v.currentTime) > 0.3) a.currentTime = Math.min(v.currentTime, a.duration || v.currentTime);
    if (v.paused) a.pause();
    else void a.play().catch(() => {});
  };
  return (
    <div className="flex flex-col gap-2">
      <video
        ref={ref}
        key={clip.id}
        controls
        autoPlay={i > 0}
        preload="metadata"
        className="w-full rounded-lg border border-border bg-black"
        src={url(clip.id)}
        onPlay={sync}
        onPause={sync}
        onSeeked={sync}
        onEnded={() => setI((n) => (n + 1 < clips.length ? n + 1 : n))}
        aria-label={`Scene ${i + 1}: ${clip.title}`}
      >
        {clip.vtt && <track kind="subtitles" srcLang="en" label="Subtitles" default src={`data:text/vtt;charset=utf-8,${encodeURIComponent(clip.vtt)}`} />}
      </video>
      {clip.voiceId && <audio ref={voice} key={`a-${clip.id}`} preload="auto" src={url(clip.voiceId)} />}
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
