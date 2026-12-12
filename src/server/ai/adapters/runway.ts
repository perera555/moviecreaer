import "server-only";
import type { JobPoll, ModelSupport, VideoAdapter, VideoRequest } from "../adapters";

/**
 * Runway Developer API adapter.
 *
 * Written against the official docs (checked 2026-12-12):
 *   API reference  https://docs.dev.runwayml.com/api/
 *   Inputs/limits  https://docs.dev.runwayml.com/assets/inputs
 *   Pricing        https://docs.dev.runwayml.com/guides/pricing   (1 Runway credit = US$0.01)
 *   Terms          https://runway.com/terms-of-use  (outputs: commercial use not restricted; "Powered by Runway"
 *                  attribution required for apps built on the API; inputs/outputs may be used to train models)
 *
 * Only models whose request shape was verified in the docs are supported. Any other model key is refused
 * with a clear message instead of guessing a request body.
 */

const BASE = "https://api.dev.runwayml.com";
const VERSION = "2024-11-06";
const DATA_URI_MAX = 5 * 1024 * 1024; // Runway limit for an encoded data URI
const IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

type Spec = ModelSupport & {
  /** Runway `ratio` value per CINEFORGE aspect ratio. */
  ratios: Record<string, string>;
  /** Ratios allowed for text-only generation (if different). */
  textRatios?: Record<string, string>;
};

const SPECS: Record<string, Spec> = {
  // Kling 4 via Runway: up to 10 reference images of characters, objects or styles → new scenes featuring them.
  kling_4: {
    supported: true,
    referenceImages: 10,
    firstFrame: true,
    ratios: { "16:9": "1280:720", "9:16": "720:1280", "1:1": "940:940", "21:9": "1460:624" },
    aspectRatios: ["16:9", "9:16", "1:1", "21:9"],
    minDurationSec: 3,
    maxDurationSec: 30,
    notes: [
      "Uses your photos as character/object references to create new scenes.",
      "The person's look is guided by the photo, but an exact likeness in every scene is not guaranteed by the provider.",
    ],
  },
  // Gen-4.5: image-to-video from a first frame (the photo itself comes to life), or text-to-video.
  "gen4.5": {
    supported: true,
    referenceImages: 0,
    firstFrame: true,
    ratios: { "16:9": "1280:720", "9:16": "720:1280", "1:1": "960:960", "4:3": "1104:832", "3:4": "832:1104", "21:9": "1584:672" },
    textRatios: { "16:9": "1280:720", "9:16": "720:1280" },
    aspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    minDurationSec: 2,
    maxDurationSec: 10,
    notes: [
      "Starts from your photo and animates it with new motion and camera movement.",
      "It cannot place a person into a completely different location; use Kling 4 for that.",
    ],
  },
};

const UNSUPPORTED: ModelSupport = {
  supported: false,
  referenceImages: 0,
  firstFrame: false,
  aspectRatios: [],
  minDurationSec: 0,
  maxDurationSec: 0,
  notes: ["This model isn't supported by the CINEFORGE Runway adapter yet."],
};

