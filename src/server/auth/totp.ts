import { generate, generateSecret, generateURI, verify } from "otplib";
import { randomBytes } from "node:crypto";
import { sha256 } from "../crypto";

export const TOTP_ISSUER = "CINEFORGE AI";

export function newTotpSecret(): string {
  return generateSecret();
}

export function totpUri(secret: string, accountEmail: string): string {
  return generateURI({ issuer: TOTP_ISSUER, label: accountEmail, secret });
}

/** Test helper / server-side generation. */
export function currentTotp(secret: string): Promise<string> {
  return generate({ secret });
}

/**
 * Verifies a 6-digit code with ±30s clock tolerance. `lastTimeStep` rejects replay of a code
 * that was already accepted. Returns the matched time step on success.
 */
export async function verifyTotp(
  secret: string,
  token: string,
  lastTimeStep: number | null,
): Promise<{ ok: true; timeStep: number } | { ok: false }> {
  if (!/^\d{6}$/.test(token)) return { ok: false };
  const result = await verify({
    secret,
    token,
    epochTolerance: 30,
    ...(lastTimeStep != null ? { afterTimeStep: lastTimeStep } : {}),
  });
  if (!result.valid || !("timeStep" in result) || typeof result.timeStep !== "number") return { ok: false };
  return { ok: true, timeStep: result.timeStep };
}

/** Ten single-use recovery codes, formatted xxxxx-xxxxx. Only hashes are stored. */
export function newRecoveryCodes(count = 10): { plain: string[]; hashes: string[] } {
  const plain = Array.from({ length: count }, () => {
    const s = randomBytes(8).toString("hex").slice(0, 10);
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
  return { plain, hashes: plain.map((c) => sha256(normaliseRecoveryCode(c))) };
}

export function normaliseRecoveryCode(code: string): string {
  return code.trim().toLowerCase().replace(/[^a-f0-9]/g, "");
}
