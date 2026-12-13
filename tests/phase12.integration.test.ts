/**
 * Phase 12 integration tests: Legal Centre workflow. Drafts are never visible to customers; publishing
 * is locked until the company name is confirmed, a lawyer review is confirmed and no placeholders
 * or draft notices remain. Only one version is published at a time.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/src/server/db";
import { randomToken } from "@/src/server/crypto";
import { hashPassword } from "@/src/server/auth/password";
import { changeStatus, ensureLegalDrafts, getDocument, publishedDocument, publishedIndex, saveDraft } from "@/src/server/legal/service";
import { LEGAL_DRAFTS } from "@/src/server/legal/drafts";
import { getSettings, updateSettings, type PlatformSettings } from "@/src/server/settings/service";

const run = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
const meta = { ipAddress: "10.12.12.12", userAgent: "vitest" };
let staff: string;
let saved: PlatformSettings;
let preexisting: string[] = [];
const FINAL = "# Cookie Policy\n\nWe use only the cookies needed to run the service: a sign-in cookie and your theme preference.";

beforeAll(async () => {
  saved = await getSettings();
  const r = await db.role.findUniqueOrThrow({ where: { key: "ADMIN" } });
  staff = (
    await db.user.create({
      data: { email: `p12+staff-${run}@example.test`, name: "staff", passwordHash: await hashPassword("Correct-Horse-42"), emailVerifiedAt: new Date(), roles: { create: { roleId: r.id } } },
    })
  ).id;
  preexisting = (await db.legalDocument.findMany({ select: { slug: true } })).map((d) => d.slug);
});

afterAll(async () => {
  await updateSettings(staff, saved, meta);
  // Remove only what this test created.
  await db.legalAcceptance.deleteMany({ where: { version: { document: { slug: { notIn: preexisting } } } } });
  await db.legalDocument.deleteMany({ where: { slug: { notIn: preexisting } } });
  await db.user.deleteMany({ where: { id: staff } });
  await db.$disconnect();
});

describe("legal drafts", () => {
  it("starting drafts have no invented company details and are marked as drafts", () => {
    for (const d of LEGAL_DRAFTS) {
      expect(d.body, d.slug).toContain("DRAFT — not in force");
      expect(d.body, d.slug).not.toMatch(/dhanushkaperera/i);
    }
  });

  it("creates the drafts once and never overwrites", async () => {
    await ensureLegalDrafts(staff, meta);
    const again = await ensureLegalDrafts(staff, meta);
    expect(again).toBe(0);
    for (const d of LEGAL_DRAFTS) expect(await getDocument(d.slug)).not.toBeNull();
  });

  it("customers see nothing until a version is published", async () => {
    if (preexisting.includes("cookie-policy")) return; // a real published document may exist on this database
    expect((await publishedDocument("cookie-policy"))?.version).toBeNull();
    expect((await publishedIndex()).find((d) => d.slug === "cookie-policy")?.published).toBeNull();
  });
});

describe("publishing workflow", () => {
  it("enforces review steps, the company-name lock, the lawyer confirmation and placeholder checks", async () => {
    if (preexisting.includes("cookie-policy")) return;
    const doc = (await getDocument("cookie-policy"))!;
    const v = doc.versions[0];

    // Can't jump straight from draft to published.
    expect((await changeStatus(staff, v.id, "PUBLISHED", { lawyerReviewed: true }, meta)).ok).toBe(false);
    expect((await changeStatus(staff, v.id, "IN_REVIEW", {}, meta)).ok).toBe(true);
    expect((await changeStatus(staff, v.id, "APPROVED", {}, meta)).ok).toBe(true);

    // Locked while the company name is unconfirmed.
    await updateSettings(staff, { ...saved, legalCompanyConfirmed: false }, meta);
    const locked = await changeStatus(staff, v.id, "PUBLISHED", { lawyerReviewed: true }, meta);
    expect(locked).toEqual({ ok: false, error: expect.stringMatching(/locked until the legal company name is confirmed/) });

    await updateSettings(staff, { ...saved, legalCompanyName: "Example Test Company Ltd", legalCompanyConfirmed: true }, meta);
    expect((await changeStatus(staff, v.id, "PUBLISHED", { lawyerReviewed: false }, meta)).ok).toBe(false);
    // The starting draft still has placeholders / the draft notice.
    expect((await changeStatus(staff, v.id, "PUBLISHED", { lawyerReviewed: true }, meta)).ok).toBe(false);

    // Editing an approved version creates a new draft version; approve and publish that.
    const saved2 = await saveDraft(staff, "cookie-policy", { body: FINAL, changeSummary: "Final text" }, meta);
    expect(saved2).toEqual({ ok: true, version: "0.2.0" });
    const v2 = (await getDocument("cookie-policy"))!.versions[0];
    expect(v2.status).toBe("DRAFT");
    await changeStatus(staff, v2.id, "IN_REVIEW", {}, meta);
    await changeStatus(staff, v2.id, "APPROVED", {}, meta);
    expect((await changeStatus(staff, v2.id, "PUBLISHED", { lawyerReviewed: true, effectiveDate: new Date("2027-01-01T00:00:00Z") }, meta)).ok).toBe(true);

    const pub = await publishedDocument("cookie-policy");
    expect(pub?.version?.version).toBe("0.2.0");
    expect(pub?.version?.body).toBe(FINAL);

    // A newer published version archives the old one: only one is ever in force.
    const v3save = await saveDraft(staff, "cookie-policy", { body: `${FINAL} Updated.`, changeSummary: "Update" }, meta);
    expect(v3save.ok).toBe(true);
    const v3 = (await getDocument("cookie-policy"))!.versions[0];
    await changeStatus(staff, v3.id, "IN_REVIEW", {}, meta);
    await changeStatus(staff, v3.id, "APPROVED", {}, meta);
    await changeStatus(staff, v3.id, "PUBLISHED", { lawyerReviewed: true }, meta);
    const statuses = (await getDocument("cookie-policy"))!.versions.map((x) => [x.version, x.status]);
    expect(statuses.filter(([, s]) => s === "PUBLISHED")).toEqual([["0.3.0", "PUBLISHED"]]);
    expect(statuses).toContainEqual(["0.2.0", "ARCHIVED"]);
  });
});
