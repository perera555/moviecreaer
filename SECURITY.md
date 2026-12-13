# Security

This file records the security controls that are **implemented** (Phase 1) and those that are **planned**.
To report a vulnerability, contact the platform owner. A formal responsible-disclosure policy is planned
for the Legal Centre (Phase 12).

## Implemented (Phase 1)

| Area | Control |
|---|---|
| Passwords | argon2id (19 MiB, t=2, p=1). Minimum 12 characters with upper-case, lower-case and a digit |
| Login enumeration | Same response for an unknown email and a wrong password. Dummy hash keeps timing equal. Registration with an existing email returns the same response and emails the owner instead |
| Brute force | Account lockout for 15 min after 10 failures. Rate limits per IP and per email on login, registration, reset and 2FA (atomic Postgres counter) |
| Sessions | 256-bit random token in an HttpOnly, SameSite=Lax cookie (Secure in production). Only the SHA-256 hash is stored. 30-day sliding expiry. Revoked on logout, password change (other sessions) and password reset (all sessions). Suspended accounts' sessions stop working immediately |
| 2FA | TOTP (RFC 6238) with ±30 s tolerance and replay protection (last time step stored). Secret encrypted with AES-256-GCM. 10 single-use recovery codes, stored hashed. Login is split into password step and code step; the pending session grants no access |
| Email tokens | Verification (24 h) and reset (1 h) tokens are random, stored hashed and single-use. Issuing a new one invalidates older ones |
| Authorisation | Permission-based RBAC stored in the database (Super Admin, Admin, Finance Manager, Support Manager, Moderator, Customer). Every page and Server Action re-checks the session and permissions on the server. `proxy.ts` redirects are only a UX shortcut |
| Admin panel | Requires a staff sign-in (plus TOTP when enabled), the `admin.access` permission **and** a step-up `ADMIN_PIN` per session. The unlock lasts 12 h. PIN attempts are limited to 5 per 15 min per session (10 per IP), compared in constant time, and all audited. The panel fails closed when no PIN is configured. Non-staff get a 404 |
| Audit log | Registration, verification, login success/failure, lockouts, 2FA changes, password changes and resets, session revocation, admin PIN attempts and role grants |
| Headers | Full CSP (Phase 13, below), X-Frame-Options DENY, nosniff, strict Referrer-Policy, restrictive Permissions-Policy, COOP same-origin, and HSTS in production |
| CSRF | Server Actions only (Next.js checks Origin against Host) plus SameSite=Lax cookies |
| Open redirects | The post-login `next` parameter only accepts same-site relative paths |
| Secrets | Read only on the server (`server-only` guard), validated at startup, never committed (`.env*` git-ignored) |
| Email | The dev outbox is refused in production |

## Implemented (Phase 13)

| Area | Control |
|---|---|
| Content-Security-Policy | `default-src 'self'`; scripts, styles, fonts, images and connections from our own origin only; `media-src` also allows `https:` for provider voice previews; `frame-src 'none'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`. Dev mode adds `'unsafe-eval'` and websockets for hot reload |
| Paid-action rate limits | Per user per 10 min: AI planning 10, video generation 20, voice-over 20, timeline saves 60, checkout 10 (`ACTION_LIMITS` in `src/server/rate-limit.ts`), on top of credits and the daily generation limit |
| Account deletion | Settings → Delete my account: current password + typing DELETE, 5 attempts/hour, audited. Removes files and personal content; keeps a de-identified account row for the ledger, orders, consent records and audit log. Staff can't self-delete |
| Legal documents | Drafts can't be published until the company name is confirmed, a lawyer review is recorded and no placeholders remain (Phase 12) |

**CSP limitation:** pages are partially prerendered (Next.js `cacheComponents`), which cannot carry a
per-request nonce, so `script-src` includes `'unsafe-inline'` (the Next.js "without nonces" policy).
The other directives still block third-party scripts, framing, plugins and form hijacking. Revisit if
third-party scripts (payments, analytics) are added.

## Known limitations / planned

- **Admin PIN strength:** a short shared PIN adds friction but is weak on its own. It is a second layer on
  top of password + 2FA, never a replacement. Recommendation: use 6+ digits and require 2FA for all staff (Phase 3).
- Rate limiting is a Postgres counter; move it to Redis when running several app servers.
- Malware scanning of uploads, an external penetration test, and backups / disaster recovery (Phase 14)
  are still to do before launch.
- Email delivery through Resend is implemented but **not verified** against a live account.
