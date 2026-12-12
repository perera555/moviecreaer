import { z } from "zod";
import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";

/**
 * Typed platform settings stored in the SystemSetting table (one row per key).
 * Defaults apply until an admin saves a value. Company details are deliberately left
 * unconfirmed: nothing is invented (see DEVELOPMENT-REPORT.md → Business details).
 */
export const CURRENCIES = ["LKR", "AUD", "NZD", "GBP", "USD", "EUR"] as const;

export const settingsSchema = z.object({
  platformName: z.string().trim().min(1).max(60),
  legalCompanyName: z.string().trim().min(1).max(160),
  legalCompanyConfirmed: z.boolean(),
  supportEmail: z.union([z.email(), z.literal("")]).transform((v) => v || null).nullable(),
  defaultCurrency: z.enum(CURRENCIES),
  supportedCurrencies: z.array(z.enum(CURRENCIES)).min(1),
  allowRegistrations: z.boolean(),
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().max(500),
  // AI generation spends real money with providers. Until payments & credits exist (Phase 9),
  // customer generation is off by default; staff can always test.
  customerGenerationEnabled: z.boolean(),
  dailyGenerationLimit: z.coerce.number().int().min(0).max(1000),
  // Phase 9: credits given once when a customer verifies their email (0 = none).
  signupBonusCredits: z.coerce.number().int().min(0).max(100_000),
  // Live payments stay off until the business account and payment gateway are verified.
  paymentsLive: z.boolean(),
});

export type PlatformSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: PlatformSettings = {
  platformName: "CINEFORGE AI",
  legalCompanyName: "CINEFORGE AI – [Legal company name to be confirmed]",
  legalCompanyConfirmed: false,
  supportEmail: null,
  defaultCurrency: "USD",
  supportedCurrencies: ["LKR", "AUD", "NZD", "GBP", "USD"],
  allowRegistrations: true,
  maintenanceMode: false,
  maintenanceMessage: "CINEFORGE AI is undergoing scheduled maintenance. Please check back soon.",
  customerGenerationEnabled: false,
  dailyGenerationLimit: 3,
  signupBonusCredits: 0,
  paymentsLive: false,
};

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof PlatformSettings)[];

export async function getSettings(): Promise<PlatformSettings> {
  const rows = await db.systemSetting.findMany({ where: { key: { in: KEYS } } });
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) merged[r.key] = r.value;
  const parsed = settingsSchema.safeParse(merged);
  // A corrupt stored value falls back to defaults rather than taking the platform down.
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export async function updateSettings(
  actorId: string,
  input: unknown,
  meta: RequestMeta,
): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? "form")] ??= i.message;
    return { ok: false, errors };
  }
  const v = parsed.data;
  if (!v.supportedCurrencies.includes(v.defaultCurrency)) {
    return { ok: false, errors: { defaultCurrency: "The default currency must be one of the supported currencies" } };
  }
  if (v.paymentsLive) {
    const { activePaymentGateway } = await import("../billing/payments");
    const gw = await activePaymentGateway();
    if (!gw || gw.testMode) {
      return { ok: false, errors: { paymentsLive: "Live payments need a connected, verified payment gateway in live mode. None is connected yet." } };
    }
    if (!v.legalCompanyConfirmed) return { ok: false, errors: { paymentsLive: "Confirm the legal company name before taking live payments." } };
  }
  const before = await getSettings();
  const changed = KEYS.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(v[k]));
  await db.$transaction(
    changed.map((key) =>
      db.systemSetting.upsert({
        where: { key },
        create: { key, value: v[key] as never, updatedBy: actorId },
        update: { value: v[key] as never, updatedBy: actorId },
      }),
    ),
  );
  if (changed.length) await writeAudit({ ...meta, actorId, action: "settings.updated", metadata: { changed } });
  return { ok: true };
}
