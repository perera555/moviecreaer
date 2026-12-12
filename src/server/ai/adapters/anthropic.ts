import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { LlmAdapter } from "../llm";

/**
 * Claude (Anthropic API) adapter for the AI Creative Director.
 *
 * Docs: https://platform.claude.com/docs  ·  Commercial terms: https://www.anthropic.com/legal/commercial-terms
 * - Official SDK (@anthropic-ai/sdk); the key comes from Admin → AI providers (encrypted), never from env/client.
 * - Structured outputs (output_config.format) so the scene plan is valid JSON, re-validated with zod.
 * - Vision: the customer's photos are sent as base64 images so Claude can describe the subject.
 * - Server-side refusal fallback is enabled ("default" routing) so a policy decline can be served by
 *   a fallback model instead of failing the plan.
 */

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // per-image limit for base64 images

function client(apiKey: string) {
  return new Anthropic({ apiKey, maxRetries: 2, timeout: 180_000 });
}

export const anthropicAdapter: LlmAdapter = {
  key: "anthropic",

  async testConnection(apiKey) {
    try {
      // Lists available models: proves the key works, generates nothing, costs nothing.
      const page = await client(apiKey).models.list({ limit: 20 });
      const ids = page.data.map((m) => m.id);
      return { ok: true, detail: `Connected to Anthropic. Models available to this key include: ${ids.slice(0, 6).join(", ") || "none listed"}.` };
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: "The Anthropic API key was rejected (401)." };
      if (e instanceof Anthropic.PermissionDeniedError) return { ok: false, error: "This key isn't allowed to list models (403)." };
      if (e instanceof Anthropic.APIError) return { ok: false, error: `Anthropic API error ${e.status ?? ""}: ${e.message}`.slice(0, 400) };
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  async structured({ apiKey, model, system, text, images, schema }) {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const img of images) {
      if (!IMAGE_TYPES.has(img.mimeType) || img.bytes.byteLength > MAX_IMAGE_BYTES) {
        content.push({ type: "text", text: `${img.label}: (photo could not be shown to the AI — unsupported format or larger than 5 MB)` });
        continue;
      }
      content.push({ type: "text", text: `${img.label}:` });
      content.push({
        type: "image",
        source: { type: "base64", media_type: img.mimeType as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data: Buffer.from(img.bytes).toString("base64") },
      });
    }
    content.push({ type: "text", text });

    const res = await client(apiKey).beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: zodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content }],
    });

    if (res.stop_reason === "refusal") throw new Error("The AI declined to plan this idea. Please rephrase it.");
    if (res.stop_reason === "max_tokens") throw new Error("The plan was too long. Try a shorter movie.");
    const out = res.content.find((b) => b.type === "text");
    if (!out || out.type !== "text") throw new Error("The AI returned no plan.");
    const data = schema.parse(JSON.parse(out.text));
    return { data, servedBy: res.model };
  },
};
