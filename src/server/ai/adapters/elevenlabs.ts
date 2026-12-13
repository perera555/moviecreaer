import "server-only";
import type { VoiceAdapter, VoiceInfo, SpeechRequest, SpeechResult } from "../voice";

/**
 * ElevenLabs text-to-speech adapter (Phase 7), written against the official API reference
 * (checked 2026-12-12):
 *   POST /v1/text-to-speech/{voice_id}/with-timestamps  → { audio_base64, alignment{characters, character_start_times_seconds, character_end_times_seconds} }
 *   GET  /v2/voices                                    → { voices[{voice_id,name,category,labels,preview_url}], has_more, next_page_token }
 *   GET  /v1/user/subscription                         → { tier, character_count, character_limit, status } (free; used to test the key)
 * Auth header: `xi-api-key`. The key is passed per call and never stored or logged here.
 */

const BASE = "https://api.elevenlabs.io";
const TIMEOUT_MS = 120_000;

/** Max characters per request, from the official models page. */
export const ELEVENLABS_CHAR_LIMITS: Record<string, number> = {
  eleven_v4: 100_000,
  eleven_v4_turbo: 100_000,
  eleven_v3: 5_000,
  eleven_multilingual_v2: 10_000,
  eleven_flash_v2_5: 40_000,
};

async function call(apiKey: string, path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "xi-api-key": apiKey, Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let detail = body.slice(0, 300);
    try {
      const j = JSON.parse(body) as { detail?: { message?: string } | string };
      detail = typeof j.detail === "string" ? j.detail : (j.detail?.message ?? detail);
    } catch {
      /* not JSON */
    }
    throw new Error(res.status === 401 ? "ElevenLabs rejected the API key (401)." : `ElevenLabs error ${res.status}: ${detail}`);
  }
  return res.json() as Promise<unknown>;
}

/** Request body for one speech request (exported for tests; no network). */
export function buildSpeechBody(req: SpeechRequest) {
  return {
    text: req.text,
    model_id: req.model,
    ...(req.languageCode && req.model !== "eleven_multilingual_v2" ? { language_code: req.languageCode } : {}),
    voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: req.speed ?? 1 },
  };
}

type Alignment = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };

/** Turns character timings into word timings (used to build subtitles). */
export function wordsFromAlignment(a: Alignment | null | undefined): SpeechResult["words"] {
  if (!a) return [];
  const words: SpeechResult["words"] = [];
  let cur = "";
  let start = 0;
  let end = 0;
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) words.push({ text: cur, start, end });
      cur = "";
      return;
    }
    if (!cur) start = a.character_start_times_seconds[i] ?? end;
    cur += ch;
    end = a.character_end_times_seconds[i] ?? start;
  });
  if (cur) words.push({ text: cur, start, end });
  return words;
}

export const elevenLabsAdapter: VoiceAdapter = {
  key: "elevenlabs",

  async testConnection(apiKey) {
    try {
      const s = (await call(apiKey, "/v1/user/subscription")) as { tier?: string; character_count?: number; character_limit?: number; status?: string };
      return { ok: true, detail: `Plan ${s.tier ?? "?"} (${s.status ?? "?"}): ${s.character_count ?? 0} of ${s.character_limit ?? 0} characters used this period.` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Connection failed" };
    }
  },

  async listVoices(apiKey) {
    const out: VoiceInfo[] = [];
    let token: string | null = null;
    for (let page = 0; page < 5; page++) {
      const q = new URLSearchParams({ page_size: "100", include_total_count: "false" });
      if (token) q.set("next_page_token", token);
      const r = (await call(apiKey, `/v2/voices?${q}`)) as {
        voices: { voice_id: string; name?: string; category?: string; labels?: Record<string, string>; preview_url?: string | null }[];
        has_more: boolean;
        next_page_token?: string | null;
      };
      for (const v of r.voices) {
        // Cloned voices are off at launch (consent and misuse risk).
        if (v.category === "cloned" || v.category === "professional") continue;
        out.push({ id: v.voice_id, name: v.name ?? v.voice_id, labels: v.labels ?? {}, previewUrl: v.preview_url ?? null });
      }
      if (!r.has_more || !r.next_page_token) break;
      token = r.next_page_token;
    }
    return out;
  },

  async speak(req) {
    const limit = ELEVENLABS_CHAR_LIMITS[req.model];
    if (limit && req.text.length > limit) throw new Error(`Text is too long for ${req.model} (max ${limit} characters).`);
    const r = (await call(req.apiKey, `/v1/text-to-speech/${encodeURIComponent(req.voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
      method: "POST",
      body: JSON.stringify(buildSpeechBody(req)),
    })) as { audio_base64: string; alignment?: Alignment | null; normalized_alignment?: Alignment | null };
    const bytes = Uint8Array.from(Buffer.from(r.audio_base64, "base64"));
    const words = wordsFromAlignment(r.alignment ?? r.normalized_alignment);
    return { bytes, mimeType: "audio/mpeg", durationSec: words.at(-1)?.end ?? 0, words };
  },
};
