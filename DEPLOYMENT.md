# Deployment — CINEFORGE AI on one VPS with Docker (Phase 14)

This is the owner's step-by-step guide to putting CINEFORGE AI live at
`cineforge.dhanushkaperera.com`. It runs everything on one Linux server with Docker:

| Container | What it does |
|---|---|
| `caddy` | HTTPS with free Let's Encrypt certificates (renewed automatically), reverse proxy. The only public ports (80, 443) |
| `web` | The Next.js app (`next start`) |
| `worker` | AI video generation, voice-over jobs and movie export (ffmpeg is in the image) |
| `db` | PostgreSQL 18, data in the `pgdata` volume |
| `migrate` | Applies database migrations on every deploy, then exits |

Files: `Dockerfile`, `docker-compose.yml`, `deploy/Caddyfile`, `deploy/deploy.sh`, `deploy/backup.sh`,
`.env.production.example`. Health check: `GET /api/health` returns `{"status":"ok"}`.

> **Status:** these files were written and reviewed, and the app itself passes the full test suite and a
> production build. Docker was **not** available on the development PC, so the image and the stack have
> **not yet been built or run**; the first real run is step 5 below. Report any error output and it will be fixed.

## 1. Rent a server

Any provider works (for example DigitalOcean, Hetzner, Vultr, AWS Lightsail). Suggested start:

- **Ubuntu 24.04 LTS**, 2 vCPU, **4 GB RAM** (movie export with ffmpeg needs memory), 80 GB disk.
- Choose a region near most customers (for Sri Lanka / Australia / NZ, Singapore or Sydney).
- Add your SSH key when creating it. Turn on the provider's automatic snapshots if offered.

## 2. Point the domain at the server (DNS)

Where `dhanushkaperera.com`'s DNS is managed, add four **A records** to the server's IPv4 address
(and AAAA records if the server has IPv6):

| Name | Type | Value |
|---|---|---|
| `cineforge` | A | server IP |
| `app.cineforge` | A | server IP |
| `admin.cineforge` | A | server IP |
| `api.cineforge` | A | server IP |

Wait until `ping app.cineforge.dhanushkaperera.com` shows the server IP (minutes to a few hours).
Caddy can only get certificates after DNS points to the server.

## 3. Prepare the server (once)

```bash
ssh root@SERVER_IP
apt update && apt -y upgrade
# Docker (official convenience script) + firewall
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw --force enable
# Automatic security updates
apt -y install unattended-upgrades && dpkg-reconfigure -f noninteractive unattended-upgrades
# Get the code
git clone https://github.com/perera555/moviecreaer.git /opt/cineforge
cd /opt/cineforge
```

Recommended: create a non-root user for day-to-day work and disable password SSH logins.

## 4. Fill in the settings

```bash
cp .env.production.example .env.production
nano .env.production        # fill in every value (see the comments in the file)
chmod 600 .env.production
```

- `POSTGRES_PASSWORD`: letters and digits only — `openssl rand -hex 24`.
- `ENCRYPTION_KEY`: a **new** key — `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
  (or `openssl rand -base64 32`). Keep a copy in your password manager: without it, saved AI provider keys
  and 2FA secrets can't be decrypted.
- `ADMIN_PIN`: your own, 6+ digits.
- Email: create a Resend account, verify the sending domain, put the API key in `RESEND_API_KEY`.

## 5. First start

```bash
./deploy/deploy.sh
```

This builds the image (first time ~5–10 minutes), starts the database, applies all migrations, starts
the app, worker and Caddy, and waits for `/api/health`. Then create the first Super Admin:

```bash
docker compose --env-file .env.production run --rm migrate npx prisma db seed
```

Afterwards, remove `SEED_SUPERADMIN_PASSWORD` from `.env.production`.

Open `https://app.cineforge.dhanushkaperera.com`, sign in as the Super Admin, turn on 2FA (Security page),
then open `https://admin.cineforge.dhanushkaperera.com` and unlock with the PIN.

## 6. Go-live checklist

- [ ] HTTPS works on all four hosts; `https://app.…/api/health` shows `{"status":"ok"}`.
- [ ] Super Admin signed in with **2FA on**; `ADMIN_HOST` set so the admin panel is only on `admin.…`.
- [ ] Admin → AI providers: Runway, Anthropic and ElevenLabs keys saved → **Test connection** → approved.
- [ ] Worker log shows `Movie export: ffmpeg …` (`docker compose --env-file .env.production logs worker`).
- [ ] Test email (register a test customer) arrives through Resend.
- [ ] Make one short test movie end-to-end: plan → generate → voice-over → edit → export → share link.
- [ ] **Legal:** documents stay drafts until the company name is confirmed and a lawyer has reviewed them.
- [ ] **Payments:** stay OFF until the business account and gateway are verified (`PAYMENTS.md`).
- [ ] Backups scheduled (below) and **one restore tested**.
- [ ] Optional: an uptime monitor on `https://app.…/api/health`.

## 7. Updates

```bash
cd /opt/cineforge && ./deploy/deploy.sh
```

It backs up first, pulls the latest code from GitHub, rebuilds, migrates and restarts. Expect a few
seconds of downtime while `web` restarts.

**Roll back:** `git log --oneline` → `git checkout <previous-commit>` → `docker compose --env-file .env.production up -d --build`.
Database migrations are not undone automatically; restore the pre-deploy backup if a migration must be reversed.

## 8. Backups

```bash
crontab -e
# daily at 02:30 UTC
30 2 * * * cd /opt/cineforge && ./deploy/backup.sh >> backups/backup.log 2>&1
```

Keeps 14 days in `/opt/cineforge/backups` (database dump + all files). **Also copy backups off the
server** (provider snapshots, or `rclone` to S3/Backblaze/Google Drive) — a backup on the same disk does
not survive losing the server.

**Restore:**

```bash
C="docker compose --env-file .env.production"
$C stop web worker
$C exec -T db pg_restore -U cineforge -d cineforge --clean --if-exists < backups/db-YYYYMMDD-HHMMSS.dump
docker run --rm -v cineforge_storage:/data -v "$PWD/backups:/backup" alpine \
  sh -c "rm -rf /data/* && tar -xzf /backup/storage-YYYYMMDD-HHMMSS.tar.gz -C /data"
$C start web worker
```

## 9. Day-to-day

| Task | Command (from `/opt/cineforge`) |
|---|---|
| Status | `docker compose --env-file .env.production ps` |
| Logs | `docker compose --env-file .env.production logs -f --tail=100 web worker` |
| Restart | `docker compose --env-file .env.production restart web worker` |
| Disk use | `docker system df` and `du -sh backups` |

## Storage

Uploaded photos, generated videos, voice-overs and exports are stored in the `storage` Docker volume,
shared by `web` and `worker` (`ALLOW_LOCAL_STORAGE=1`). This is right for **one server**. Before running
several servers, add S3-compatible storage (R2 / S3 / B2): the storage layer
(`src/server/assets/storage.ts`) is ready for a second driver.

## Known limits of this setup

- One server: a hardware failure means downtime until restored from backups.
- Rate limits use the database (fine for one server; Redis when scaling out).
- An external penetration test and malware scanning for uploads are still recommended before launch (`SECURITY.md`).
