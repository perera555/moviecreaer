# CINEFORGE AI — Architecture & Implementation Plan

## 1. System overview

```
                ┌──────────────────────────── Vercel ─────────────────────────────────────┐
 Browser ──────▶│ Next.js 16 app (one codebase, host-based routing via proxy.ts)          │
                │   cineforge.dhanushkaperera.com        → (marketing) route group        │
                │   app.cineforge.dhanushkaperera.com    → (app) dashboard + studios      │
                │   admin.cineforge.dhanushkaperera.com  → (admin) Super Admin Panel      │
                │   api.cineforge.dhanushkaperera.com    → /api route handlers (REST, v1) │
                └───────┬───────────────────────────┬─────────────────────────────────────┘
                        │ Prisma                    │ enqueue jobs (BullMQ)
                        ▼                           ▼
                 ┌─────────────┐             ┌─────────────┐
                 │ PostgreSQL  │◀────────────│   Redis     │
                 └─────────────┘   status    └──────┬──────┘
                        ▲                           │ consume
                        │                           ▼
                        │          ┌────────────────────────────────────┐
                        └──────────│ Worker service (Node + FFmpeg)     │
                                   │ Railway / Fly.io / ECS, NOT Vercel │
                                   │  • generation workers (adapters)   │
                                   │  • audio / subtitle workers        │
                                   │  • render/export workers (FFmpeg)  │
                                   └───────┬───────────────┬────────────┘
                                           ▼               ▼
                                 S3-compatible storage   AI provider APIs
                                 (signed URLs only)      (server-side keys)
```

**Decision:** start with one Next.js app split by route groups, plus a separate
`worker/` package in the same repo, managed as npm workspaces. Host-based
routing in `proxy.ts` keeps the subdomains separate while the code stays shared.
The admin panel can move into its own deployment later without a rewrite. This
fits the spec's "separate applications **or** properly separated deployments".

Long-running work never runs inside a request handler. Route handlers check
permissions and credits, write a `GenerationJob` / `RenderJob` row, enqueue it,
and return straight away. Clients poll or subscribe for real progress.

## 2. Repository layout (target)

```
/app
  (marketing)/            public site
  (auth)/                 login, register, verify, reset, 2FA
  (app)/dashboard/...     customer area
  (app)/studio/live-action|animation|advertising/...
  (app)/editor/[projectId]
  (admin)/admin/...       Super Admin Panel
  api/v1/...              route handlers
/src
  server/                 server-only: db, auth, rbac, services, audit, storage, queue
  server/providers/       AI adapter interfaces + one adapter per provider
  lib/                    shared types, zod schemas, utils
  components/ui/          design system
/prisma                   schema.prisma, migrations, seed.ts
/worker                   BullMQ consumers, FFmpeg pipeline
/docs                     extra documentation
proxy.ts                  host routing, auth gate, security headers
```

## 3. Core technology choices

| Concern | Choice | Reason |
|---|---|---|
| DB / ORM | PostgreSQL + Prisma | Required by the spec |
| Validation | zod | One schema each for API input, forms and env |
| Auth | Auth.js (NextAuth v5) credentials + email verification, **or** a hand-rolled session with argon2id. To be confirmed in Phase 1 against Next 16 compatibility | DB sessions, revocable |
| Password hashing | argon2id | Current best practice |
| 2FA | TOTP (`otplib`) + recovery codes | Works without SMS cost |
| RBAC | Permission strings (`customers.suspend`, `finance.refund`…) attached to roles in the DB, checked server-side | Fine-grained, auditable |
| Queue | BullMQ on Redis | Retries, backoff, progress events, cancellation |
| Storage | S3 API (R2/S3/B2) via `@aws-sdk/client-s3`, presigned PUT/GET | Provider-neutral |
| Media processing | FFmpeg in the worker container | Required by the spec |
| Timeline editor | Custom React timeline (canvas/DOM) with a JSON timeline document stored in Postgres and versioned | No suitable licence-clean drop-in |
| PDFs | `@react-pdf/renderer` or Playwright HTML→PDF in the worker | Invoices, licences, legal docs |
| Tests | Vitest (unit/integration), Playwright (E2E) | |
| Rate limiting | Redis sliding window | Shared across instances |

## 4. Data model (Phase 1 subset in **bold**)

**User, Role, Permission, UserRole, Session, VerificationToken, TwoFactorSecret,
CustomerProfile, AuditLog, SystemSetting, ConsentRecord, LegalDocument,
LegalDocumentVersion, LegalAcceptance**

Later phases add: Project (`studio` enum: LIVE_ACTION | ANIMATION | ADVERTISING, plus a
`visualStyle` enum and an explicit `mixedStyleRequested` flag), Scene, Character,
CharacterReference, UploadedAsset, BrandAsset, MediaLicence, Prompt, AIProvider,
AIModel, GenerationJob, GeneratedVideo, AudioAsset, Subtitle, VideoTimeline,
TimelineVersion, TimelineTrack, TimelineClip, RenderJob, SubscriptionPlan,
Subscription, CreditLedger/CreditTransaction, Payment, Invoice, Licence,
LicenceActivation, LicenceEvent, CopyrightComplaint, ModerationCase,
SupportTicket, TicketMessage, Notification, SocialAccount, SocialPost.

Key rules:
- Credits use an **append-only ledger**. The balance is the sum of entries. Generation runs as reserve, then capture, then release. Failed jobs release the reservation automatically.
- Every customer-owned row has `ownerId`. Every service query is scoped by the session user. Admin access goes through permission checks and is audit-logged.
- The studio and visual style are fixed on the project and copied onto each job. Adapters reject a style they cannot produce rather than swapping in another one.

Full detail will be kept in `DATABASE-DESIGN.md`.

