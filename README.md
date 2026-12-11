# CINEFORGE AI

Commercial AI production platform for **live-action movies**, **cartoons & animation** and
**business advertisements**, with a professional multitrack editor.

> **Status:** Phase 1 (foundation) is complete and tested. The production studios, AI generation,
> editor, billing and other modules are **not built yet**. See [DEVELOPMENT-REPORT.md](DEVELOPMENT-REPORT.md)
> for exact status and [ARCHITECTURE.md](ARCHITECTURE.md) for the plan.

## Stack

Next.js 16 (App Router, Turbopack, Cache Components) · React 19 · TypeScript (strict) · Tailwind CSS 4 ·
PostgreSQL + Prisma 7 · zod · argon2id · TOTP 2FA · Vitest

## Setup on Windows (VS Code)

**Requirements:** Node.js 22+ (tested with 24.18), npm 11, Git, VS Code. Recommended VS Code extensions:
ESLint, Prisma, Tailwind CSS IntelliSense.

```powershell
git clone https://github.com/perera555/moviecreaer.git
cd moviecreaer
npm install                      # also runs `prisma generate`
copy .env.example .env           # then fill in values (see ENVIRONMENT-VARIABLES.md)
```

### Database

The quickest option needs no PostgreSQL install and no password. It uses Prisma's local Postgres:

```powershell
npm run db:dev                   # starts a local Postgres in the background and prints DATABASE_URL
# paste that URL into .env as DATABASE_URL
npm run db:migrate               # applies migrations
npm run db:seed                  # roles, permissions and the first Super Admin (from SEED_* vars)
```

You can also use your own PostgreSQL (for example a local PostgreSQL 18 service, Neon or Supabase). Put its
connection string in `DATABASE_URL` and run the same migrate and seed commands.

### Run

```powershell
npm run dev                      # http://localhost:3000
```

- Customer sign-up: `/register`. In development, verification and reset emails are printed in the terminal
  running `npm run dev` and stored in the `EmailOutbox` table.
- Super Admin panel: `/admin`. Tab 1: sign in with the seeded Super Admin email and password. Tab 2: enter
  `ADMIN_PIN`. The unlock lasts 12 hours per session. Turn on 2FA under Dashboard → Security.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server |
| `npm run lint` | ESLint (flat config) |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest unit and integration tests (needs the database running and seeded) |
| `npm run db:dev` | Start the local Prisma Postgres server |
| `npm run db:migrate` | Create/apply migrations in development |
| `npm run db:deploy` | Apply migrations in production |
| `npm run db:seed` | Sync roles/permissions and create the first Super Admin |

## Documentation

[ARCHITECTURE.md](ARCHITECTURE.md) · [DEVELOPMENT-REPORT.md](DEVELOPMENT-REPORT.md) ·
[DATABASE-DESIGN.md](DATABASE-DESIGN.md) · [SECURITY.md](SECURITY.md) ·
[ENVIRONMENT-VARIABLES.md](ENVIRONMENT-VARIABLES.md) · [TESTING-REPORT.md](TESTING-REPORT.md)
