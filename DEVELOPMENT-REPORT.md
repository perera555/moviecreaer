# CINEFORGE AI — Development Report

This file tracks what is actually built, tested and pending. Nothing is listed
as complete until it has been implemented **and** tested.

## Status summary

| Phase | Name | Status |
|---|---|---|
| 0 | Project inspection and planning | ✅ Done (this document + `ARCHITECTURE.md`) |
| 1 | Architecture and foundation | ✅ Done and tested (see below and `TESTING-REPORT.md`) |
| 2 | Customer dashboard (projects, media library, settings) | ✅ Done and tested |
| 3 | Backend APIs & full Super Admin Panel | 🚧 In progress: schema + migration (AI providers/models, account suspension) and server services (customers, providers, settings, metrics, admin guard) written; **admin UI pages, REST endpoints and tests not done yet** |
| 4–14 | Re-ordered so AI video generation comes next (Phase 4). See `ARCHITECTURE.md` §8 | ⬜ Not started |

**Owner-requested UX update (2026-12-11):** one-screen Create (what you're making → your idea → your photos/logo,
other settings pre-filled under "More options"), files linked to projects, project page with "Your idea", your files
and a "Generate my video" button (disabled until a real AI video provider is connected), show/hide password,
"Remember me" (30-day sign-in; only the email is remembered on the device), and a repeat sign-up of an unverified
email now re-sends a working verification link.

## Phase 2 deliverables (2026-12-11)

- **Projects:** create, save, resume (detail page), edit, duplicate, soft-delete, filter by studio ("My movies / animations / advertisements") and archived.
  - The **studio is fixed** at creation.
  - Visual styles are restricted per studio (no cartoon styles in Live-Action, no photorealism in Animation). MIXED needs an explicit customer request.
  - The style is **locked once production starts**.
  - All of these rules are enforced in the service **and** by database CHECK constraints.
- **Media library:** uploads stream to disk with per-type size caps (images 20 MB, video 200 MB, audio 50 MB).
  - The **real file type is detected from content** (SVG/HTML refused). Every file has a SHA-256 hash and a recorded rights confirmation.
  - **Photos of people require the person's name and likeness consent** (stored as ConsentRecords).
  - Files are private and served only to their owner, with nosniff and a sandbox CSP. Delete removes the file.
- **Account settings:** profile (name, company, country, time zone, language: English/Sinhala/Tamil/Hindi) and a **personal-data export** (JSON, secrets excluded).
- **Dashboard overview:** real per-studio counts, recent projects, storage usage.
- **3D design language** (owner request): layered depth, perspective tilt cards, a 3D hero scene with floating studio screens, and 3D animated cartoon as the default animation style.
- **Development helpers:** `/dev/mail` inbox (development only, 404 in production) and an optional seeded demo customer.
- **Data isolation:** every query is scoped by owner. Tests prove one customer cannot read, edit, duplicate or delete another's projects or files.

**Storage:** only the `local` driver exists (development). It is refused in production. An S3-compatible driver (R2/S3/B2) will be added when bucket credentials are provided.

**Database switch:** `prisma dev` (PGlite) dropped connections under concurrent load (`P1017`, found by the e2e
upload test). Development now uses a private PostgreSQL 18 cluster (`scripts/local-postgres.mjs`, port 5434) that
leaves the machine's existing PostgreSQL service untouched. New migrations: `npm run db:new-migration -- <name>`, then `npm run db:migrate`.
`src/server/db.ts` now rebuilds its cached client when `DATABASE_URL` changes, so a running dev server picks up a new database.

## Phase 1 deliverables (2026-12-11)

- **Tooling:** strict TypeScript, ESLint flat config, Vitest, npm scripts. Prisma pinned to 7.10.1 (CLI, client and adapter).
- **Database:** Prisma schema + first migration (`phase1_foundation`), idempotent seed (22 permissions, 6 roles, first Super Admin from env).
- **Auth:** registration with consent records, email verification, login with lockout, TOTP 2FA with recovery codes, password reset and change, session revocation. Rate-limited and audited.
- **RBAC:** Super Admin, Admin, Finance Manager, Support Manager, Moderator, Customer. Permissions checked on the server.
- **Admin entry:** `/admin` with two tabs, "Username & password" then "PIN" (`ADMIN_PIN`, requested by the owner), plus live account metrics and the audit log. The full admin modules come in Phase 3.
- **Security baseline:** `proxy.ts` (headers, optional admin host routing, auth redirect). See `SECURITY.md`.
- **UI:** design tokens for light and dark, studio accents (Live-Action amber, Animation violet, Advertising teal), marketing landing page, auth pages, dashboard shell, security settings.
- **Docs:** README, ENVIRONMENT-VARIABLES, SECURITY, DATABASE-DESIGN, TESTING-REPORT, `.env.example`.

**Local development DB:** the machine's PostgreSQL 18 service needs a password that wasn't available. Phase 1 used
Prisma's local Postgres, which was replaced in Phase 2 (see above). Switching to any PostgreSQL only means changing `DATABASE_URL`.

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

### Business details (from the owner, 2026-12-11)
- **Domain (confirmed):** dhanushkaperera.com. `cineforge.` for the public site, `app.cineforge.` for customers, `admin.cineforge.` for the Super Admin Panel, `api.cineforge.` for the API.
- **Target markets:** Sri Lanka, Australia, New Zealand, United Kingdom, United States, plus other supported international markets. This means multi-currency, international subscriptions and regional tax.
- **Legal company name: NOT confirmed.** It stays configurable. No registration details, address, tax number or contact info will be invented. The domain is not the company name.
- Legal documents stay **editable drafts** and are never published until company details and jurisdiction are confirmed and legally reviewed.
- Payments stay in **test mode** until the business account and gateway are verified. Pricing, tax, currency, subscription and credit rules will be configurable in the Super Admin Panel.
