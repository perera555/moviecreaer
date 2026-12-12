# CINEFORGE AI

Commercial AI production platform for **live-action movies**, **cartoons & animation** and
**business advertisements**, with a professional multitrack editor.

> **Status:** Phases 1–2 (foundation, customer dashboard) are complete and tested. The production
> studios, AI generation, editor, billing and other modules are **not built yet**. See
> [DEVELOPMENT-REPORT.md](DEVELOPMENT-REPORT.md) for exact status and [ARCHITECTURE.md](ARCHITECTURE.md) for the plan.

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

If PostgreSQL is installed (for example PostgreSQL 18 on Windows), create a **private project cluster**. It
uses the installed binaries but its own data folder (`%LOCALAPPDATA%\cineforge\pgdata`) and port (5434), so it
never touches your existing PostgreSQL service and needs no existing password:

```powershell
npm run db:local:init            # one time: creates the cluster + "cineforge" DB, writes DATABASE_URL to .env
npm run db:migrate               # applies migrations (prisma migrate deploy)
npm run db:seed                  # roles, permissions, first Super Admin and optional demo customer (SEED_* vars)
```

After a reboot run `npm run db:local:start` (`db:local:stop` and `db:local:status` also exist).
Overrides: `PG_BIN`, `PG_DATA`, `PG_PORT`.

You can also use any other PostgreSQL (Neon, Supabase, your own server): put its connection string in
`DATABASE_URL` and run the same migrate and seed commands. `npm run db:dev` (Prisma's PGlite server) still works
for quick reads but is **not recommended**: it allows effectively one connection and drops under concurrent load.

### Run

```powershell
npm run dev                      # http://localhost:3000
```

- Customer sign-up: `/register`. In development, emails are not really sent: open **http://localhost:3000/dev/mail**
  to click verification and reset links. Or sign in with the seeded demo customer (`SEED_DEMO_CUSTOMER_*` in `.env`).
- **Slow dev server on Windows?** If Next.js logs "Slow filesystem detected", add the project folder to
  Windows Security → Virus & threat protection → Exclusions.
- Super Admin panel: `/admin`. Tab 1: sign in with the seeded Super Admin email and password. Tab 2: enter
  `ADMIN_PIN`. The unlock lasts 12 hours per session. Turn on 2FA under Dashboard → Security.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server |
| `npm run lint` | ESLint (flat config) |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest unit and integration tests (needs the database running and seeded) |
| `npm run test:e2e` | Playwright browser tests in Microsoft Edge (run `npm run build` first) |
| `npm run db:new-migration -- <name>` | Generate a migration by diffing the live DB against the schema |
| `npm run db:local:init` / `start` / `stop` / `status` | Private project PostgreSQL cluster (port 5434) |
| `npm run worker` | Generation worker: runs queued AI video jobs (keep it running next to the web server) |
| `npm run db:migrate` | Apply migrations (`prisma migrate deploy`) |
| `npm run db:seed` | Sync roles/permissions and create the first Super Admin |

## Documentation

[ARCHITECTURE.md](ARCHITECTURE.md) · [DEVELOPMENT-REPORT.md](DEVELOPMENT-REPORT.md) ·
[DATABASE-DESIGN.md](DATABASE-DESIGN.md) · [SECURITY.md](SECURITY.md) ·
[ENVIRONMENT-VARIABLES.md](ENVIRONMENT-VARIABLES.md) · [TESTING-REPORT.md](TESTING-REPORT.md) ·
[API-DOCUMENTATION.md](API-DOCUMENTATION.md) · [AI-PROVIDER-INTEGRATION.md](AI-PROVIDER-INTEGRATION.md)
