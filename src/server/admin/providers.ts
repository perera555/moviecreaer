import { z } from "zod";
import { db } from "../db";
import { env } from "../env";
import { decrypt, encrypt } from "../crypto";
import { getVideoAdapter } from "../ai/adapters";
import { getLlmAdapter } from "../ai/llm";
import { getVoiceAdapter } from "../ai/voice";
import { writeAudit, type RequestMeta } from "../audit";
import { VISUAL_STYLES, ASPECT_RATIOS } from "../projects/styles";

/**
 * AI provider & model registry. This is a governance record, not an integration: registering a
 * provider does not make it usable. Status becomes ACTIVE only when its adapter passes a live connection test.
 * API keys are encrypted at rest and are write-only from the admin UI (never read back).
 */

const url = z.union([z.url().max(300), z.literal("")]).transform((v) => v || null);
const text = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);

export const providerSchema = z.object({
  key: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/, "Lower-case letters, digits and dashes only"),
  name: z.string().trim().min(1, "Name is required").max(80),
  kind: z.enum(["VIDEO", "IMAGE", "VOICE", "MUSIC", "LLM"]),
  website: url,
  docsUrl: url,
  termsUrl: url,
  status: z.enum(["NOT_INTEGRATED", "TESTING", "ACTIVE", "DISABLED"]),
  commercialUse: z.enum(["UNKNOWN", "ALLOWED", "RESTRICTED", "PROHIBITED"]),
  dataRetention: text(1000),
  pricingNotes: text(2000),
  regions: text(500),
  notes: text(4000),
  verified: z.boolean().default(false), // "I verified these details against official docs today"
});

export const CAPABILITIES = ["TEXT_TO_VIDEO", "IMAGE_TO_VIDEO", "VIDEO_TO_VIDEO", "TEXT_TO_IMAGE", "IMAGE_EDIT", "TTS", "VOICE_CLONE", "MUSIC", "SFX", "LLM", "VISION"] as const;
export const RESOLUTIONS = ["480p", "720p", "1080p", "4K"] as const;

export const modelSchema = z.object({
  key: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  capabilities: z.array(z.enum(CAPABILITIES)).min(1, "Select at least one capability"),
  styles: z.array(z.enum(VISUAL_STYLES)),
  maxDurationSec: z.coerce.number().int().min(1).max(3600).nullable().optional(),
  resolutions: z.array(z.enum(RESOLUTIONS)),
  aspectRatios: z.array(z.enum(ASPECT_RATIOS)),
  creditCost: z.coerce.number().int().min(0).max(1_000_000).nullable().optional(),
  costUnit: text(30),
  enabled: z.boolean(),
  approved: z.boolean(),
});

type Errors = Record<string, string>;
function errs(e: z.ZodError): Errors {
  const out: Errors = {};
  for (const i of e.issues) out[String(i.path[0] ?? "form")] ??= i.message;
  return out;
}

/** Rule applied everywhere a model is selected for real generation. */
export function isUsable(p: { approved: boolean; status: string; commercialUse: string }, m: { approved: boolean; enabled: boolean }) {
  return p.approved && p.status === "ACTIVE" && p.commercialUse === "ALLOWED" && m.approved && m.enabled;
}

export async function listUsableModels(kind?: "VIDEO" | "IMAGE" | "VOICE" | "MUSIC" | "LLM") {
  const models = await db.aIModel.findMany({
    where: {
      enabled: true,
      approved: true,
      provider: { approved: true, status: "ACTIVE", commercialUse: "ALLOWED", ...(kind ? { kind } : {}) },
    },
    include: { provider: { select: { key: true, name: true, kind: true } } },
  });
  return models;
}

/** Safe projection: never includes the encrypted key. */
const providerSelect = {
  id: true, key: true, name: true, kind: true, website: true, docsUrl: true, termsUrl: true, status: true, commercialUse: true,
  dataRetention: true, pricingNotes: true, regions: true, notes: true, apiKeyLast4: true, approved: true, approvedAt: true,
  approvedById: true, lastVerifiedAt: true, createdAt: true, updatedAt: true,
} as const;

export function listProviders() {
  return db.aIProvider.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }], select: { ...providerSelect, _count: { select: { models: true } } } });
}

export function getProvider(id: string) {
  return db.aIProvider.findUnique({ where: { id }, select: { ...providerSelect, models: { orderBy: { name: "asc" } } } });
}

