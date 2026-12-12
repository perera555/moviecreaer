/**
 * Phase 3 integration tests (real database): admin customer management safety rules, staff roles,
 * AI provider governance (approval rules, encrypted keys), platform settings and their enforcement,
 * audit search.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { decrypt, randomToken } from "@/src/server/crypto";
import { env } from "@/src/server/env";
import { hashPassword } from "@/src/server/auth/password";
import { registerCustomer } from "@/src/server/auth/service";
import { adminEditUser, getUserDetail, grantRole, listUsers, reactivateUser, revokeRole, suspendUser } from "@/src/server/admin/customers";
import {
  createProvider,
  deleteProvider,
  getProvider,
  isUsable,
  listUsableModels,
  setProviderApiKey,
  setProviderApproval,
  testProviderConnection,
  updateProvider,
  upsertModel,
} from "@/src/server/admin/providers";
import { getSettings, updateSettings, type PlatformSettings } from "@/src/server/settings/service";
import { searchAudit } from "@/src/server/admin/audit-log";
import { getAdminMetrics } from "@/src/server/admin/metrics";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.3.3.3", userAgent: "vitest" };
const users: string[] = [];
const providers: string[] = [];
let admin: string;
let customer: string;
let unverified: string;
let savedSettings: PlatformSettings;

async function makeUser(tag: string, opts: { verified?: boolean; role?: string } = {}) {
  const role = await db.role.findUniqueOrThrow({ where: { key: opts.role ?? "CUSTOMER" } });
  const u = await db.user.create({
    data: {
      email: `p3+${tag}-${run}@example.test`,
      name: tag,
      passwordHash: await hashPassword("Correct-Horse-42"),
      emailVerifiedAt: opts.verified === false ? null : new Date(),
      profile: { create: {} },
      roles: { create: { roleId: role.id } },
    },
  });
  users.push(u.id);
  return u.id;
}

beforeAll(async () => {
  savedSettings = await getSettings();
  admin = await makeUser("admin", { role: "SUPER_ADMIN" });
  customer = await makeUser("customer");
  unverified = await makeUser("unverified", { verified: false });
});

afterAll(async () => {
  await updateSettings(admin, savedSettings, meta);
  await db.aIProvider.deleteMany({ where: { id: { in: providers } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

const providerBase = (key: string) => ({
  key,
  name: `Test ${key}`,
  kind: "VIDEO",
  website: "https://example.test",
  docsUrl: "",
  termsUrl: "",
  status: "NOT_INTEGRATED",
  commercialUse: "UNKNOWN",
  dataRetention: "",
  pricingNotes: "",
  regions: "",
  notes: "",
  verified: false,
});

describe("customers", () => {
  it("lists and searches accounts", async () => {
    const res = await listUsers({ q: `p3+customer-${run}` });
    expect(res.total).toBe(1);
    expect(res.users[0]!.email).toBe(`p3+customer-${run}@example.test`);
  });

  it("edits only permitted fields and validates the country code", async () => {
    expect((await adminEditUser(admin, customer, { name: "Renamed", country: "lk" }, meta)).ok).toBe(true);
    const d = await getUserDetail(customer);
    expect(d?.name).toBe("Renamed");
    expect(d?.profile?.country).toBe("LK");
    expect((await adminEditUser(admin, customer, { name: "X", country: "Sri Lanka" }, meta)).ok).toBe(false);
  });

  it("suspends with a reason, signs the user out, and reactivates", async () => {
    await db.session.create({ data: { userId: customer, tokenHash: `t-${run}`, expiresAt: new Date(Date.now() + 60_000) } });
    expect((await suspendUser(admin, customer, "no", meta)).ok).toBe(false);
    expect((await suspendUser(admin, customer, "Payment fraud investigation", meta)).ok).toBe(true);
    expect(await db.session.count({ where: { userId: customer } })).toBe(0);
    const d = await getUserDetail(customer);
    expect(d?.status).toBe("SUSPENDED");
    expect(d?.suspendedReason).toBe("Payment fraud investigation");
    expect((await reactivateUser(admin, customer, meta)).ok).toBe(true);
    expect((await getUserDetail(customer))?.status).toBe("ACTIVE");
    expect((await reactivateUser(admin, customer, meta)).ok).toBe(false);
  });

  it("refuses to suspend yourself", async () => {
    const res = await suspendUser(admin, admin, "Testing self-suspension", meta);
    expect(res).toEqual({ ok: false, error: "You cannot suspend your own account" });
  });
});

describe("staff roles", () => {
  it("requires a verified email to grant a role", async () => {
    expect((await grantRole(admin, unverified, "SUPPORT_MANAGER", meta)).ok).toBe(false);
  });

  it("grants and revokes a staff role, and revoking re-locks the admin panel", async () => {
    expect((await grantRole(admin, customer, "SUPPORT_MANAGER", meta)).ok).toBe(true);
    await db.session.create({ data: { userId: customer, tokenHash: `t2-${run}`, expiresAt: new Date(Date.now() + 60_000), adminUnlockedAt: new Date() } });
    expect((await revokeRole(admin, customer, "SUPPORT_MANAGER", meta)).ok).toBe(true);
    const s = await db.session.findFirstOrThrow({ where: { userId: customer } });
    expect(s.adminUnlockedAt).toBeNull();
  });

  it("protects the CUSTOMER role and your own Super Admin role", async () => {
    expect((await revokeRole(admin, customer, "CUSTOMER", meta)).ok).toBe(false);
    expect((await revokeRole(admin, admin, "SUPER_ADMIN", meta)).ok).toBe(false);
  });
});

describe("AI providers", () => {
  it("cannot be created as ACTIVE (no verified adapter yet)", async () => {
    const res = await createProvider(admin, { ...providerBase(`p3-active-${run}`), status: "ACTIVE" }, meta);
    expect(res.ok).toBe(false);
  });

  it("enforces the approval rules and withdraws approval when commercial use changes", async () => {
    const key = `p3-video-${run}`;
    const created = await createProvider(admin, providerBase(key), meta);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    providers.push(created.id);

    expect((await setProviderApproval(admin, created.id, true, meta)).ok).toBe(false); // commercial use unknown
    await updateProvider(admin, created.id, { ...providerBase(key), commercialUse: "ALLOWED" }, meta);
    expect((await setProviderApproval(admin, created.id, true, meta)).ok).toBe(false); // not verified, no terms
    await updateProvider(admin, created.id, { ...providerBase(key), commercialUse: "ALLOWED", termsUrl: "https://example.test/terms", verified: true }, meta);
    expect((await setProviderApproval(admin, created.id, true, meta)).ok).toBe(true);

    await updateProvider(admin, created.id, { ...providerBase(key), commercialUse: "RESTRICTED", termsUrl: "https://example.test/terms" }, meta);
    expect((await getProvider(created.id))?.approved).toBe(false);
  });

  it("the database itself refuses an approved provider without commercial permission", async () => {
    await expect(
      db.aIProvider.create({ data: { key: `p3-bad-${run}`, name: "Bad", kind: "VIDEO", approved: true, commercialUse: "UNKNOWN" } }),
    ).rejects.toThrow();
  });

  it("stores API keys encrypted and never returns them", async () => {
    const created = await createProvider(admin, providerBase(`p3-key-${run}`), meta);
    if (!created.ok) throw new Error("create failed");
    providers.push(created.id);
    const secret = `sk-test-${randomToken(16)}`;
    expect((await setProviderApiKey(admin, created.id, secret, meta)).ok).toBe(true);
    const row = await db.aIProvider.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.apiKeyEnc).not.toContain(secret);
    expect(decrypt(row.apiKeyEnc!, env().ENCRYPTION_KEY)).toBe(secret);
    expect(row.apiKeyLast4).toBe(secret.slice(-4));
    const safe = await getProvider(created.id);
    expect(JSON.stringify(safe)).not.toContain(row.apiKeyEnc!);
    expect(safe).not.toHaveProperty("apiKeyEnc");
    // The connection test is honest: no adapter, nothing sent.
    const t = await testProviderConnection(admin, created.id, meta);
    expect(t.ok).toBe(false);
    expect(t.message).toMatch(/No adapter/);
    expect((await setProviderApiKey(admin, created.id, "", meta)).ok).toBe(true);
    expect((await db.aIProvider.findUniqueOrThrow({ where: { id: created.id } })).apiKeyEnc).toBeNull();
  });

  it("models can't be approved before their provider, and nothing is usable until ACTIVE", async () => {
    const created = await createProvider(admin, providerBase(`p3-model-${run}`), meta);
    if (!created.ok) throw new Error("create failed");
    providers.push(created.id);
    const model = { key: "gen-1", name: "Gen 1", capabilities: ["IMAGE_TO_VIDEO"], styles: [], resolutions: ["1080p"], aspectRatios: ["16:9"], enabled: true, approved: true };
    expect((await upsertModel(admin, created.id, null, model, meta)).ok).toBe(false);
    const ok = await upsertModel(admin, created.id, null, { ...model, approved: false }, meta);
    expect(ok.ok).toBe(true);
    expect(isUsable({ approved: true, status: "TESTING", commercialUse: "ALLOWED" }, { approved: true, enabled: true })).toBe(false);
    const usable = await listUsableModels("VIDEO");
    expect(usable.some((m) => m.providerId === created.id)).toBe(false);
  });

  it("deletes a provider and its models", async () => {
    const created = await createProvider(admin, providerBase(`p3-del-${run}`), meta);
    if (!created.ok) throw new Error("create failed");
    expect((await deleteProvider(admin, created.id, meta)).ok).toBe(true);
    expect(await getProvider(created.id)).toBeNull();
  });
});

describe("settings", () => {
  it("requires the default currency to be supported", async () => {
    const res = await updateSettings(admin, { ...savedSettings, defaultCurrency: "EUR", supportedCurrencies: ["USD"] }, meta);
    expect(res.ok).toBe(false);
  });

  it("saves settings and the registration switch blocks sign-ups", async () => {
    expect((await updateSettings(admin, { ...savedSettings, allowRegistrations: false }, meta)).ok).toBe(true);
    expect((await getSettings()).allowRegistrations).toBe(false);
    const res = await registerCustomer({ name: "Blocked", email: `p3+blocked-${run}@example.test`, password: "Correct-Horse-42", acceptTerms: true }, meta);
    expect(res.ok).toBe(false);
    expect(await db.user.count({ where: { email: `p3+blocked-${run}@example.test` } })).toBe(0);
    await updateSettings(admin, savedSettings, meta);
  });
});

describe("audit and metrics", () => {
  it("finds this run's admin actions by prefix", async () => {
    const res = await searchAudit({ action: "admin.customer.suspended" });
    expect(res.rows.some((r) => r.actor?.email === `p3+admin-${run}@example.test`)).toBe(true);
  });

  it("returns real counts and null for later-phase metrics", async () => {
    const m = await getAdminMetrics();
    expect(m.totalCustomers).toBeGreaterThan(0);
    expect(m.health.database).toBe(true);
    expect(m.revenue).toBeNull();
    expect(m.generationJobs).toBeNull();
  });
});
