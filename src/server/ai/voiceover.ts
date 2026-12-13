import "server-only";
import { db } from "../db";
import { env } from "../env";
import { decrypt } from "../crypto";
import { writeAudit, type RequestMeta } from "../audit";
import { hasPermission } from "../rbac/permissions";
import { getSettings } from "../settings/service";
import { streamToStorage } from "../assets/service";
import { applyCredit, getBalance, InsufficientCredits } from "../billing/credits";
import { getVoiceAdapter, subtitlesFromWords, type VoiceInfo } from "./voice";

/**
 * Voice-over (Phase 7). Each scene's narration line becomes a spoken MP3 (an AUDIO asset in the media
 * library) plus WebVTT subtitles from the provider's word timings. Customers see the credit cost and
 * confirm it before anything is sent; failed scenes are refunded.
 */

export const VOICE_LANGUAGES = [
  { code: "en", name: "English" },
  { code: "si", name: "Sinhala (සිංහල)" },
  { code: "ta", name: "Tamil (தமிழ்)" },
  { code: "hi", name: "Hindi" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "ja", name: "Japanese" },
  { code: "zh", name: "Chinese" },
  { code: "ar", name: "Arabic" },
] as const;

export async function usableVoiceModels() {
  const models = await db.aIModel.findMany({
    where: {
      enabled: true,
      approved: true,
      capabilities: { has: "TTS" },
      provider: { approved: true, status: "ACTIVE", commercialUse: "ALLOWED", kind: "VOICE", apiKeyEnc: { not: null } },
    },
    include: { provider: true },
    orderBy: { name: "asc" },
  });
  return models.filter((m) => getVoiceAdapter(m.provider.key));
}

/** Credits for `chars` characters with a model (per 1,000 characters, rounded up; flat otherwise). */
export function voiceCredits(model: { creditCost: number | null; costUnit: string | null }, chars: number): number | null {
  if (model.creditCost == null) return null;
  if (/1k_chars/.test(model.costUnit ?? "")) return Math.max(1, Math.ceil((chars / 1000) * model.creditCost));
  return model.creditCost;
}

export type VoiceAvailability = { ok: true } | { ok: false; reason: string };

export async function voiceAvailability(userId: string): Promise<VoiceAvailability> {
  if (!(await usableVoiceModels()).length) return { ok: false, reason: "Voice-over isn't connected yet. The administrator needs to connect and approve a voice service." };
  if (!(await hasPermission(userId, "admin.access"))) {
    const s = await getSettings();
    if (!s.customerGenerationEnabled) return { ok: false, reason: "Voice-over isn't open to customers yet. It will open with paid plans." };
  }
  return { ok: true };
}

// Voice lists change rarely; keep them for 10 minutes per model so the page doesn't call the API each view.
const voiceCache = new Map<string, { at: number; voices: VoiceInfo[] }>();

export async function listVoices(modelId: string): Promise<VoiceInfo[]> {
  const model = (await usableVoiceModels()).find((m) => m.id === modelId);
  if (!model) return [];
  const hit = voiceCache.get(model.provider.id);
  if (hit && Date.now() - hit.at < 600_000) return hit.voices;
  const adapter = getVoiceAdapter(model.provider.key)!;
  const voices = await adapter.listVoices(decrypt(model.provider.apiKeyEnc!, env().ENCRYPTION_KEY));
  voiceCache.set(model.provider.id, { at: Date.now(), voices });
  return voices;
}

export function clearVoiceCache() {
  voiceCache.clear();
}

/** Scenes that would get a voice-over: with narration, and (for "missing") without an up-to-date one. */
async function targetScenes(projectId: string, only: string | "missing") {
  const scenes = await db.scene.findMany({ where: { projectId }, orderBy: { position: "asc" } });
  return scenes.filter((s) => s.narration?.trim() && (only === "missing" ? !s.voiceAssetId || s.voiceText !== s.narration : s.id === only));
}

export async function quoteVoiceover(userId: string, projectId: string, modelId: string, only: string | "missing" = "missing") {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null }, select: { id: true } });
  const model = (await usableVoiceModels()).find((m) => m.id === modelId);
  if (!project || !model) return null;
  const scenes = await targetScenes(projectId, only);
  const chars = scenes.reduce((n, s) => n + s.narration!.trim().length, 0);
  return { scenes: scenes.length, chars, credits: voiceCredits(model, chars) };
}

export type VoiceResult = { ok: true; made: number; failed: number } | { ok: false; error: string };

