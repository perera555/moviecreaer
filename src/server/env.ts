import "server-only";
import { z } from "zod";

/**
 * Server environment, validated once at first use. Secrets never leave the server:
 * this module imports "server-only", so bundling it into client code fails the build.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  // Public base URL of the customer app, used to build links in emails.
  APP_URL: z.url().default("http://localhost:3000"),

  // 32-byte key, base64-encoded. Encrypts TOTP secrets at rest.
  // Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes, base64-encoded"),

  // Optional host-based routing (production). Leave empty in local development.
  ADMIN_HOST: z.string().optional(),

  // Step-up PIN required to unlock the Super Admin panel (in addition to a staff sign-in).
  // Digits only, 4–12 long. When unset the admin panel stays locked. Never commit the real value.
  ADMIN_PIN: z
    .string()
    .regex(/^\d{4,12}$/, "ADMIN_PIN must be 4–12 digits")
    .optional(),

  // Email provider. When unset, emails go to the EmailOutbox table (development only).
  EMAIL_PROVIDER: z.enum(["dev-outbox", "resend"]).default("dev-outbox"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("CINEFORGE AI <no-reply@localhost>"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid server environment:\n${issues}\nSee ENVIRONMENT-VARIABLES.md.`);
  }
  cached = parsed.data;
  return cached;
}
