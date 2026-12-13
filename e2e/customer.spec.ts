import { expect, test } from "@playwright/test";
import { cleanupUsers, tokenFromOutbox, TINY_PNG } from "./helpers";

const run = Date.now().toString(36);
const email = `e2e+${run}@example.test`;
const password = "E2e-Password-123";

test.afterAll(async () => {
  await cleanupUsers(`e2e+${run}%`);
});

test("customer journey: register → verify → sign in → project → upload → settings → sign out", async ({ page }) => {
  // The CSP (Phase 13) must not block anything the app itself loads.
  const cspViolations: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy/i.test(m.text())) cspViolations.push(m.text());
  });

  // Landing page
  const landing = await page.goto("/");
  const csp = landing?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  await expect(page.getByRole("heading", { name: /From an idea to a finished film/ })).toBeVisible();

  // Protected page redirects to login
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);

  // Register
  await page.goto("/register");
  await page.getByLabel("Full name").fill("E2E Customer");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(/Check your inbox/)).toBeVisible();

  // Unverified sign-in is refused
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/verify your email address first/)).toBeVisible();

  // Verify via the emailed link
  await page.goto(`/verify-email?token=${await tokenFromOutbox(email, "/verify-email")}`);
  await expect(page.getByText(/Your email address is verified/)).toBeVisible();

  // Sign in
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Welcome, E2E Customer" })).toBeVisible();

  // Customers cannot open the admin panel past the gate: after sign-in, /admin is a 404.
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

  // One-screen create: what + idea + picture
  await page.goto("/dashboard/projects/new");
  await page.getByText("Cartoon / Animation").click();
  await page.getByLabel("What do you want to create?").fill("A 3D cartoon about a space cat who visits the moon and makes friends.");
  await page.locator("#f-files").setInputFiles({ name: "space-cat.png", mimeType: "image/png", buffer: TINY_PNG });
  await expect(page.getByText("space-cat.png")).toBeVisible();
  await page.getByText(/I own these files/).click();
  await page.getByText("More options").click();
  await page.getByLabel(/^Title/).fill("Space Cat Adventures");
  await page.getByLabel("Visual style").selectOption("CARTOON_3D");
  await page.getByLabel("Screen shape").selectOption("9:16");
  await page.getByRole("button", { name: "Create my cartoon / animation" }).click();
  await expect(page.getByRole("heading", { name: "Space Cat Adventures" })).toBeVisible();
  await expect(page.getByText("Your project is saved with 1 file.")).toBeVisible();
  await expect(page.getByRole("img", { name: "space-cat.png" })).toBeVisible();
  await expect(page.getByText(/space cat who visits the moon/).filter({ visible: true }).first()).toBeVisible();

  // Title is optional: it is taken from the idea
  await page.goto("/dashboard/projects/new?studio=ADVERTISING");
  await page.getByLabel("What do you want to create?").fill("Instagram ad for my bakery with fresh bread and our logo at the end");
  await page.getByRole("button", { name: "Create my advertisement" }).click();
  await expect(page.getByRole("heading", { name: "Instagram ad for my bakery with fresh bread" })).toBeVisible();

  // Live-action studio does not offer cartoon styles
  await page.goto("/dashboard/projects/new?studio=LIVE_ACTION");
  await page.getByText("More options").click();
  const styles = await page.getByLabel("Visual style").locator("option").allTextContents();
  expect(styles).toEqual(["Photorealistic live-action", "Mixed live-action + animation"]);

  // Edit + duplicate
  await page.goto("/dashboard/projects?studio=ANIMATION");
  await page.getByRole("link", { name: /Space Cat Adventures/ }).click();
  await page.getByText("Edit project details").click();
  await page.getByLabel("Title").fill("Space Cat Adventures II");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByRole("heading", { name: "Space Cat Adventures II (copy)" })).toBeVisible();

  // Delete the copy (two-step)
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects$/);
  // Next.js 16 (Cache Components) keeps recently visited routes mounted but hidden for instant
  // back/forward navigation, so only count *visible* matches.
  await expect(page.getByText("Space Cat Adventures II (copy)").filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText("Space Cat Adventures II", { exact: true }).filter({ visible: true })).toHaveCount(1);

  // Video editor (Phase 10): a project without scenes explains what to do first.
  await page.getByText("Space Cat Adventures II", { exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[^/?]+$/);
  await page.goto(`${new URL(page.url()).pathname}/editor`);
  await expect(page.getByRole("heading", { name: "Video editor" })).toBeVisible();
  await expect(page.getByText(/no scenes yet/)).toBeVisible();

  // Social centre (Phase 11): format checks and honest "not connected" direct posting.
  await page.goto("/dashboard/social");
  await expect(page.getByRole("heading", { name: "Social media", level: 1 })).toBeVisible();
  await expect(page.getByText("YouTube: not connected")).toBeVisible();
  await expect(page.getByLabel("Caption")).toBeVisible();

  // Upload a logo
  await page.goto("/dashboard/media");
  await page.getByLabel("What are you uploading?").selectOption("LOGO");
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "brand-logo.png", mimeType: "image/png", buffer: TINY_PNG });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Uploaded brand-logo.png.")).toBeVisible();
  await expect(page.getByRole("img", { name: "brand-logo.png" })).toBeVisible();

  // A disguised file is refused by content sniffing
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<html><script>alert(1)</script></html>".padEnd(80)) });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText(/Unsupported file format/)).toBeVisible();

  // Settings
  await page.goto("/dashboard/settings");
  await page.getByLabel("Country code").fill("LK");
  await page.getByLabel("Time zone").fill("Asia/Colombo");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();

  // Data export downloads JSON for this account
  const res = await page.request.get("/api/v1/account/export");
  expect(res.status()).toBe(200);
  const data = (await res.json()) as { account: { email: string }; assets: unknown[] };
  expect(data.account.email).toBe(email);
  expect(data.assets.length).toBe(2); // the project picture + the library logo

  // Sign out
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);

  // Delete the account (Phase 13): password + DELETE, then signed out and unable to sign in.
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/settings");
  await page.getByLabel("Your password").fill(password);
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByText(/Your account and files have been deleted/)).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/dashboard/);

  expect(cspViolations).toEqual([]);
});

test("health check reports the app and database are up (Phase 14)", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
  expect(res.headers()["cache-control"]).toContain("no-store");
});

test("uploads are rejected without a session or from another origin", async ({ request }) => {
  const anon = await request.post("/api/v1/assets?kind=IMAGE&filename=a.png&rightsConfirmed=1", { data: TINY_PNG, headers: { Origin: `http://localhost:${process.env.E2E_PORT ?? 3417}` } });
  expect(anon.status()).toBe(401);
  const cross = await request.post("/api/v1/assets?kind=IMAGE&filename=a.png&rightsConfirmed=1", { data: TINY_PNG, headers: { Origin: "https://evil.example" } });
  expect(cross.status()).toBe(403);
});
