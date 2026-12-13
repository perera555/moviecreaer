import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";

/**
 * One-click provider records for the providers the owner chose (Runway for video, Claude for writing).
 * Facts come from the providers' official pages, checked 2026-12-12. Records are created NOT approved and
 * NOT active: the admin still adds the key, runs "Test connection", re-checks the terms and approves.
 */

type Preset = {
  provider: {
    key: string; name: string; kind: "VIDEO" | "LLM" | "VOICE"; website: string; docsUrl: string; termsUrl: string;
    commercialUse: "ALLOWED"; dataRetention: string; pricingNotes: string; notes: string;
  };
  models: {
    key: string; name: string; capabilities: string[]; maxDurationSec: number | null; resolutions: string[];
    aspectRatios: string[]; creditCost: number | null; costUnit: string | null;
  }[];
};

export const PRESETS: Record<string, Preset> = {
  runway: {
    provider: {
      key: "runway",
      name: "Runway Developer API",
      kind: "VIDEO",
      website: "https://dev.runwayml.com/",
      docsUrl: "https://docs.dev.runwayml.com/api/",
      termsUrl: "https://runway.com/terms-of-use",
      commercialUse: "ALLOWED",
      dataRetention:
        "Runway terms: inputs and outputs may be used by Runway to train and improve its models. Output URLs expire within 24â€“48 h (CINEFORGE stores the file immediately). Disclose this in the privacy notice before launch.",
      pricingNotes:
        "1 Runway credit = US$0.01. kling_4 (720p, no input video): 15.7 credits/s list (12.56 promo to 2026-11-30). gen4.5: 12 credits/s. Model credit costs below are set to Runway's own per-second credits as a starting point â€” set customer pricing in Phase 9.",
      notes:
        "Terms require â€œPowered by Runwayâ€ attribution in apps built on the API (shown on the project page). Photos of other people need that person's permission. Identity consistency across scenes is not guaranteed by the provider.",
    },
    models: [
      {
        key: "kling_4", name: "Kling 4 (via Runway) â€” photos as characters", capabilities: ["TEXT_TO_VIDEO", "IMAGE_TO_VIDEO"],
        maxDurationSec: 30, resolutions: ["720p", "1080p"], aspectRatios: ["16:9", "9:16", "1:1", "21:9"], creditCost: 16, costUnit: "second",
      },
      {
        key: "gen4.5", name: "Runway Gen-4.5 â€” bring a photo to life", capabilities: ["TEXT_TO_VIDEO", "IMAGE_TO_VIDEO"],
        maxDurationSec: 10, resolutions: ["720p"], aspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"], creditCost: 12, costUnit: "second",
      },
    ],
  },
  anthropic: {
    provider: {
      key: "anthropic",
      name: "Claude (Anthropic API)",
      kind: "LLM",
      website: "https://www.anthropic.com/api",
      docsUrl: "https://platform.claude.com/docs",
      termsUrl: "https://www.anthropic.com/legal/commercial-terms",
      commercialUse: "ALLOWED",
      dataRetention: "Re-check Anthropic's commercial terms and data-retention policy for your account before approval.",
      pricingNotes: "Claude Opus 5.5: US$4 per million input tokens, US$20 per million output tokens (Anthropic API list price). One movie plan with a few photos is a single request.",
      notes: "Used by the AI Creative Director to study the customer's photos and write the scene plan. Server-side only; key stored encrypted.",
    },
    models: [
      {
        key: "claude-opus-5-5", name: "Claude Opus 5.5", capabilities: ["LLM", "VISION"],
        maxDurationSec: null, resolutions: [], aspectRatios: [], creditCost: null, costUnit: "plan",
      },
    ],
  },
  elevenlabs: {
    provider: {
      key: "elevenlabs",
      name: "ElevenLabs (voice-over)",
      kind: "VOICE",
      website: "https://elevenlabs.io/",
      docsUrl: "https://elevenlabs.io/docs/api-reference/text-to-speech/convert",
      termsUrl: "https://elevenlabs.io/terms-of-use",
      commercialUse: "ALLOWED",
      dataRetention:
        "Re-check ElevenLabs' terms and privacy policy for your plan before approval (commercial use requires a paid plan; training opt-out is available on some plans). Requests are sent with default logging.",
      pricingNotes:
        "API list price (checked 2026-12-12): about US$0.08 per 1,000 characters for v4/v3/Multilingual v2 and US$0.04 per 1,000 for Flash. Credit costs below are per 1,000 characters as a starting point â€” adjust in Admin.",
      notes:
        "Voice cloning is OFF at launch (only ElevenLabs' ready-made voices are offered). Sinhala is listed for eleven_v4 only and Tamil for v4/v3/multilingual_v2 â€” confirm with a live test before advertising them.",
    },
    models: [
      {
        key: "eleven_v4", name: "ElevenLabs v4 â€” 90+ languages incl. Sinhala & Tamil", capabilities: ["TTS"],
        maxDurationSec: null, resolutions: [], aspectRatios: [], creditCost: 8, costUnit: "1k_chars",
      },
      {
        key: "eleven_flash_v2_5", name: "ElevenLabs Flash v2.5 â€” fast & cheaper", capabilities: ["TTS"],
        maxDurationSec: null, resolutions: [], aspectRatios: [], creditCost: 4, costUnit: "1k_chars",
      },
    ],
  },
};

export async function addPresetProvider(actorId: string, presetKey: string, meta: RequestMeta) {
  const preset = PRESETS[presetKey];
  if (!preset) return { ok: false as const, error: "Unknown preset" };
  if (await db.aIProvider.findUnique({ where: { key: preset.provider.key } })) {
    return { ok: false as const, error: `${preset.provider.name} is already in the list.` };
  }
  const p = await db.aIProvider.create({
    data: {
      ...preset.provider,
      status: "NOT_INTEGRATED",
      lastVerifiedAt: new Date(),
      models: { create: preset.models.map((m) => ({ ...m, styles: [], enabled: true, approved: false })) },
    },
  });
  await writeAudit({ ...meta, actorId, action: "provider.created", targetType: "AIProvider", targetId: p.id, metadata: { key: p.key, preset: presetKey } });
  return { ok: true as const, id: p.id };
}
