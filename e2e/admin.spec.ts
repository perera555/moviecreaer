import { expect, test } from "@playwright/test";

const adminEmail = process.env.SEED_SUPERADMIN_EMAIL!;
const adminPassword = process.env.SEED_SUPERADMIN_PASSWORD!;
const pin = process.env.ADMIN_PIN!;

test.beforeAll(() => {
  if (!adminEmail || !adminPassword || !pin) throw new Error("Set SEED_SUPERADMIN_EMAIL, SEED_SUPERADMIN_PASSWORD and ADMIN_PIN in .env");
});

test("admin panel: username & password tab, then PIN tab", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Super Admin sign-in" })).toBeVisible();
  const pinTab = page.getByRole("tab", { name: /PIN/ });
  await expect(pinTab).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Administration")).toBeVisible(); // page title only, no data
  await expect(page.getByText("Registered accounts")).toHaveCount(0);

  // Tab 1: username & password
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Tab 2: PIN (opens automatically once signed in)
  await expect(page.getByRole("tab", { name: /PIN/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Registered accounts")).toHaveCount(0);

  const wrong = pin === "0000" ? "1111" : "0000";
  await page.getByLabel("Admin PIN").fill(wrong);
  await page.getByRole("button", { name: "Unlock admin panel" }).click();
  await expect(page.getByText("Incorrect PIN.")).toBeVisible();

  await page.getByLabel("Admin PIN").fill(pin);
  await page.getByRole("button", { name: "Unlock admin panel" }).click();
  await expect(page.getByText("Registered accounts")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent audit events" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "admin.pin.unlocked" }).first()).toBeVisible();

  // Lock again → PIN required
  await page.getByRole("button", { name: "Lock admin panel" }).click();
  await expect(page.getByRole("button", { name: "Unlock admin panel" })).toBeVisible();
  await expect(page.getByText("Registered accounts")).toHaveCount(0);
});
