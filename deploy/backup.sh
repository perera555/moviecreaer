#!/usr/bin/env bash
# Daily backup of the database and uploaded/generated files (Phase 14). Run from the project folder:
#   ./deploy/backup.sh            (cron: 30 2 * * * cd /opt/cineforge && ./deploy/backup.sh >> backups/backup.log 2>&1)
# Keeps 14 days locally. Copy the backups/ folder off the server too (see DEPLOYMENT.md → Backups).
set -euo pipefail
cd "$(dirname "$0")/.."

KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p backups
chmod 700 backups

# Database: consistent snapshot with pg_dump (custom format, compressed).
docker compose --env-file .env.production exec -T db pg_dump -U cineforge -d cineforge -Fc > "backups/db-$STAMP.dump"

# Files: the `storage` volume (uploads, generated videos, voice-overs, exports).
docker run --rm -v cineforge_storage:/data:ro -v "$PWD/backups:/backup" alpine \
  tar -czf "/backup/storage-$STAMP.tar.gz" -C /data .

# Remove old backups.
find backups -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'storage-*.tar.gz' \) -mtime "+$KEEP_DAYS" -delete

echo "$(date -u +%FT%TZ) backup ok: db-$STAMP.dump storage-$STAMP.tar.gz"
