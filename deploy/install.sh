#!/usr/bin/env bash
# Installs or updates MI Studio on an Ubuntu host.
#
#   curl -fsSL https://raw.githubusercontent.com/haxeww/mi-studio/main/deploy/install.sh | bash
#
# Set DOMAIN=studio.example.com to use your own domain (A record pointing to this host).
# Otherwise <public-ip>.sslip.io is used.
set -euo pipefail

REPO="${REPO:-https://github.com/haxeww/mi-studio.git}"
DIR="${DIR:-$HOME/mi-studio}"
log() { printf '\n==> %s\n' "$*"; }

log "Installing base packages"
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git curl ca-certificates iptables-persistent >/dev/null 2>&1 ||
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git curl ca-certificates

if ! command -v docker >/dev/null 2>&1; then
  log "Installing Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo usermod -aG docker "$USER" >/dev/null 2>&1 || true

# The frontend build needs more than 1 GB of memory.
mem_mb=$(free -m | awk '/^Mem:/{print $2}')
if [ "$mem_mb" -lt 3000 ] && ! swapon --show | grep -q '/swapfile'; then
  log "Adding 2 GB of swap"
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# Oracle's Ubuntu images reject everything except SSH in iptables.
log "Opening ports 80 and 443"
open_port() {
  local proto=$1 port=$2 n
  sudo iptables -C INPUT -p "$proto" --dport "$port" -j ACCEPT 2>/dev/null && return
  n=$(sudo iptables -L INPUT --line-numbers -n | awk '/REJECT/{print $1; exit}')
  if [ -n "$n" ]; then
    sudo iptables -I INPUT "$n" -p "$proto" --dport "$port" -j ACCEPT
  else
    sudo iptables -A INPUT -p "$proto" --dport "$port" -j ACCEPT
  fi
}
open_port tcp 80
open_port tcp 443
open_port udp 443
if command -v netfilter-persistent >/dev/null 2>&1; then
  sudo netfilter-persistent save >/dev/null 2>&1 || true
fi

log "Fetching source"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only
else
  git clone --depth 1 "$REPO" "$DIR"
fi
cd "$DIR/deploy"

if [ ! -f .env ]; then
  if [ -z "${DOMAIN:-}" ]; then
    ip=$(curl -fsS -4 https://api.ipify.org || curl -fsS -4 https://ifconfig.me)
    DOMAIN="$(echo "$ip" | tr . -).sslip.io"
  fi
  echo "DOMAIN=$DOMAIN" > .env
fi
# shellcheck disable=SC1091
. ./.env

log "Building and starting containers"
sudo docker compose up -d --build
sudo docker image prune -f >/dev/null 2>&1 || true

log "Waiting for https://$DOMAIN"
for _ in $(seq 1 30); do
  # A TLS response means Caddy obtained a certificate, which requires port 80 to be reachable.
  if curl -fsS --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health" >/dev/null 2>&1; then
    echo "Ready: https://$DOMAIN"
    exit 0
  fi
  sleep 4
done

echo "Containers are running but https://$DOMAIN is not responding yet." >&2
echo "Check that TCP 80 and 443 are allowed in the cloud firewall, then run this script again." >&2
echo "Logs: sudo docker compose -f $DIR/deploy/docker-compose.yml logs --tail 50" >&2
exit 1
