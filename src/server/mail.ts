import { db } from "./db";
import { env } from "./env";

export type Email = { to: string; subject: string; text: string };

/**
 * Sends a transactional email.
 *
 * - `dev-outbox` (default in development): the message is stored in the EmailOutbox table and
 *   logged to the server console. Nothing leaves the machine. Not allowed in production.
 * - `resend`: sends via Resend's HTTP API. NOT YET VERIFIED against a live account. See
 *   DEVELOPMENT-REPORT.md before relying on it.
 */
export async function sendEmail(email: Email): Promise<void> {
  const { EMAIL_PROVIDER, RESEND_API_KEY, EMAIL_FROM } = env();

  if (EMAIL_PROVIDER === "dev-outbox") {
    // A production deployment must never silently "send" emails into a database table.
    // ALLOW_DEV_OUTBOX=1 exists only for local smoke tests of a production build.
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_OUTBOX !== "1") {
      throw new Error("EMAIL_PROVIDER=dev-outbox is not allowed in production. Configure a real email provider.");
    }
    await db.emailOutbox.create({ data: { ...email, provider: "dev-outbox", sentAt: new Date() } });
    if (process.env.NODE_ENV !== "test") {
      console.info(`\n[dev-outbox] To: ${email.to}\nSubject: ${email.subject}\n${email.text}\n`);
    }
    return;
  }

  if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY is required when EMAIL_PROVIDER=resend");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: EMAIL_FROM, to: [email.to], subject: email.subject, text: email.text }),
  });
  const error = res.ok ? null : `HTTP ${res.status}`;
  await db.emailOutbox.create({
    data: { ...email, provider: "resend", sentAt: res.ok ? new Date() : null, error },
  });
  if (!res.ok) throw new Error(`Email provider rejected the message (${error})`);
}
