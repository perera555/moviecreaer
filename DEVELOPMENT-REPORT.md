# CINEFORGE AI — Development Report

This file tracks what is actually built, tested and pending. Nothing is listed
as complete until it has been implemented **and** tested.

## Status summary

| Phase | Name | Status |
|---|---|---|
| 0 | Project inspection and planning | ✅ Done (this document + `ARCHITECTURE.md`) |
| 1 | Architecture and foundation | ✅ Done and tested (see below and `TESTING-REPORT.md`) |
| 2 | Customer dashboard (projects, media library, settings) | ✅ Done and tested |
| 3 | Super Admin essentials + admin APIs | ✅ Done and tested (see below) |
| 4 | AI video generation (Runway) | ✅ Built and tested. **Live check pending:** the owner adds the Runway key and runs "Test connection" |
| 5 | AI Creative Director (Claude) + photo → multi-scene movie | ✅ Built and tested. **Live check pending:** the owner adds the Anthropic key |
| 6 | Studio presets + Characters | ✅ Built and tested (see below) |
| 7 | Voice-over (ElevenLabs) + subtitles | ✅ Built and tested. **Live check pending:** the owner adds the ElevenLabs key. Background music / sound effects are not built yet (no music provider chosen) |
| 8 | Rendering & export | ✅ Built and tested, including a real ffmpeg 9.1 export (video + voice + music + dissolve + text + subtitles) |
| 9 | Payments & credits | ✅ Credits, ledger, charging/refunds, packs, admin tools, gateway slot. **Live payments OFF** until the owner's business account + gateway are verified (`PAYMENTS.md`) |
| 10 | Timeline editor | ✅ Built and tested: order, trims, transitions, text, music, volumes, preview. Export to one file is Phase 8 |
| 11 | Social media | ✅ Built and tested: platform format checks, caption limits, private share links. **Direct posting not connected** (needs each platform to approve an app) |
| 12 | Licensing & Legal Centre | ✅ Built and tested. 8 **draft** documents; nothing is public until the owner confirms the company name and a lawyer reviews each one |
| 13 | Security & compliance hardening | ✅ Full CSP, rate limits on paid actions, self-service account deletion. External penetration test still recommended before launch |
| 14 | Deployment | ✅ Docker deployment for one VPS written (Dockerfile, compose, Caddy HTTPS, health check, deploy + backup scripts, DEPLOYMENT.md). **Not yet run:** Docker isn't installed on the development PC; first real run is on the VPS |

## Phase 14 deliverables (2026-12-13): deployment (VPS + Docker, chosen by the owner)

- `Dockerfile` (Node 24, one image for web + worker + migrations; ffmpeg and DejaVu fonts included; runs
  as the non-root `node` user; no secrets baked in) and `.dockerignore` (keeps `.env*`, storage and
  `.git` out of the build).
- `docker-compose.yml`: `caddy` (HTTPS for `cineforge.`, `app.`, `admin.`, `api.` of the domain;
  only public ports), `web`, `worker`, `db` (PostgreSQL 18), `migrate` (runs `prisma migrate deploy`
  before web/worker start). Web and worker share the `storage` volume.
- `GET /api/health` (database check; reveals nothing else) used by Docker and `deploy/deploy.sh`.
- `deploy/deploy.sh` (backup → pull → build → migrate → restart → health check) and `deploy/backup.sh`
  (daily `pg_dump` + storage archive, 14 days kept). Restore steps in `DEPLOYMENT.md`.
- `DEPLOYMENT.md`: server, DNS records, settings, first start, first Super Admin, go-live checklist,
  updates, rollback, backups. `.env.production.example` lists every production setting.
- **Honest status:** Docker was not available on the development PC, so the image and stack were **not
  built or run here**. The app itself passes tests and a production build; the first real run is on the
  VPS (`DEPLOYMENT.md` step 5).

## Phase 8 deliverables (2026-12-13): rendering & export

