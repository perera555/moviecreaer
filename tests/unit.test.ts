import { describe, expect, it } from "vitest";
import { decrypt, encrypt, randomToken, safeEqual, sha256 } from "@/src/server/crypto";
import { hashPassword, passwordSchema, verifyPassword } from "@/src/server/auth/password";
import { currentTotp, newRecoveryCodes, newTotpSecret, normaliseRecoveryCode, verifyTotp } from "@/src/server/auth/totp";
import { ALL_PERMISSIONS, PERMISSIONS, ROLES, ROLE_KEYS } from "@/src/server/rbac/catalog";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("crypto", () => {
  it("round-trips AES-256-GCM and rejects tampering", () => {
    const enc = encrypt("secret-value", KEY);
    expect(enc).not.toContain("secret-value");
    expect(decrypt(enc, KEY)).toBe("secret-value");
    const [iv, tag, ct] = enc.split(".");
    const flipped = Buffer.from(ct!, "base64url");
    flipped[0] = flipped[0]! ^ 1;
    expect(() => decrypt([iv, tag, flipped.toString("base64url")].join("."), KEY)).toThrow();
  });

  it("generates unique high-entropy tokens and stable hashes", () => {
    expect(randomToken()).not.toBe(randomToken());
    expect(randomToken().length).toBeGreaterThanOrEqual(43);
    expect(sha256("a")).toBe(sha256("a"));
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("passwords", () => {
  it("enforces the password policy", () => {
    expect(passwordSchema.safeParse("short1A").success).toBe(false);
    expect(passwordSchema.safeParse("alllowercase123").success).toBe(false);
    expect(passwordSchema.safeParse("NoDigitsHereAtAll").success).toBe(false);
    expect(passwordSchema.safeParse("Valid-Password-123").success).toBe(true);
  });

  it("hashes with argon2id and verifies", async () => {
    const h = await hashPassword("Valid-Password-123");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "Valid-Password-123")).toBe(true);
    expect(await verifyPassword(h, "wrong-Password-123")).toBe(false);
    expect(await verifyPassword("not-a-hash", "x")).toBe(false);
  });
});

describe("TOTP", () => {
  it("accepts the current code once and rejects replay", async () => {
    const secret = newTotpSecret();
    const code = await currentTotp(secret);
    const first = await verifyTotp(secret, code, null);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect((await verifyTotp(secret, code, first.timeStep)).ok).toBe(false);
  });

  it("rejects malformed and wrong codes", async () => {
    const secret = newTotpSecret();
    expect((await verifyTotp(secret, "12345", null)).ok).toBe(false);
    expect((await verifyTotp(secret, "abcdef", null)).ok).toBe(false);
    const code = await currentTotp(secret);
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
    expect((await verifyTotp(secret, wrong, null)).ok).toBe(false);
  });

  it("creates ten unique recovery codes with matching hashes", () => {
    const { plain, hashes } = newRecoveryCodes();
    expect(new Set(plain).size).toBe(10);
    expect(hashes[0]).toBe(sha256(normaliseRecoveryCode(plain[0]!.toUpperCase())));
  });
});

describe("RBAC catalog", () => {
  it("defines the five staff roles plus CUSTOMER", () => {
    expect(ROLE_KEYS).toEqual(["SUPER_ADMIN", "ADMIN", "FINANCE_MANAGER", "SUPPORT_MANAGER", "MODERATOR", "CUSTOMER"]);
  });

  it("only references existing permissions", () => {
    for (const key of ROLE_KEYS) for (const p of ROLES[key].permissions) expect(PERMISSIONS).toHaveProperty(p);
  });

  it("restricts sensitive permissions", () => {
    expect(ROLES.SUPER_ADMIN.permissions).toEqual(ALL_PERMISSIONS);
    expect(ROLES.CUSTOMER.permissions).toEqual([]);
    expect(ROLES.ADMIN.permissions).not.toContain("roles.manage");
    expect(ROLES.ADMIN.permissions).not.toContain("finance.refund");
    expect(ROLES.MODERATOR.permissions).not.toContain("finance.view");
    expect(ROLES.SUPPORT_MANAGER.permissions).not.toContain("customers.suspend");
    for (const key of ROLE_KEYS) {
      if (ROLES[key].isStaff) expect(ROLES[key].permissions).toContain("admin.access");
    }
  });
});
