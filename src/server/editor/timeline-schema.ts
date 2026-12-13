import { z } from "zod";

/**
 * Timeline (Phase 10). Stored as JSON on the project. Scene order stays in Scene.position (one source
 * of truth); the timeline adds per-clip edits and the music track. Shared by the server (validation)
 * and the editor (client), so it imports nothing server-only.
 */

export const TRANSITIONS = ["CUT", "FADE", "DISSOLVE"] as const;
export type Transition = (typeof TRANSITIONS)[number];

export const clipSchema = z.object({
  sceneId: z.string().min(1).max(40),
  /** Seconds cut from the start / end of the generated clip. */
  trimStart: z.number().min(0).max(60).default(0),
  trimEnd: z.number().min(0).max(60).default(0),
  /** How this clip starts (from the previous clip). */
  transition: z.enum(TRANSITIONS).default("CUT"),
  /** Optional on-screen text (title card / caption) shown over the clip. */
  text: z.string().trim().max(120).default(""),
  muteVoice: z.boolean().default(false),
});

export const timelineSchema = z.object({
  version: z.literal(1).default(1),
  clips: z.array(clipSchema).max(100).default([]),
  music: z
    .object({ assetId: z.string().min(1).max(40), volume: z.number().int().min(0).max(100).default(30) })
    .nullable()
    .default(null),
  voiceVolume: z.number().int().min(0).max(100).default(100),
  showSubtitles: z.boolean().default(true),
});

export type Clip = z.infer<typeof clipSchema>;
export type Timeline = z.infer<typeof timelineSchema>;

export const EMPTY_TIMELINE: Timeline = { version: 1, clips: [], music: null, voiceVolume: 100, showSubtitles: true };

/** Reads stored JSON safely: anything invalid becomes an empty timeline instead of an error. */
export function parseTimeline(raw: unknown): Timeline {
  const r = timelineSchema.safeParse(raw ?? {});
  return r.success ? r.data : EMPTY_TIMELINE;
}

/** The clip settings for a scene (defaults when the scene has no edits yet). */
export function clipFor(t: Timeline, sceneId: string): Clip {
  return t.clips.find((c) => c.sceneId === sceneId) ?? { sceneId, trimStart: 0, trimEnd: 0, transition: "CUT", text: "", muteVoice: false };
}

/** Length of a clip on the timeline after trimming (never below 0.5 s). */
export function clipLength(durationSec: number, c: Pick<Clip, "trimStart" | "trimEnd">) {
  return Math.max(0.5, durationSec - c.trimStart - c.trimEnd);
}