- **Video editor → "Export my movie (MP4)"**: the worker (`npm run worker`) renders the **saved** timeline
  with ffmpeg into one MP4 (H.264 + AAC, 30 fps): trims, cuts / fade-from-black / dissolves (xfade +
  acrossfade), on-screen text (drawtext), each scene's voice-over at the chosen volume, looping background
  music mixed underneath, and a soft subtitle track (mov_text) re-timed for trims and dissolves. Sizes:
  16:9 1920×1080, 9:16 1080×1920, 1:1 1080×1080, 4:5 1080×1350, 4:3 1440×1080. The file is stored in the
  media library and downloadable from the editor. Social share links keep playing the scenes.
- One export per project at a time; 10 exports per hour per user; max 50 scenes and 200 MB per export;
  25-minute time limit; ffmpeg runs without a shell in a temp folder that is deleted afterwards. Exports are
  free for now (our server time); a credit price can be added later.
- The worker runs generation and export in separate loops, so a long export never delays video generation.
- **Needs ffmpeg on the server** (`FFMPEG_PATH` or `ffmpeg` on PATH). Without it, the editor says export
  isn't available. On-screen text needs a font (`RENDER_FONT_FILE` or a common system font); without one
  the text is skipped and the export says so.
- **Honest limits:** sound in the AI-generated clips themselves is not used (voice-over + music only); one
  music track; burned-in subtitles are not offered (soft subtitles + the .vtt download instead).
- Tests: `tests/phase8.render.test.ts` (command plan, layout, subtitle timing) and
  `tests/phase8.integration.test.ts` (real render with generated test clips; passes with ffmpeg 9.1 on this machine; skips itself where ffmpeg is missing).

## Phase 11 deliverables (2026-12-13): social media

- **Dashboard → Social media**: pick a movie and see whether its screen shape and finished length fit
  YouTube, YouTube Shorts, TikTok, Instagram Reels, Facebook Reels and LinkedIn; write one caption checked
  live against each platform's character and hashtag limits; copy it. Platform limits are starting
  values, **not verified live**, and are labelled as guidance (`src/server/social/platforms.ts`).
- **Private share links** (`/watch/{token}`): created only after the owner confirms they have the right
  to share and everyone shown agreed; 1/7/30/90-day expiry; revocable; view count; max 5 active per
  project; 256-bit token stored only as a SHA-256 hash and shown once; pages are `noindex`. Through a
  link only that project's finished scene videos and voice-overs can be streamed
  (`/api/v1/share/{token}/{assetId}`, rate-limited per IP). Links stop working when revoked, expired,
  the project is deleted, or the owner's account is not active. The watch page says the movie is AI-generated.
- **Direct posting is not connected**: YouTube, TikTok, Instagram, Facebook and LinkedIn each require the
  owner to register a developer app and pass the platform's review. Shown honestly as "not connected".
- Tests: `tests/phase11.integration.test.ts`; the customer browser test visits the Social centre.

## Phase 10 deliverables (2026-12-13): timeline editor

- **Project → "Open in the video editor"** (`/dashboard/projects/{id}/editor`): drag (or arrow keys) to
  re-order scenes, trim the start/end of each clip, choose a transition (cut, fade from black, dissolve),
  add on-screen text, mute a scene's voice-over, pick background music from the customer's **own uploaded**
  audio, set music and voice volume, toggle subtitles, and preview it all together. Unsaved changes warn
  before leaving.
- Stored as `Project.timeline` (JSON, validated with zod on read and write); scene order stays in
  `Scene.position`. The server re-checks ownership, that the order lists exactly the project's scenes, that
  trims leave at least 0.5 s, and that music is the user's own non-generated audio. Saves are audited.
- **Honest limits:** the edits are applied in the browser preview. Producing one downloadable movie file
  with these edits (and burned-in text/music) needs the Phase 8 render service (ffmpeg). Only one music
  track; no multi-track audio mixing or keyframes yet.
