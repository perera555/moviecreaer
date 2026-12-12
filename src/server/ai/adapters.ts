import "server-only";
import { runwayAdapter } from "./adapters/runway";

/**
 * Provider adapter contract (Phase 4). One adapter per AI provider, keyed by AIProvider.key.
 *
 * Rules:
 * - Adapters run only on the server. The decrypted API key is passed in per call and never stored or logged.
 * - An adapter is registered here only after it has been written against the provider's official API docs.
 *   The provider becomes ACTIVE only after the admin connection test succeeds against the real API.
 * - Nothing is simulated: with no adapter registered, generation is unavailable and the UI says so.
 */

export type VideoRequest = {
  apiKey: string;
  model: string; // provider's model id (AIModel.key)
  prompt: string;
  aspectRatio: string;
  durationSec: number;
  /** Optional reference images (customer's own uploads), read from storage on the server. */
  images: { bytes: Uint8Array; mimeType: string }[];
  /**
   * How images are used. REFERENCE: generate a new scene featuring the person/product/place in the photos
   * (character/object reference). FIRST_FRAME: the photo is the opening frame and is brought to life.
   */
  imageMode: "REFERENCE" | "FIRST_FRAME";
};

/** What an adapter can do with a given model, shown to customers so limitations are never hidden. */
export type ModelSupport = {
  supported: boolean;
  referenceImages: number; // max photos usable as character/object references (0 = none)
  firstFrame: boolean;
  aspectRatios: string[];
  minDurationSec: number;
  maxDurationSec: number;
  /** Honest notes about limitations (e.g. identity is not guaranteed). */
  notes: string[];
};

export type JobPoll =
  | { state: "running"; progress?: number }
  | { state: "succeeded"; output: { url: string } | { bytes: Uint8Array; mimeType: string } }
  | { state: "failed"; error: string };

export interface VideoAdapter {
  /** Provider key this adapter serves (matches AIProvider.key). */
  readonly key: string;
  /** Cheapest real call that proves the key works (e.g. list models). Must not generate content. */
  testConnection(apiKey: string): Promise<{ ok: true; detail: string } | { ok: false; error: string }>;
  /** Starts a generation; returns the provider's job id. */
  submit(req: VideoRequest): Promise<{ providerJobId: string }>;
  /** Checks a running generation. */
  poll(apiKey: string, providerJobId: string): Promise<JobPoll>;
  /** Capabilities for a model key; unknown models are reported as unsupported (never guessed). */
  support(model: string): ModelSupport;
}

/**
 * Registered adapters (see AI-PROVIDER-INTEGRATION.md). Each is written against the provider's official
 * API docs. To add Google Veo (direct) or another provider: implement VideoAdapter in ./adapters/<name>.ts
 * and add it here. The admin chooses which provider/models are used in Admin → AI providers.
 */
const ADAPTERS: VideoAdapter[] = [runwayAdapter];

/** Registers an adapter (used by adapter modules and by tests with a stand-in adapter). */
export function registerVideoAdapter(adapter: VideoAdapter) {
  const i = ADAPTERS.findIndex((a) => a.key === adapter.key);
  if (i >= 0) ADAPTERS.splice(i, 1);
  ADAPTERS.push(adapter);
}

export function unregisterVideoAdapter(key: string) {
  const i = ADAPTERS.findIndex((a) => a.key === key);
  if (i >= 0) ADAPTERS.splice(i, 1);
}

export function getVideoAdapter(providerKey: string): VideoAdapter | null {
  return ADAPTERS.find((a) => a.key === providerKey) ?? null;
}

export function registeredAdapterKeys(): string[] {
  return ADAPTERS.map((a) => a.key);
}
