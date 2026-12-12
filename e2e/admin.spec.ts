import { expect, test } from "@playwright/test";
import { Client } from "pg";

const adminEmail = process.env.SEED_SUPERADMIN_EMAIL!;
const adminPassword = process.env.SEED_SUPERADMIN_PASSWORD!;
const pin = process.env.ADMIN_PIN!;
const providerKey = `e2e-${Date.now().toString(36)}`;
const DATA = "Active customers (30 days)"; // a metric label: only rendered once unlocked

test.beforeAll(() => {
  if (!adminEmail || !adminPassword || !pin) throw new Error("Set SEED_SUPERADMIN_EMAIL, SEED_SUPERADMIN_PASSWORD and ADMIN_PIN in .env");
});

test.afterAll(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query(`DELETE FROM "AIProvider" WHERE key = $1`, [providerKey]);
  await c.end();
});

test("admin panel: password tab, PIN tab, then the admin modules", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Super Admin sign-in" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /PIN/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(DATA)).toHaveCount(0);

  // Sub-pages are gated too: no data before sign-in.
  await page.goto("/admin/customers");
  await expect(page.getByRole("heading", { name: "Super Admin sign-in" })).toBeVisible();

  // Tab 1: username & password
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Tab 2: PIN (opens automatically once signed in). Next.js keeps previously visited routes mounted
  // but hidden, so wait for the PIN input itself, which only the live page shows.
  await expect(page.getByLabel("Admin PIN")).toBeVisible();
  await expect(page.getByText(DATA)).toHaveCount(0);
  const wrong = pin === "0000" ? "1111" : "0000";
  await page.getByLabel("Admin PIN").fill(wrong);
  await page.getByRole("button", { name: "Unlock admin panel" }).click();
  await expect(page.getByText("Incorrect PIN.")).toBeVisible();
  await page.getByLabel("Admin PIN").fill(pin);
  await page.getByRole("button", { name: "Unlock admin panel" }).click();

  // The unlock redirects to the Overview with real metrics.
  await expect(page.getByText(DATA)).toBeVisible();
  await expect(page.getByText("admin.pin.unlocked").first()).toBeVisible();

  // Customers: search finds the seeded admin
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Customers" }).click();
  await page.getByLabel("Search").fill(adminEmail);
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByRole("cell", { name: adminEmail })).toBeVisible();

  // AI providers: add one; the API key is write-only
  await page.goto("/admin/providers");
  await page.getByLabel("Name").fill("E2E Video Provider");
  await page.getByLabel("Key (internal id)").fill(providerKey);
  await page.getByRole("button", { name: "Add provider" }).click();
  await expect(page.getByRole("heading", { name: "E2E Video Provider" })).toBeVisible();
  await page.getByLabel("API key", { exact: true }).fill("sk-e2e-secret-value-1234");
  await page.getByRole("button", { name: "Save key" }).click();
  await expect(page.getByText(/API key saved \(encrypted\)/)).toBeVisible();
  await page.reload();
  await expect(page.getByText("••••1234").first()).toBeVisible();
  expect(await page.content()).not.toContain("sk-e2e-secret-value-1234");
  // Approval is refused until commercial use is confirmed
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Approve for commercial use" }).click();
  await expect(page.getByText("Commercial use must be confirmed as ALLOWED before approval")).toBeVisible();

  // Settings show the unconfirmed company name, never an invented one
  await page.goto("/admin/settings");
  await expect(page.getByLabel("Legal company name", { exact: true })).toHaveValue(/to be confirmed/);

  // Audit log records the provider work
  await page.goto("/admin/audit?action=provider.");
  await expect(page.getByRole("cell", { name: "provider.api_key.set" }).first()).toBeVisible();

  // Lock again → PIN required
  await page.getByRole("button", { name: "Lock admin panel" }).click();
  await expect(page.getByRole("button", { name: "Unlock admin panel" })).toBeVisible();
  await expect(page.getByText(DATA)).toHaveCount(0);
});

test("admin API refuses requests without an unlocked admin session", async ({ request }) => {
  for (const path of ["/api/v1/admin/customers", "/api/v1/admin/audit-logs", "/api/v1/admin/metrics"]) {
    expect((await request.get(path)).status()).toBe(404);
  }
});