function headers(apiKey: string, json = true): HeadersInit {
  return {
    Authorization: `Bearer ${apiKey}`,
    "X-Runway-Version": VERSION,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

/** Reads Runway's error body without ever echoing request data (which contains the key in headers only). */
async function apiError(res: Response, what: string) {
  let detail = "";
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    detail = body.error ?? body.message ?? "";
  } catch {
    /* not JSON */
  }
  if (res.status === 401) return new Error(`${what}: the Runway API key was rejected (401).`);
  if (res.status === 429) return new Error(`${what}: Runway is rate-limiting requests (429). It will be retried.`);
  return new Error(`${what} failed (${res.status})${detail ? `: ${detail.slice(0, 300)}` : ""}`);
}

async function call(apiKey: string, path: string, init: RequestInit & { what: string }) {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: headers(apiKey, init.method === "POST"), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw await apiError(res, init.what);
  return res.json() as Promise<unknown>;
}

/** Small images go inline as a data URI; larger ones use Runway's ephemeral upload. */
async function imageUri(apiKey: string, img: { bytes: Uint8Array; mimeType: string }, i: number): Promise<string> {
  const mime = img.mimeType === "image/jpg" ? "image/jpeg" : img.mimeType;
  if (!IMAGE_TYPES.has(mime)) throw new Error("Runway accepts JPEG, PNG or WebP photos only. Please upload the photo in one of those formats.");
  const dataUri = `data:${mime};base64,${Buffer.from(img.bytes).toString("base64")}`;
  if (dataUri.length <= DATA_URI_MAX) return dataUri;

  const ext = mime.split("/")[1];
  const up = (await call(apiKey, "/v1/uploads", {
    method: "POST",
    what: "Uploading a photo to Runway",
    body: JSON.stringify({ filename: `reference-${i + 1}.${ext}`, type: "ephemeral" }),
  })) as { uploadUrl: string; fields: Record<string, string>; runwayUri: string };
  const form = new FormData();
  for (const [k, v] of Object.entries(up.fields)) form.append(k, v);
  form.append("file", new Blob([img.bytes as BlobPart], { type: mime }), `reference-${i + 1}.${ext}`);
  const res = await fetch(up.uploadUrl, { method: "POST", body: form, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Uploading a photo to Runway failed (${res.status})`);
  return up.runwayUri;
}

export function buildRunwayBody(req: VideoRequest, uris: string[]) {
  const spec = SPECS[req.model];
  if (!spec) throw new Error(UNSUPPORTED.notes[0]);
  const duration = Math.max(spec.minDurationSec, Math.min(spec.maxDurationSec, Math.round(req.durationSec)));
  const promptText = req.prompt.slice(0, req.model === "gen4.5" ? 1000 : 26000);

  if (uris.length === 0) {
    const ratio = (spec.textRatios ?? spec.ratios)[req.aspectRatio];
    if (!ratio) throw new Error(`${req.model} can't make a ${req.aspectRatio} video without a photo.`);
    return { path: "/v1/text_to_video", body: { model: req.model, promptText, ratio, duration } };
  }
  const ratio = spec.ratios[req.aspectRatio];
  if (!ratio) throw new Error(`${req.model} doesn't support the ${req.aspectRatio} screen shape.`);

  if (req.imageMode === "REFERENCE") {
    if (spec.referenceImages === 0) throw new Error(`${req.model} can't use photos as character references. Choose a model that can (e.g. Kling 4).`);
    // New scene featuring the subject(s): text-to-video guided by reference images.
    return {
      path: "/v1/text_to_video",
      body: { model: req.model, promptText, ratio, duration, references: uris.slice(0, spec.referenceImages).map((uri) => ({ uri })) },
    };
  }
  // FIRST_FRAME: the first photo opens the shot; extra photos (if the model allows) act as references.
  const body: Record<string, unknown> = { model: req.model, promptText, ratio, duration };
  if (req.model === "gen4.5") body.promptImage = [{ uri: uris[0], position: "first" }];
  else body.promptImage = uris[0];
  if (spec.referenceImages > 0 && uris.length > 1) body.references = uris.slice(1, spec.referenceImages).map((uri) => ({ uri }));
  return { path: "/v1/image_to_video", body };
}

export const runwayAdapter: VideoAdapter = {
  key: "runway",

  support(model) {
    const s = SPECS[model];
    if (!s) return UNSUPPORTED;
    return {
      supported: s.supported, referenceImages: s.referenceImages, firstFrame: s.firstFrame, aspectRatios: s.aspectRatios,
      minDurationSec: s.minDurationSec, maxDurationSec: s.maxDurationSec, notes: s.notes,
    };
  },

  async testConnection(apiKey) {
    try {
      // Reads the organisation's credit balance. Generates nothing and costs nothing.
      const org = (await call(apiKey, "/v1/organization", { method: "GET", what: "Connection test" })) as { creditBalance?: number };
      return { ok: true, detail: `Connected to Runway. Credit balance: ${org.creditBalance ?? "unknown"} Runway credits (US$0.01 each).` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  async submit(req) {
    const uris = await Promise.all(req.images.map((img, i) => imageUri(req.apiKey, img, i)));
    const { path, body } = buildRunwayBody(req, uris);
    const res = (await call(req.apiKey, path, { method: "POST", what: "Starting the video", body: JSON.stringify(body) })) as { id?: string };
    if (!res.id) throw new Error("Runway did not return a task id");
    return { providerJobId: res.id };
  },

  async poll(apiKey, providerJobId): Promise<JobPoll> {
    const t = (await call(apiKey, `/v1/tasks/${encodeURIComponent(providerJobId)}`, { method: "GET", what: "Checking the video" })) as {
      status: string;
      progress?: number;
      output?: string[];
      failure?: string;
      failureCode?: string;
    };
    switch (t.status) {
      case "SUCCEEDED":
        if (!t.output?.[0]) return { state: "failed", error: "Runway finished but returned no video." };
        // Output URLs expire within 24–48 h, so the worker downloads and stores the file immediately.
        return { state: "succeeded", output: { url: t.output[0] } };
      case "FAILED":
        return { state: "failed", error: `Runway could not make this video${t.failure ? `: ${t.failure}` : ""}${t.failureCode ? ` (${t.failureCode})` : ""}` };
      case "CANCELLED":
        return { state: "failed", error: "The video was cancelled at Runway." };
      default: // PENDING, THROTTLED, RUNNING
        return { state: "running", progress: typeof t.progress === "number" ? Math.round(t.progress * 100) : undefined };
    }
  },
};
