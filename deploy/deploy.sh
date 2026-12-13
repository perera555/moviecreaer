#!/usr/bin/env bash
# Deploy or update CINEFORGE AI on the VPS (Phase 14). Run from the project folder: ./deploy/deploy.sh
# Pulls the latest code, backs up, rebuilds the image, applies migrations, restarts, and checks health.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env.production ]; then
  echo "Missing .env.production. Copy .env.production.example and fill it in first (DEPLOYMENT.md)." >&2
  exit 1
fi
chmod 600 .env.production

COMPOSE="docker compose --env-file .env.production"

git pull --ff-only

# Back up before changing anything (skipped on the very first deploy, when nothing is running yet).
if $COMPOSE ps --status running db | grep -q db; then
  ./deploy/backup.sh
fi

$COMPOSE build
$COMPOSE up -d --remove-orphans

echo "Waiting for the app to report healthy…"
for _ in $(seq 1 60); do
  if $COMPOSE exec -T web node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "Healthy. Deployed $(git rev-parse --short HEAD)."
    exit 0
  fi
  sleep 5
done
echo "The app did not become healthy. Check: $COMPOSE logs --tail=100 web migrate" >&2
exit 1