export async function makeVoiceover(
  userId: string,
  projectId: string,
  input: { modelId: string; voiceId: string; language: string | null; only?: string | "missing" },
  meta: RequestMeta,
): Promise<VoiceResult> {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null } });
  if (!project) return { ok: false, error: "Project not found" };
  const avail = await voiceAvailability(userId);
  if (!avail.ok) return { ok: false, error: avail.reason };
  const model = (await usableVoiceModels()).find((m) => m.id === input.modelId);
  if (!model) return { ok: false, error: "Choose a voice service." };
  const voices = await listVoices(model.id).catch(() => []);
  if (!voices.some((v) => v.id === input.voiceId)) return { ok: false, error: "Choose a voice from the list." };
  const language = VOICE_LANGUAGES.some((l) => l.code === input.language) ? input.language : null;

  const scenes = await targetScenes(projectId, input.only ?? "missing");
  if (!scenes.length) return { ok: false, error: "No scenes need a voice-over. Add narration lines to your scenes first." };

  const staff = await hasPermission(userId, "admin.access");
  const costs = scenes.map((s) => (staff ? 0 : voiceCredits(model, s.narration!.trim().length)));
  if (costs.some((c) => c == null)) return { ok: false, error: "This voice has no price yet. Please try again later." };
  const total = costs.reduce<number>((a, c) => a + (c ?? 0), 0);
  if (total > 0 && (await getBalance(userId)) < total) {
    return { ok: false, error: `This needs ${total} credits and you don't have enough. Buy more credits on the Credits page.` };
  }

  await db.project.update({ where: { id: projectId }, data: { voiceId: input.voiceId.slice(0, 100), voiceLanguage: language } });
  const adapter = getVoiceAdapter(model.provider.key)!;
  const apiKey = decrypt(model.provider.apiKeyEnc!, env().ENCRYPTION_KEY);
  let made = 0;
  let failed = 0;
  let lastError = "";

  for (const [i, scene] of scenes.entries()) {
    const text = scene.narration!.trim();
    const charge = costs[i] ?? 0;
    if (charge > 0) {
      try {
        await db.$transaction((tx) => applyCredit(tx, { userId, delta: -charge, reason: "GENERATION", note: `Voice-over: ${project.title} · scene ${scene.position}`.slice(0, 300) }));
      } catch (e) {
        if (e instanceof InsufficientCredits) {
          lastError = "You ran out of credits part-way. Buy more credits on the Credits page.";
          failed += scenes.length - i;
          break;
        }
        throw e;
      }
    }
    try {
      const r = await adapter.speak({ apiKey, model: model.key, voiceId: input.voiceId, text, languageCode: language });
      const stored = await streamToStorage(userId, "AUDIO", new Response(r.bytes as BodyInit).body!, r.bytes.length);
      const asset = await db.uploadedAsset.create({
        data: {
          ownerId: userId, projectId, kind: "AUDIO", originalName: `voiceover-scene-${scene.position}.mp3`, mimeType: stored.mime,
          sizeBytes: stored.size, sha256: stored.sha256, storageDriver: stored.driver, storageKey: stored.storageKey,
          rightsConfirmedAt: new Date(), generated: true,
        },
      });
      await db.scene.update({ where: { id: scene.id }, data: { voiceAssetId: asset.id, voiceText: text, subtitlesVtt: r.words.length ? subtitlesFromWords(r.words) : null } });
      made++;
    } catch (e) {
      failed++;
      lastError = e instanceof Error ? e.message : String(e);
      if (charge > 0) await db.$transaction((tx) => applyCredit(tx, { userId, delta: charge, reason: "REFUND", note: `Voice-over failed — credits returned (scene ${scene.position})` }));
    }
  }

  await writeAudit({
    ...meta, actorId: userId, action: "voiceover.made", targetType: "Project", targetId: projectId,
    metadata: { provider: model.provider.key, model: model.key, made, failed, credits: total },
  });
  if (made === 0) return { ok: false, error: lastError || "The voice-over couldn't be made. Please try again." };
  return { ok: true, made, failed };
}

/** Whole-movie WebVTT: each scene's subtitles shifted by the scenes before it (or narration-only cues). */
export async function movieSubtitles(userId: string, projectId: string): Promise<string | null> {
  const project = await db.project.findFirst({ where: { id: projectId, ownerId: userId, deletedAt: null }, select: { id: true } });
  if (!project) return null;
  const scenes = await db.scene.findMany({ where: { projectId }, orderBy: { position: "asc" } });
  const cues: string[] = [];
  let offset = 0;
  const ts = (s: number) => new Date(Math.max(0, Math.round(s * 1000))).toISOString().slice(11, 23);
  for (const s of scenes) {
    if (s.subtitlesVtt) {
      for (const block of s.subtitlesVtt.split("\n\n").slice(1)) {
        const lines = block.split("\n").filter(Boolean);
        const time = lines.find((l) => l.includes("-->"));
        if (!time) continue;
        const [a, b] = time.split(" --> ").map((t) => {
          const [h, m, rest] = t.split(":");
          return Number(h) * 3600 + Number(m) * 60 + Number(rest);
        });
        cues.push(`${ts(a + offset)} --> ${ts(Math.max(a, Math.min(b, s.durationSec)) + offset)}\n${lines.slice(lines.indexOf(time) + 1).join("\n")}`);
      }
    } else if (s.narration?.trim()) {
      cues.push(`${ts(offset)} --> ${ts(offset + s.durationSec)}\n${s.narration.trim()}`);
    }
    offset += s.durationSec;
  }
  return ["WEBVTT", "", ...cues.map((c, i) => `${i + 1}\n${c}\n`)].join("\n");
}
