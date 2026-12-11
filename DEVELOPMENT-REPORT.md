# CINEFORGE AI — Development Report

This file tracks what is actually built, tested and pending. Nothing is listed
as complete until it has been implemented **and** tested.

## Status summary

| Phase | Name | Status |
|---|---|---|
| 0 | Project inspection and planning | ✅ Done (this document + `ARCHITECTURE.md`) |
| 1 | Architecture and foundation | ✅ Done and tested (see below and `TESTING-REPORT.md`) |
| 2 | Customer dashboard (projects, media library, settings) | ⏳ Next |
| 3–14 | See `ARCHITECTURE.md` §8 | ⬜ Not started |

## Phase 1 deliverables (2026-12-11)

- **Tooling:** strict TypeScript, ESLint flat config, Vitest, npm scripts. Prisma pinned to 7.10.1 (CLI, client and adapter).
- **Database:** Prisma schema + first migration (`phase1_foundation`), idempotent seed (22 permissions, 6 roles, first Super Admin from env).
- **Auth:** registration with consent records, email verification, login with lockout, TOTP 2FA with recovery codes, password reset and change, session revocation. Rate-limited and audited.
- **RBAC:** Super Admin, Admin, Finance Manager, Support Manager, Moderator, Customer. Permissions checked on the server.
- **Admin entry:** `/admin` with two tabs, "Username & password" then "PIN" (`ADMIN_PIN`, requested by the owner), plus live account metrics and the audit log. The full admin modules come in Phase 3.
- **Security baseline:** `proxy.ts` (headers, optional admin host routing, auth redirect). See `SECURITY.md`.
- **UI:** design tokens for light and dark, studio accents (Live-Action amber, Animation violet, Advertising teal), marketing landing page, auth pages, dashboard shell, security settings.
- **Docs:** README, ENVIRONMENT-VARIABLES, SECURITY, DATABASE-DESIGN, TESTING-REPORT, `.env.example`.

**Local development DB:** the machine's PostgreSQL 18 service needs a password that wasn't available, so
development uses Prisma's local Postgres (`npm run db:dev`). Switching to any PostgreSQL only means changing `DATABASE_URL`.

**Not integrated (clearly marked):** email delivery via Resend is coded but untested. Development uses the
DB outbox. Dashboard items for later phases are shown disabled with their phase number.

## 1. Inspection of the existing project (2026-12-11)

| Area | Finding |
|---|---|
| Origin | Fresh `create-next-app` scaffold, one commit ("Initial commit from Create Next App") |
| Framework | **Next.js 16.5.1** (App Router, Turbopack by default) |
| UI runtime | React 19.3.1 |
| Styling | Tailwind CSS 4.3.3 (`@tailwindcss/turbopack`) |
| Language | TypeScript 5 |
| Source files | `app/layout.tsx`, `app/page.tsx`, `app/globals.css`, `app/favicon.ico`, default SVGs in `public/` |
| Database | None |
| ORM | None |
| API routes / route handlers | None |
| Authentication | None |
| Integrations (AI, payments, storage, email) | None |
| Tests / lint config | None |
| Deployment config | None (no `vercel.json`, Dockerfile or CI) |
| Env files | None (`.env*` already gitignored) |

**Working functionality to keep:** only the default starter page. It will be
replaced by the CINEFORGE marketing page in Phase 1. Nothing else needs migrating.

### Next.js 16 points that affect this build
From `node_modules/next/dist/docs/app/guides/upgrading/version-16.md`:
- `middleware.ts` is deprecated and renamed to **`proxy.ts`** (export `proxy`). Proxy runs on the Node.js runtime only.
- Request APIs are **async**: `cookies()`, `headers()`, `draftMode()`, `params` and `searchParams` must be awaited.
- `next lint` has been removed, so ESLint runs through the ESLint CLI with flat config.
- Turbopack is the default for `dev` and `build`.
- Parallel routes need an explicit `default.js`.

## 2. Gap analysis

Everything in the master specification is missing. That means the database,
auth, RBAC, customer app, admin panel, the three studios, Creative Director,
provider adapters, job queue and workers, timeline editor, rendering, audio,
social centre, billing, licensing, legal centre, security controls and docs.

## 3. External services and credentials

None of these can be faked. Each one stays clearly marked **"not configured"**
in the UI until real credentials are supplied and an integration test passes.

| Capability | Candidate services (verify before integrating) | Paid? | Needed from owner |
|---|---|---|---|
| PostgreSQL | Neon, Supabase, Railway, AWS RDS, or local Postgres for dev | Free tiers exist | Connection string |
| Queue | Redis (Upstash, Railway, Redis Cloud) + BullMQ | Free tiers exist | `REDIS_URL` |
| Object storage | Cloudflare R2, AWS S3, Backblaze B2, Cloudinary | Usage-based | Bucket + keys |
| Worker host (FFmpeg, long jobs) | Railway, Fly.io, Render, AWS ECS, a VPS | Paid | Host account |
| Video generation | Runway API, Google Veo (Vertex AI / Gemini API), Kling API, others | **Paid** | API keys + review of commercial terms |
| Image generation | OpenAI Images, Google Imagen, Stability, Black Forest Labs, others | **Paid** | API keys |
| LLM (Creative Director, scripts, image analysis) | Anthropic Claude API, or another vision-capable LLM | **Paid** | API key |
| Text-to-speech / voice | ElevenLabs, Google Cloud TTS, Azure Speech (check Sinhala and Tamil coverage per provider) | **Paid** | API keys |
| Music / SFX | Licensed library or generative-music API with commercial licence | Paid | Licence + key |
| Payments | Stripe (check Sri Lanka availability), PayHere (Sri Lanka), Paddle / Lemon Squeezy (merchant of record) | Fees | Merchant account |
| Email | Resend, Postmark, AWS SES | Free tiers exist | API key + verified domain |
| Social publishing | YouTube Data API, Meta Graph API (FB/IG), TikTok Content Posting API | Free, but **app review required** | Developer apps + approval |
| Monitoring | Sentry, Better Stack | Free tiers exist | DSN |

Capabilities, pricing, limits and licence terms are **not** stated here
because they change. They get checked against official documentation at
integration time (Phase 6) and recorded in the provider registry together
with a "last verified" date.

### Information only the owner can provide
- Company legal name, registered address, jurisdiction and contact details (needed for the legal documents and invoices)
- Operating countries (decides which payment gateways and privacy laws apply)
- Domain name (the spec uses `cineforge.com` as an example)
- Lawyer review of every legal draft before it is published
