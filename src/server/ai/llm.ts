import "server-only";
import type { z } from "zod";
import { anthropicAdapter } from "./adapters/anthropic";

/**
 * Writing / vision AI adapter contract (Creative Director, Phase 5). Same rules as video adapters:
 * server-only, the decrypted key is passed per call and never stored or logged, and only adapters
 * written against official docs are registered. Switch providers in Admin → AI providers.
 */

export type LlmImage = { bytes: Uint8Array; mimeType: string; label: string };

export type StructuredRequest<T extends z.ZodType> = {
  apiKey: string;
  model: string;
  system: string;
  text: string;
  images: LlmImage[];
  schema: T;
};

export interface LlmAdapter {
  readonly key: string;
  testConnection(apiKey: string): Promise<{ ok: true; detail: string } | { ok: false; error: string }>;
  /** One request that returns JSON matching `schema` (validated before it is returned). */
  structured<T extends z.ZodType>(req: StructuredRequest<T>): Promise<{ data: z.infer<T>; servedBy: string }>;
}

const LLM_ADAPTERS: LlmAdapter[] = [anthropicAdapter];

export function getLlmAdapter(providerKey: string): LlmAdapter | null {
  return LLM_ADAPTERS.find((a) => a.key === providerKey) ?? null;
}

export function registerLlmAdapter(adapter: LlmAdapter) {
  const i = LLM_ADAPTERS.findIndex((a) => a.key === adapter.key);
  if (i >= 0) LLM_ADAPTERS.splice(i, 1);
  LLM_ADAPTERS.push(adapter);
}

export function unregisterLlmAdapter(key: string) {
  const i = LLM_ADAPTERS.findIndex((a) => a.key === key);
  if (i >= 0) LLM_ADAPTERS.splice(i, 1);
}
