import "server-only";
import { elevenLabsAdapter } from "./adapters/elevenlabs";

/**
 * Voice-over adapter contract (Phase 7). Same rules as the video and writing adapters: server-only,
 * the decrypted key is passed per call and never stored or logged, and only adapters written against
 * official documentation are registered. Switch providers in Admin → AI providers.
 */

export type VoiceInfo = { id: string; name: string; labels: Record<string, string>; previewUrl: string | null };

export type SpeechRequest = {
  apiKey: string;
  model: string;
  voiceId: string;
  text: string;
  /** ISO 639-1, e.g. "en", "si", "ta". Optional; some models detect the language themselves. */
  languageCode?: string | null;
  speed?: number;
};

export type SpeechResult = {
  bytes: Uint8Array;
  mimeType: string;
  durationSec: number;
  /** Word timings in seconds, for subtitles. Empty if the provider gives none. */
  words: { text: string; start: number; end: number }[];
};

export interface VoiceAdapter {
  readonly key: string;
  testConnection(apiKey: string): Promise<{ ok: true; detail: string } | { ok: false; error: string }>;
  listVoices(apiKey: string): Promise<VoiceInfo[]>;
  speak(req: SpeechRequest): Promise<SpeechResult>;
}

const VOICE_ADAPTERS: VoiceAdapter[] = [elevenLabsAdapter];

export function getVoiceAdapter(providerKey: string): VoiceAdapter | null {
  return VOICE_ADAPTERS.find((a) => a.key === providerKey) ?? null;
}

export function registerVoiceAdapter(adapter: VoiceAdapter) {
  unregisterVoiceAdapter(adapter.key);
  VOICE_ADAPTERS.push(adapter);
}

export function unregisterVoiceAdapter(key: string) {
  const i = VOICE_ADAPTERS.findIndex((a) => a.key === key);
  if (i >= 0) VOICE_ADAPTERS.splice(i, 1);
}

/** Builds WebVTT subtitles from word timings: lines of up to ~7 words / 42 characters. */
export function subtitlesFromWords(words: SpeechResult["words"], offsetSec = 0): string {
  const cues: { start: number; end: number; text: string }[] = [];
  let line: typeof words = [];
  const flush = () => {
    if (!line.length) return;
    cues.push({ start: line[0].start + offsetSec, end: line[line.length - 1].end + offsetSec, text: line.map((w) => w.text).join(" ") });
    line = [];
  };
  for (const w of words) {
    const len = line.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
    if (line.length >= 7 || len > 42) flush();
    line.push(w);
    if (/[.!?]$/.test(w.text)) flush();
  }
  flush();
  const ts = (s: number) => {
    const ms = Math.max(0, Math.round(s * 1000));
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    const sec = Math.floor((ms % 60_000) / 1000);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
  };
  return ["WEBVTT", "", ...cues.flatMap((c, i) => [String(i + 1), `${ts(c.start)} --> ${ts(c.end)}`, c.text, ""])].join("\n");
}
