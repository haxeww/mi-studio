#!/usr/bin/env bash
# Pulls the latest code and rebuilds. Volumes (database, uploads, certificates) are kept.
set -euo pipefail
cd "$(dirname "$0")"
git pull --ff-only
sudo docker compose up -d --build
sudo docker image prune -f >/dev/null 2>&1 || true