- Tests: `tests/phase10-13.integration.test.ts`.

## Phase 12 deliverables (2026-12-13): Licensing & Legal Centre (drafts only)

- **Admin → Legal Centre**: 8 starting drafts (Terms of Service, Privacy Policy, Acceptable Use,
  Commercial Licence, Credits & Refunds, Likeness & Voice Consent, Cookie Policy, Responsible Disclosure).
  Every draft starts with "DRAFT — not in force" and uses `[to be confirmed]` placeholders; **no company
  registration details, addresses or tax numbers were invented**.
- Versioning: editing a published/approved document creates a new draft version. Workflow
  DRAFT → IN_REVIEW → APPROVED → PUBLISHED → ARCHIVED; publishing archives the previous version.
- **Publishing is blocked** until: the legal company name is confirmed in settings, a lawyer review is
  ticked, and no placeholders or DRAFT banner remain. Public pages (`/legal`, `/legal/{slug}`) show only
  published versions; nothing is public today.
- Permissions: `legal.view` / `legal.manage`. Markdown is rendered by a small React-only renderer (no HTML injection).
- Tests: `tests/phase12.integration.test.ts`.

## Phase 13 deliverables (2026-12-13): security & compliance hardening

- **Full Content-Security-Policy** (`proxy.ts`): everything `'self'`; no third-party scripts, frames
  or connections. Inline scripts are allowed because partially prerendered pages cannot carry per-request
  nonces (documented in `SECURITY.md`).
- **Rate limits on paid actions** (per user, 10 minutes): plan 10, generate 20, voice-over 20,
  timeline saves 60, checkout 10. On top of credits and the daily generation limit.
- **Account deletion** (Settings → Delete my account): password + typing DELETE. Deletes files,
  projects, scenes, jobs, characters, profile, sessions and 2FA; keeps the de-identified account row so
  the credit ledger, orders, consent records and audit log stay consistent (retention periods to be
  confirmed by a lawyer). Staff accounts can't self-delete. Data export already existed (Phase 2).
- **Still recommended before launch:** an external penetration test, malware scanning for uploads,
  Redis-backed rate limits when running more than one server, and backups (Phase 14).
- Tests: `tests/phase10-13.integration.test.ts`.

## Phase 7 deliverables (2026-12-12): voice-over + subtitles (ElevenLabs, chosen by the owner)

- **Voice adapter contract** (`src/server/ai/voice.ts`) and **ElevenLabs adapter**
  (`src/server/ai/adapters/elevenlabs.ts`), written against the official API reference (checked
  2026-12-12): text-to-speech *with timestamps* (`POST /v1/text-to-speech/{voice_id}/with-timestamps`,
  header `xi-api-key`), voices (`GET /v2/voices`), key check (`GET /v1/user/subscription`, free).
  Per-model character limits are enforced before sending.
- **Admin → AI providers → Quick setup → ElevenLabs**: models `eleven_v4` (90+ languages; Sinhala and
  Tamil listed) at 8 credits / 1,000 characters and `eleven_flash_v2_5` at 4 credits / 1,000 characters
  (starting prices, editable). Created NOT approved; the owner adds the key, runs Test connection and approves.
- **Voice cloning is off**: cloned/professional voices are filtered out; only ready-made voices are offered.
- **Project page, step 4 "Voice-over & subtitles"**: pick narrator voice (with preview), language, see
  the total credits, tick to confirm. Each scene's narration becomes an MP3 in the media library plus
  WebVTT subtitles from word timings. Customers are charged per scene; a failed scene is refunded. Editing
  a narration line marks that scene as needing a new voice-over.
- **Movie preview** plays each scene's voice-over in sync with its clip and shows subtitles.
  `GET /api/v1/projects/{id}/subtitles` returns the whole movie's subtitles (owner only; `?download=1`).
