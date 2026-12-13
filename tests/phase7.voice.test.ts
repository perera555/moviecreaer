/**
 * Phase 7 unit tests: ElevenLabs request shapes (from the official API reference, no network call),
 * word timings from character alignment, and WebVTT subtitles.
 */
import { describe, expect, it } from "vitest";
import { buildSpeechBody, wordsFromAlignment } from "@/src/server/ai/adapters/elevenlabs";
import { subtitlesFromWords } from "@/src/server/ai/voice";

describe("ElevenLabs adapter", () => {
  it("builds the text-to-speech body", () => {
    expect(buildSpeechBody({ apiKey: "x", model: "eleven_v4", voiceId: "v1", text: "Hello", languageCode: "si" })).toEqual({
      text: "Hello",
      model_id: "eleven_v4",
      language_code: "si",
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 },
    });
  });

  it("omits language_code for multilingual_v2 (not supported there per the docs)", () => {
    const b = buildSpeechBody({ apiKey: "x", model: "eleven_multilingual_v2", voiceId: "v1", text: "Hi", languageCode: "ta" });
    expect(b).not.toHaveProperty("language_code");
  });

  it("turns character alignment into word timings", () => {
    const text = "Hi there.";
    const chars = [...text];
    const starts = chars.map((_, i) => i * 0.1);
    const ends = chars.map((_, i) => i * 0.1 + 0.1);
    expect(wordsFromAlignment({ characters: chars, character_start_times_seconds: starts, character_end_times_seconds: ends })).toEqual([
      { text: "Hi", start: 0, end: expect.closeTo(0.2) },
      { text: "there.", start: expect.closeTo(0.3), end: expect.closeTo(0.9) },
    ]);
    expect(wordsFromAlignment(null)).toEqual([]);
  });
});

describe("subtitles", () => {
  it("writes WebVTT cues, split at sentence ends, with an offset", () => {
    const vtt = subtitlesFromWords(
      [
        { text: "Welcome", start: 0, end: 0.5 },
        { text: "to", start: 0.5, end: 0.6 },
        { text: "Ella.", start: 0.6, end: 1.2 },
        { text: "Enjoy!", start: 1.5, end: 2 },
      ],
      10,
    );
    expect(vtt).toBe(["WEBVTT", "", "1", "00:00:10.000 --> 00:00:11.200", "Welcome to Ella.", "", "2", "00:00:11.500 --> 00:00:12.000", "Enjoy!", ""].join("\n"));
  });
});
