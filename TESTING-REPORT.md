# Testing report

## Phase 2, 2026-12-11

Environment: Windows 11, Node 24.18.1, PostgreSQL 18 (private project cluster, port 5434), Next.js 16.5.1, Microsoft Edge.

| Check | Command | Result |
|---|---|---|
| TypeScript (strict) | `npm run typecheck` | ✅ No errors |
| Lint | `npm run lint` | ✅ No errors |
| Production build | `npm run build` | ✅ Compiled, 21 pages generated |
| Unit + integration tests | `npm test` | ✅ **41/41 passed** (3 files) |
| Browser end-to-end | `npm run test:e2e` | ✅ **3/3 passed** |

**Phase 2 integration tests** (`phase2.integration.test.ts`): studio/style rules (immutable studio, per-studio
styles, MIXED needs explicit request, style locked once production starts), DB CHECK constraints reject invalid
rows even when the service is bypassed, owner isolation (another customer can't read, edit, duplicate or delete),
upload magic-byte detection (SVG/HTML refused, extension spoofing caught), size caps, likeness consent required
for person uploads, account export excludes secrets.

**End-to-end** (`e2e/`): customer registers, verifies via the outbox link, signs in, creates and edits a project,
uploads an image and sees it in the media library; Super Admin passes the password tab then the PIN tab and sees
the panel, while a wrong PIN is rejected.

**Found and fixed:** the e2e upload failed with `P1017 ConnectionClosed` on `prisma dev` (PGlite allows effectively
one connection). Moved development to real PostgreSQL, after which the suite passes.

**Not yet covered:** real email delivery (no email provider configured), S3-compatible storage (no bucket yet).

## Phase 1, 2026-12-11

Environment: Windows 11, Node 24.18.1, local Prisma Postgres (`prisma dev`), Next.js 16.5.1.

| Check | Command | Result |
|---|---|---|
| TypeScript (strict) | `npm run typecheck` | ✅ No errors |
| Lint | `npm run lint` | ✅ No errors |
| Production build | `npm run build` | ✅ 11 routes. `/` static, auth and dashboard pages partially prerendered |
| Unit + integration tests | `npm test` | ✅ **25/25 passed** (2 files) |
| Live smoke test (production server) | `next start` + curl | ✅ See below |

### Automated tests (`tests/`)

**Unit** (`unit.test.ts`): AES-GCM round-trip and tamper detection, token entropy, constant-time compare,
password policy, argon2id hash/verify, TOTP accept/replay-reject/malformed, recovery codes, RBAC catalogue
integrity and sensitive-permission restrictions.

**Integration against the real database** (`auth.integration.test.ts`):
- Registration creates the user with the CUSTOMER role, a profile, consent records and an audit entry. The password is never stored in plain text
- Field-level validation errors
- Duplicate registration returns the same response, sends a notice email and creates no second account
- Unverified users cannot sign in. Verification tokens are single-use
- Sessions: only the token hash is stored. Revoke, garbage, expired and suspended-account sessions are all rejected
- Unknown email and wrong password give the same result. Lockout after 10 failures blocks even the right password
- 2FA: secret encrypted at rest, password alone gives only a pending session that grants nothing, wrong code rejected, recovery code works once
- Password reset: weak password rejected, token single-use, old sessions revoked, old password stops working
- RBAC: customers have zero permissions. Super Admin has every permission
- Admin PIN: locked by default, wrong PIN rejected and audited, correct PIN unlocks, rate limit blocks further attempts (even correct ones)
- Rate limiter: allows N, blocks N+1

### Live smoke test (production build)

- `GET /` → 200
- `GET /dashboard` signed out → 307 to `/login?next=%2Fdashboard`
- `GET /admin` signed out, or with a forged cookie → renders the two-tab gate ("Username & password" / "PIN"), no admin data
- Security headers present (CSP, X-Frame-Options, nosniff, Referrer-Policy)
- `/verify-email?token=bad` → shows the "invalid, has expired or was already used" message
- Found and fixed: the production guard against the dev email outbox was blocking every page that read env. It now applies only to sending email

### Not yet covered

- Browser end-to-end tests: added in Phase 2 (see above).
- Real email delivery (Resend): not tested, no account configured.