- **Honest limits:** Sinhala support is listed for `eleven_v4` only — confirm with a live test before
  advertising it. Music and sound effects need a separate provider decision. Joining audio into one
  exported file is Phase 8 (ffmpeg).
- Note for Phase 13 (CSP): the player uses `data:` subtitle tracks and ElevenLabs preview audio URLs.
- Tests: `tests/phase7.voice.test.ts` (request shapes, word timings, WebVTT) and
  `tests/phase7.integration.test.ts` (availability gating, quote, ownership, charge + refund, retry only
  missing scenes, subtitles with scene offsets).

## Phase 6 deliverables (2026-12-12): studio presets + characters

- **Studio presets** (`src/server/studios/presets.ts`): 11 one-click templates across the three studios
  (travel movie, family memories, action short, documentary, 3D cartoon adventure, anime-inspired short,
  kids' story, product ad, hotel ad, social reel, brand story). A preset pre-fills style, screen shape,
  length and genre in Create, shows a photo tip, and gives the AI Creative Director a scene structure and
  a camera/lighting "look". Everything stays editable. Presets are validated against their studio.
- **Characters** (`src/server/studios/characters.ts`, `/dashboard/characters`): named people, mascots
  or products with a description and up to 4 of the customer's own uploaded photos (never another
  customer's, never AI-generated). Up to 50 per customer; create/edit/delete are audited.
- **Casting**: up to 4 characters per project (picked in Create; copied when a project is duplicated;
  removed from casts when a character is deleted). The Creative Director receives cast photos first,
  labelled with the character's name, plus a cast list with descriptions, so each character keeps the
  same look in every scene.
- **Limitation (honest):** identity consistency depends on the video model. Runway `kling_4` takes up to
  10 reference images; models without reference support fall back to "start from this photo".
- Tests: `tests/phase6.integration.test.ts` (presets validity, preset/studio mismatch refused, ownership
  checks, cast limits, director prompt contents, duplicate/delete behaviour).
- Fixed along the way: the admin **Lock** button now re-renders the admin layout (previously the
  locked page could keep showing the unlocked navigation until reload).

## Phase 9 deliverables (2026-12-12): credits & payments

- **Credit ledger** (`CreditLedger`):
  - Append-only (a database trigger blocks edits), with the balance cached on the user.
  - CHECK constraints: the balance is never negative, entries are non-zero, packs and orders are positive.
- **Paying for AI:** each job is charged its quoted credits in the same transaction that creates it.
  - Refunded exactly once if it fails or is cancelled (locked check).
  - Planning a movie is charged too, and refunded if the AI fails.
  - "Generate my movie" checks the **total** before starting any scene.
  - Staff tests are free. Models without a price can't be used by customers.
- **Customer:** Credits & billing page with the balance, packs in the chosen currency, history and payments. The project page shows the balance next to the cost.
- **Admin:** Payments & credits page with:
  - totals;
  - packs, with prices per currency stored in minor units;
  - recent activity and orders.

  The customer page offers gifts and corrections, always with a reason, permission-checked and audited. Settings has welcome credits and the guarded "Take live payments".
- **Payment gateway slot:**
  - Hosted checkout and webhook-only crediting.
  - The amount and currency must match the order. Orders are credited once.
  - **No gateway is installed.** Live payments can't be switched on without a live gateway and a confirmed legal company name.
- **Tests:** `tests/phase9.integration.test.ts` (16 tests) cover:
  - the negative-balance guard and append-only ledger;
  - admin rules;
  - charge, refund on failure (once) and refund on cancel;
  - staff not charged, unpriced models;
  - the welcome bonus given once;
  - pack pricing, purchase refused without a gateway, live switch refused;
  - test-gateway purchase credited once, amount mismatch rejected.
- **Bug found and fixed by the tests:** deleting a staff account that had gifted credits was blocked by the append-only guard. Now only that one change (clearing the staff link) is allowed.

## Phases 4 + 5 deliverables (2026-12-12): Runway + Claude, photo → AI movie

The owner chose **Runway Developer API** (video) and **Claude / Anthropic API** (writing). Both adapters were written
against the official docs (API reference, input limits, pricing and terms, checked 2026-12-12). See
`AI-PROVIDER-INTEGRATION.md`.

- **Runway adapter** (`src/server/ai/adapters/runway.ts`)
  - **Kling 4:** customer photos become *character/object references*, so the model creates **new scenes** featuring the person, product or place (e.g. "me walking on a tropical beach"). It does not animate the still photo.
  - **Gen-4.5:** the photo is the *first frame* and is brought to life (hotel and product shots, logo end card).
  - Photos up to 5 MB encoded are sent as data URIs; larger ones use Runway's ephemeral upload.
  - Unknown models, screen shapes or modes are **refused, never guessed**.
  - Results are downloaded immediately, because Runway URLs expire in 24–48 h.
  - "Powered by Runway" attribution is shown, as Runway's terms require.
- **Claude adapter** (`src/server/ai/adapters/anthropic.ts`)
  - Uses the official `@anthropic-ai/sdk` with model `claude-opus-5-5`.
  - Photos are sent as images (vision). Structured JSON output is re-validated with zod.
  - Server-side refusal fallback is on.
- **Provider-agnostic design:** `VideoAdapter` and `LlmAdapter` registries. Add Google Veo or others as new adapter files. The admin picks providers and models in Admin → AI providers.
- **Keys:** entered only in Admin → AI providers and stored encrypted. **Test connection** makes a free real call (Runway credit balance, Anthropic model list). Success sets the provider ACTIVE; failure sets TESTING.
- **Quick setup:** one-click Runway and Claude records, pre-filled from the docs. They start not approved and not active.
- **AI Creative Director** (`src/server/ai/director.ts`)
  - Studies the photos, shows the customer "What the AI saw in your photos", and plans 1–12 scenes.
  - Each scene has a prompt that repeats the subject's look, the photos it uses, a mode (REFERENCE / FIRST_FRAME / NONE), a length and narration.
  - The AI's output is validated: unknown photo numbers are dropped, lengths are clamped to the model, and the mode is downgraded when the model can't use references.
- **Scenes** (`Scene` table)
  - The customer can edit, add, delete and reorder scenes.
  - Only their own, non-generated photos can be referenced.
  - Each scene is generated as its **own clip** and can be **re-made** on its own.
  - Original photos stay in the media library.
- **Cost approval:** planning and generating both show the credit cost (the whole movie, or one scene) and require a ticked confirmation. The server re-checks the limits.
- **Watch your movie:** plays the finished scene clips in order.
  - **Not yet:** one combined file with voice and music. That needs Phase 7 (voice), Phase 8 (rendering with ffmpeg, not installed yet) and Phase 10 (timeline editor).
- **Honest limitations shown to customers:** the provider does not guarantee the person's likeness in every scene.
- **Tests:** `tests/phase5.integration.test.ts` (12 tests).
  - Covers the Runway request shapes, the live connection-test rules, the Creative Director with a stand-in writing AI (no paid calls), scene ownership, the total quote, scene-by-scene generation with photo references, re-making one scene, and the database guards.
  - Phase 4 tests were updated for the new adapter contract.
- **E2E fix:** another local app was using port 3200, so the browser tests now run on port 3417 and never reuse a running server.

**Owner-requested UX update (2026-12-11):** one-screen Create (what you're making → your idea → your photos/logo,
other settings pre-filled under "More options"), files linked to projects, project page with "Your idea", your files
and a "Generate my video" button (disabled until a real AI video provider is connected), show/hide password,
"Remember me" (30-day sign-in; only the email is remembered on the device), and a repeat sign-up of an unverified
email now re-sends a working verification link.

## Phase 4 deliverables (2026-12-12): generation pipeline

- **Generation jobs** (`GenerationJob`): queued → running → succeeded / failed / cancelled, with progress, attempts and the error text.
  - Each job keeps a snapshot of the provider and model, so its history survives registry changes.
  - Database CHECKs guard progress (0–100), duration (> 0) and cost (≥ 0).
- **Adapter contract** (`src/server/ai/adapters.ts`): `testConnection`, `submit` and `poll`.
  - The decrypted key is passed per call on the server only.
  - **No adapter is installed yet.** The first one is built once the owner chooses a provider.
  - Nothing is simulated: with no adapter, the project page says no AI video service is connected.
- **Worker** (`npm run worker`):
  - Jobs are leased with `FOR UPDATE SKIP LOCKED`, so several workers are safe.
  - Up to 3 attempts per job.
  - The provider's output is streamed into storage with a 200 MB cap and its real type is checked.
  - The result is saved as the customer's video (`generated = true`) on the project.
- **Spending protection** (Admin → Settings → AI generation):
  - Customer generation is **off by default** until payments exist (Phase 9).
  - There is a per-customer daily limit (default 3).
  - Staff can always run test generations.
- **Project page:**
  - "Generate my video" picks an available model and shows the length and credit cost; the customer must confirm before anything starts.
  - "Your videos" shows live progress (auto-refresh), cancel, errors, a player and a download link.
- **Tests:** 11 integration tests using a stand-in adapter registered only inside the test process. They cover:
  - submit → poll → store
  - failures and the daily limit
  - cancelling, and a provider disabled mid-job
  - owner-only requests and the database guards

(The Runway and Claude adapters were added the same day; see the Phases 4 + 5 section above.)

## Phase 3 deliverables (2026-12-12)

- **Admin shell:** every `/admin/*` page sits behind password (plus 2FA if on), then the PIN. The sidebar shows only the sections the staff role allows, and every page re-checks its permission on the server.
- **Overview:** real counts for customers, activity, projects per studio, storage, failed sign-ins and database health. Revenue, subscriptions, jobs and provider costs show "Not available yet" and are never invented.
- **Customers:** search and filter, 25 per page. The detail page offers:
  - editing of name, company and country only (email, password and 2FA stay with the customer)
  - suspend with a required reason, which signs the account out everywhere, and reactivate
  - staff role grant and revoke
  - viewing a customer's projects, which writes an audit entry each time
- **Safety rules:**
  - You can't suspend yourself or the last Super Admin.
  - The Customer role, your own Super Admin role and the last Super Admin role can't be removed.
  - A role can't be granted to an unverified email.
  - Revoking a role re-locks that user's admin panel.
- **AI providers:** a registry with commercial-use status, terms, pricing and data-retention notes, and a verification date.
  - API keys are encrypted and write-only (only the last 4 characters are shown).
  - Approval requires commercial use = Allowed, a terms URL and a verification date. A database CHECK backs this up.
  - "Active" is reserved for providers whose adapter passed a real test.
  - Models can't be approved before their provider.
  - The connection test reports honestly that no adapter exists yet.
- **Settings:**
  - Platform name and support email.
  - The legal company name, which stays "to be confirmed" and is never invented.
  - Supported currencies (LKR, AUD, NZD, GBP, USD, EUR) and the default currency.
  - Registrations on/off and maintenance mode, both enforced: registration is blocked, and customers see the maintenance page while staff keep access.
- **Audit log:** filter by action prefix, actor and date range, 50 per page. Entries are read-only.
- **Staff & roles:** the staff list with 2FA status, plus each role's permissions.
- **Admin API (read-only):** `/api/v1/admin/metrics`, `/customers` and `/audit-logs`. See `API-DOCUMENTATION.md`.
- **Docs:** `API-DOCUMENTATION.md` and `AI-PROVIDER-INTEGRATION.md`.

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