## 5. AI provider adapter contract (Phase 6)

```ts
interface VideoProviderAdapter {
  id: string;
  capabilities(): Promise<ProviderCapabilities>; // styles, durations, ratios, i2v/t2v
  estimate(req: SceneGenRequest): Promise<CostEstimate>;
  submit(req: SceneGenRequest): Promise<{ externalJobId: string }>;
  poll(externalJobId: string): Promise<ProviderJobStatus>; // real progress only
  fetchResult(externalJobId: string): Promise<ResultFile>;
  cancel?(externalJobId: string): Promise<void>;
}
```
Only models that are `approved && enabled` in the admin provider registry can be
picked. Adapters ship only after a real test call succeeds. Until then the
provider shows as **"Not integrated"**.

## 6. Security baseline (Phase 1)

- Security headers (CSP, HSTS, frame-ancestors, referrer-policy) set in `proxy.ts`
- CSRF protection on mutations (SameSite=Lax cookies + Origin check)
- Env vars validated with zod at boot. Secrets are never sent to the client and the server modules import `server-only`
- Rate limits on auth endpoints
- Audit log for every privileged action
- Upload pipeline: presigned URLs, MIME and size allow-list, magic-byte check in the worker, rights-confirmation checkbox stored as a `ConsentRecord`

## 7. Phase 1 — Architecture & foundation (detailed plan)

| # | Task | Done when |
|---|---|---|
| 1.1 | Tooling: ESLint flat config, Prettier, strict `tsconfig` (`strict`, `noUncheckedIndexedAccess`), Vitest, Playwright, npm workspaces (`worker/`) | `npm run lint`, `typecheck` and `test` all pass |
| 1.2 | Env schema (`src/server/env.ts`) + `.env.example` + `ENVIRONMENT-VARIABLES.md` | App refuses to boot with missing or invalid env |
| 1.3 | Docker Compose for local Postgres + Redis (Windows friendly) | `docker compose up` gives working DB and Redis |
| 1.4 | Prisma schema (Phase 1 models), first migration, seed with the five admin roles + permissions + first Super Admin from env | `prisma migrate dev` + seed succeed |
| 1.5 | Auth: register, email verification, login, logout, password reset, sessions, TOTP 2FA | Integration + E2E tests pass |
| 1.6 | RBAC helpers (`requirePermission`) + `proxy.ts` host routing and route protection | Tests prove a customer cannot reach admin routes or APIs |
| 1.7 | Audit log service | Privileged actions write rows (tested) |
| 1.8 | Design system: tokens (light/dark), typography, Button/Input/Card/Dialog/Table/Toast, app shell. One accent colour per studio (Live-Action amber, Animation violet, Advertising teal) | Pages render in both themes, keyboard accessible |
| 1.9 | Marketing landing page replacing the starter page | Builds with no errors |
| 1.10 | Docs: README (Windows + VS Code setup), SECURITY.md, DATABASE-DESIGN.md, TESTING-REPORT.md | Docs reflect the real state |

**Phase 1 exit gate:** `npm run build` succeeds, all tests pass, and the
TESTING-REPORT is updated with real results.

## 8. Phase roadmap

**Re-ordered 2026-12-11 at the owner's request: reach "idea + photo → finished video" first.**
The 14 phases are unchanged in content; only the order moved, so the core customer journey works end to end early.

| # | Phase | Status | Outcome for the customer |
|---|---|---|---|
| 1 | Foundation (DB, auth, 2FA, RBAC, admin PIN) | ✅ | Secure accounts |
| 2 | Customer dashboard + one-screen Create (idea + photos/logo) | ✅ | Describe an idea and attach pictures |
| 3 | Super Admin essentials: **AI provider registry + encrypted keys**, customers, settings, audit | ✅ | Admin can connect an AI service safely |
| 4 | **AI video generation**: provider adapter, job queue, progress, **"Generate my video"** button, results player + download | ✅ Runway adapter (Kling 4 photo-as-character, Gen-4.5 first frame); live test needs the owner's key | **First real video from the idea + photo** |
| 5 | AI Creative Director: photos + idea → scene plan to approve/edit, scene-by-scene generation | ✅ Claude adapter; live test needs the owner's key | Better, multi-scene videos |
| 6 | Studio specifics (Live-Action / Cartoon / Advertisement presets, logo end-cards, characters) | ✅ | Studio-quality results |
| 7 | Audio: voice-over (ElevenLabs) + subtitles; music/SFX later | ✅ voice-over (live check pending: owner adds key) | Videos with sound |
| 8 | Rendering & export (join scenes, titles, formats for YouTube/Reels/TikTok) | ✅ ffmpeg export of the saved timeline (tested with a real render) | Longer finished films |
| 9 | Payments & credits (test mode until the business account is verified) | ✅ credits, ledger, refunds, packs; gateway slot (live payments OFF until verified) | Paid plans |
| 10 | Timeline editor | ✅ order, trims, transitions, text, music, volumes, preview (single music track; export is Phase 8) | Fine-tune edits |
| 11 | Social centre (publish/share) | ✅ format checks, captions, private share links (direct posting not connected) | Post directly |
| 12 | Licensing & Legal Centre (drafts until legal review) | ✅ 8 drafts, versioning, publish gate (nothing published yet) | Clear usage rights |
| 13 | Security & compliance hardening | ✅ full CSP, paid-action rate limits, account deletion (pen test pending) | Production-ready security |
| 14 | Production deployment (cineforge.dhanushkaperera.com) | ✅ Docker + Caddy deployment files and guide (first run on the VPS pending) | Live site |

Each phase must pass its tests before the next one starts (spec §21–23). No video is ever faked: generation
appears only when a real provider with commercial-use rights is connected and has passed a real test call.
