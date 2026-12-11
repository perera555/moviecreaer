# Database design

PostgreSQL with Prisma 7 (`prisma/schema.prisma`, client generated to `src/generated/prisma`, driver adapter
`@prisma/adapter-pg`). Migrations live in `prisma/migrations`. Never edit an applied migration; create a new one.

## Phase 1 models

| Model | Purpose | Key constraints / indexes |
|---|---|---|
| `User` | Account, password hash, status, 2FA state, lockout counters | `email` unique (lower-cased); index on `status`, `createdAt` |
| `CustomerProfile` | Company, country, timezone, locale | 1:1 with User (`userId` unique), cascade delete |
| `Session` | Server-side sessions (token hash only), `pending2fa`, `adminUnlockedAt` | `tokenHash` unique; index on `userId`, `expiresAt` |
| `AuthToken` | Email-verification and password-reset tokens (hashed, single-use) | `tokenHash` unique; index on (`userId`, `type`) |
| `RecoveryCode` | Hashed 2FA recovery codes | index on `userId` |
| `Role`, `Permission`, `RolePermission`, `UserRole` | RBAC | `Role.key`, `Permission.key` unique; composite PKs on join tables |
| `AuditLog` | Append-only security and admin trail | index on (`actorId`, `createdAt`), (`action`, `createdAt`), (`targetType`, `targetId`) |
| `SystemSetting` | Key/value platform settings (maintenance mode etc.) | PK `key` |
| `RateLimitBucket` | Fixed-window counters | PK `key` |
| `EmailOutbox` | Record of every email (dev outbox and provider sends) | index on (`to`, `createdAt`) |
| `ConsentRecord` | Terms/privacy/upload-rights/likeness/voice consents with IP and UA | index on (`userId`, `type`) |
| `LegalDocument`, `LegalDocumentVersion` | Version-controlled legal drafts (`DRAFT` → `IN_REVIEW` → `APPROVED` → `PUBLISHED`) | (`documentId`, `version`) unique |
| `LegalAcceptance` | Which user accepted which exact version, and when | (`userId`, `versionId`) unique; versions cannot be deleted once accepted (`Restrict`) |

The role and permission catalogue lives in code (`src/server/rbac/catalog.ts`). `npm run db:seed` syncs it into the
database and is idempotent.

## Planned (later phases)

Projects (with an immutable `studio`: LIVE_ACTION | ANIMATION | ADVERTISING, a `visualStyle` and a `mixedStyleRequested` flag),
scenes, characters, assets with a media-licence register, AI providers/models, generation and render jobs, the timeline
(versioned JSON document plus tracks and clips), the credit ledger (append-only, reserve/capture/release), subscriptions,
payments, invoices, licences, complaints, moderation, support and notifications. See ARCHITECTURE.md §4.