export async function createProvider(actorId: string, input: unknown, meta: RequestMeta) {
  const parsed = providerSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, errors: errs(parsed.error) };
  const { verified, ...data } = parsed.data;
  if (data.status === "ACTIVE") return { ok: false as const, errors: { status: "A provider becomes ACTIVE only by passing “Test connection” against the real API" } };
  if (await db.aIProvider.findUnique({ where: { key: data.key } })) return { ok: false as const, errors: { key: "That key is already used" } };
  const p = await db.aIProvider.create({ data: { ...data, lastVerifiedAt: verified ? new Date() : null } });
  await writeAudit({ ...meta, actorId, action: "provider.created", targetType: "AIProvider", targetId: p.id, metadata: { key: p.key } });
  return { ok: true as const, id: p.id };
}

export async function updateProvider(actorId: string, id: string, input: unknown, meta: RequestMeta) {
  const existing = await db.aIProvider.findUnique({ where: { id } });
  if (!existing) return { ok: false as const, errors: { form: "Provider not found" } };
  const parsed = providerSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, errors: errs(parsed.error) };
  const { verified, ...data } = parsed.data;
  // ACTIVE is set only by a successful live connection test.
  if (data.status === "ACTIVE" && existing.status !== "ACTIVE") {
    return { ok: false as const, errors: { status: "A provider becomes ACTIVE only by passing “Test connection” against the real API" } };
  }
  if (data.key !== existing.key && (await db.aIProvider.findUnique({ where: { key: data.key } }))) {
    return { ok: false as const, errors: { key: "That key is already used" } };
  }
  // Losing commercial permission also withdraws approval.
  const withdraw = existing.approved && data.commercialUse !== "ALLOWED";
  await db.aIProvider.update({
    where: { id },
    data: { ...data, ...(verified ? { lastVerifiedAt: new Date() } : {}), ...(withdraw ? { approved: false, approvedAt: null, approvedById: null } : {}) },
  });
  await writeAudit({ ...meta, actorId, action: "provider.updated", targetType: "AIProvider", targetId: id, metadata: { withdrewApproval: withdraw } });
  return { ok: true as const };
}

/** Approval requires confirmed commercial use and a verification date. */
export async function setProviderApproval(actorId: string, id: string, approve: boolean, meta: RequestMeta) {
  const p = await db.aIProvider.findUnique({ where: { id } });
  if (!p) return { ok: false as const, error: "Provider not found" };
  if (approve) {
    if (p.commercialUse !== "ALLOWED") return { ok: false as const, error: "Commercial use must be confirmed as ALLOWED before approval" };
    if (!p.lastVerifiedAt) return { ok: false as const, error: "Verify the provider's terms, pricing and limits against official docs first" };
    if (!p.termsUrl) return { ok: false as const, error: "Record the provider's terms/licence URL first" };
  }
  await db.aIProvider.update({
    where: { id },
    data: approve ? { approved: true, approvedAt: new Date(), approvedById: actorId } : { approved: false, approvedAt: null, approvedById: null },
  });
  await writeAudit({ ...meta, actorId, action: approve ? "provider.approved" : "provider.unapproved", targetType: "AIProvider", targetId: id });
  return { ok: true as const };
}

/** Stores (or clears) the provider API key, encrypted. The plain key is never returned or logged. */
export async function setProviderApiKey(actorId: string, id: string, apiKey: string, meta: RequestMeta) {
  const key = apiKey.trim();
  if (key && (key.length < 8 || key.length > 500)) return { ok: false as const, error: "That doesn't look like a valid API key" };
  const res = await db.aIProvider.updateMany({
    where: { id },
    data: key ? { apiKeyEnc: encrypt(key, env().ENCRYPTION_KEY), apiKeyLast4: key.slice(-4) } : { apiKeyEnc: null, apiKeyLast4: null },
  });
  if (res.count !== 1) return { ok: false as const, error: "Provider not found" };
  await writeAudit({ ...meta, actorId, action: key ? "provider.api_key.set" : "provider.api_key.cleared", targetType: "AIProvider", targetId: id });
  return { ok: true as const };
}

