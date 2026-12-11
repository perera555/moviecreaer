# Environment variables

All variables are read on the server only. They are validated with zod in `src/server/env.ts`, and the
app throws a clear error listing any missing or invalid values. Copy `.env.example` to `.env`.
**Never commit `.env`** (it is git-ignored).

| Variable | Required | Example / format | Purpose |
|---|---|---|---|
| `DATABASE_URL` | Yes | `postgres://user:pass@host:5432/db` | PostgreSQL connection (Prisma) |
| `APP_URL` | Yes (prod) | `https://app.your-domain.example` | Base URL used in email links |
| `ENCRYPTION_KEY` | Yes | 32 bytes, base64 | AES-256-GCM key for secrets at rest (TOTP secrets). Rotating it invalidates enrolled 2FA |
| `EMAIL_PROVIDER` | No | `dev-outbox` \| `resend` | `dev-outbox` stores emails in the DB and logs them. **Refused in production** |
| `RESEND_API_KEY` | If `resend` | — | Resend API key. Integration **not yet verified** against a live account |
| `EMAIL_FROM` | No | `CINEFORGE AI <no-reply@…>` | Sender address (must be a verified domain with the provider) |
| `ADMIN_PIN` | Yes for admin | 4–12 digits | Step-up PIN to unlock `/admin` after staff sign-in. If unset, the admin panel stays locked |
| `ADMIN_HOST` | No | `admin.your-domain.example` | When set, `/admin` is only served on this host |
| `SEED_SUPERADMIN_EMAIL` | Seed only | — | First Super Admin account created by `npm run db:seed` |
| `SEED_SUPERADMIN_PASSWORD` | Seed only | Policy: ≥12 chars, upper, lower, digit | Its password. Remove from the environment after seeding |
| `ALLOW_DEV_OUTBOX` | Never in prod | `1` | Only for local smoke tests of a production build (`next start`) |
| `STORAGE_DRIVER` | No | `local` | File storage driver. Only `local` exists so far (refused in production) |
| `LOCAL_STORAGE_DIR` | No | `./storage` | Where the local driver keeps uploads (git-ignored, outside `public/`) |
| `ALLOW_LOCAL_STORAGE` | Never in prod | `1` | Only for local smoke/E2E tests of a production build |
| `SEED_DEMO_CUSTOMER_EMAIL` / `_PASSWORD` | Dev only | — | Optional verified demo customer created by the seed (never in production) |
| `PG_BIN` / `PG_DATA` / `PG_PORT` | Dev only | auto / `%LOCALAPPDATA%\cineforge\pgdata` / `5434` | Overrides for `npm run db:local:*` (private dev PostgreSQL cluster) |

Later phases will add: `REDIS_URL`, object-storage credentials, AI provider keys, payment gateway keys
and monitoring DSNs. Each will be documented here when it is integrated.