/** The adapter that can test this provider, if one is installed (video or writing AI). */
export function adapterFor(p: { key: string; kind: string }) {
  if (p.kind === "VIDEO") return getVideoAdapter(p.key);
  if (p.kind === "LLM") return getLlmAdapter(p.key);
  if (p.kind === "VOICE") return getVoiceAdapter(p.key);
  return null;
}

/**
 * Connection test against the real provider API (a free call such as "list models" / "read balance";
 * nothing is generated). Success makes the provider ACTIVE; failure moves it back to TESTING.
 * Customers still can't use it until it is also approved for commercial use and has approved models.
 */
export async function testProviderConnection(actorId: string, id: string, meta: RequestMeta) {
  const p = await db.aIProvider.findUnique({ where: { id }, select: { key: true, kind: true, apiKeyEnc: true, status: true } });
  if (!p) return { ok: false as const, message: "Provider not found" };
  if (!p.apiKeyEnc) return { ok: false as const, message: "No API key stored. Add a key first." };
  const adapter = adapterFor(p);
  if (!adapter) {
    await writeAudit({ ...meta, actorId, action: "provider.connection_test", targetType: "AIProvider", targetId: id, metadata: { result: "no_adapter" } });
    return { ok: false as const, message: `No adapter is installed for "${p.key}" (${p.kind}). Installed: video → runway; writing → anthropic; voice → elevenlabs. Nothing was sent.` };
  }
  const r = await adapter.testConnection(decrypt(p.apiKeyEnc, env().ENCRYPTION_KEY));
  if (r.ok) {
    if (p.status !== "DISABLED") await db.aIProvider.update({ where: { id }, data: { status: "ACTIVE" } });
  } else if (p.status === "ACTIVE") {
    await db.aIProvider.update({ where: { id }, data: { status: "TESTING" } });
  }
  await writeAudit({ ...meta, actorId, action: "provider.connection_test", targetType: "AIProvider", targetId: id, metadata: { result: r.ok ? "ok" : "failed" } });
  if (!r.ok) return { ok: false as const, message: r.error };
  return {
    ok: true as const,
    message: p.status === "DISABLED" ? `${r.detail} (Provider is DISABLED, so it stays off.)` : `${r.detail} Status is now ACTIVE.`,
  };
}

export async function deleteProvider(actorId: string, id: string, meta: RequestMeta) {
  const p = await db.aIProvider.findUnique({ where: { id } });
  if (!p) return { ok: false as const, error: "Provider not found" };
  if (p.status === "ACTIVE") return { ok: false as const, error: "Disable an active provider before deleting it" };
  await db.aIProvider.delete({ where: { id } });
  await writeAudit({ ...meta, actorId, action: "provider.deleted", targetType: "AIProvider", targetId: id, metadata: { key: p.key } });
  return { ok: true as const };
}

export async function upsertModel(actorId: string, providerId: string, modelId: string | null, input: unknown, meta: RequestMeta) {
  const parsed = modelSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, errors: errs(parsed.error) };
  const provider = await db.aIProvider.findUnique({ where: { id: providerId } });
  if (!provider) return { ok: false as const, errors: { form: "Provider not found" } };
  const data = { ...parsed.data, maxDurationSec: parsed.data.maxDurationSec ?? null, creditCost: parsed.data.creditCost ?? null };
  if (data.approved && !provider.approved) return { ok: false as const, errors: { approved: "Approve the provider before approving its models" } };
  const clash = await db.aIModel.findFirst({ where: { providerId, key: data.key, ...(modelId ? { id: { not: modelId } } : {}) } });
  if (clash) return { ok: false as const, errors: { key: "This provider already has a model with that key" } };
  const m = modelId
    ? await db.aIModel.update({ where: { id: modelId, providerId }, data })
    : await db.aIModel.create({ data: { ...data, providerId } });
  await writeAudit({ ...meta, actorId, action: modelId ? "provider.model.updated" : "provider.model.created", targetType: "AIModel", targetId: m.id, metadata: { providerId, key: m.key } });
  return { ok: true as const, id: m.id };
}

export async function deleteModel(actorId: string, providerId: string, modelId: string, meta: RequestMeta) {
  const res = await db.aIModel.deleteMany({ where: { id: modelId, providerId } });
  if (res.count !== 1) return { ok: false as const, error: "Model not found" };
  await writeAudit({ ...meta, actorId, action: "provider.model.deleted", targetType: "AIModel", targetId: modelId });
  return { ok: true as const };
}
